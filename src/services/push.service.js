import { env } from "../config/env.js";
import { db } from "../config/database.js";

let messagingPromise = null;

// Tag every log line so the push path is easy to find in server output.
const log = (...args) => console.log("[push]", ...args);
const warn = (...args) => console.warn("[push]", ...args);
const errorLog = (...args) => console.error("[push]", ...args);

export const pushConfigured = () =>
  Boolean(
    env.FIREBASE_PROJECT_ID &&
      env.FIREBASE_CLIENT_EMAIL &&
      env.FIREBASE_PRIVATE_KEY,
  );

async function getMessaging() {
  if (!pushConfigured()) {
    warn(
      "FCM is not configured. Missing one of FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY.",
      {
        projectId: Boolean(env.FIREBASE_PROJECT_ID),
        clientEmail: Boolean(env.FIREBASE_CLIENT_EMAIL),
        privateKey: Boolean(env.FIREBASE_PRIVATE_KEY),
      },
    );
    return null;
  }
  if (!messagingPromise) {
    log("Initializing Firebase Admin SDK...");
    messagingPromise = (async () => {
      const { initializeApp, getApps, cert } = await import(
        "firebase-admin/app"
      );
      const { getMessaging: getFcm } = await import("firebase-admin/messaging");
      const app =
        getApps()[0] ||
        initializeApp({
          credential: cert({
            projectId: env.FIREBASE_PROJECT_ID,
            clientEmail: env.FIREBASE_CLIENT_EMAIL,
            privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
          }),
        });
      log("Firebase Admin SDK ready. projectId:", env.FIREBASE_PROJECT_ID);
      return getFcm(app);
    })().catch((error) => {
      messagingPromise = null;
      errorLog("Firebase Admin SDK init failed:", error?.message || error);
      if (error?.stack) errorLog(error.stack);
      throw error;
    });
  }
  return messagingPromise;
}

// Send an FCM notification to every registered device of a user.
// Push delivery is best effort: a provider outage must never fail the
// business action that triggered it.
export async function sendPushToUser(userId, { title, body, data, link }) {
  const tag = `user=${userId} type=${data?.type || "-"}`;
  try {
    log(`--- start sendPushToUser ${tag} ---`);
    log("Push configured:", pushConfigured());
    if (!userId) {
      warn(`${tag} skipped: no recipient userId (assign stored a null rider/customer id).`);
      return;
    }

    const devices = await db.deviceToken.findMany({
      where: { userId },
      select: { token: true, platform: true },
    });
    log(`${tag} device tokens found:`, devices.length);
    if (!devices.length) {
      warn(
        `${tag} no device tokens for this user. The rider app has not registered a token (registerDevice) for this account.`,
      );
      return;
    }
    log(
      `${tag} token previews:`,
      devices.map((d) => ({
        platform: d.platform,
        token: `${String(d.token).slice(0, 12)}...`,
      })),
    );

    const messaging = await getMessaging();
    if (!messaging) {
      warn(`${tag} skipped: messaging client is null (FCM not configured).`);
      return;
    }

    // Data-only messages let the rider service worker (and the open page)
    // render the notification once, avoiding duplicate system notifications.
    const payload = {
      tokens: devices.map((device) => device.token),
      data: {
        ...Object.fromEntries(
          Object.entries(data || {}).map(([key, value]) => [
            key,
            String(value),
          ]),
        ),
        title,
        body,
        ...(link ? { link } : {}),
      },
      // High priority helps Android deliver data messages while the app is in
      // the background. Ignored for web tokens.
      android: { priority: "high" },
    };
    log(`${tag} sending multicast message:`, {
      title,
      body,
      data: payload.data,
      tokenCount: payload.tokens.length,
    });

    const response = await messaging.sendEachForMulticast(payload);
    log(`${tag} FCM response:`, {
      successCount: response.successCount,
      failureCount: response.failureCount,
    });
    response.responses.forEach((result, index) => {
      const token = `${String(devices[index].token).slice(0, 12)}...`;
      if (result.error) {
        errorLog(`${tag} token ${token} FAILED:`, {
          code: result.error.code,
          message: result.error.message,
        });
      } else {
        log(`${tag} token ${token} delivered. messageId:`, result.messageId);
      }
    });

    const stale = response.responses
      .map((result, index) =>
        result.error?.code === "messaging/registration-token-not-registered" ||
        result.error?.code === "messaging/invalid-argument"
          ? devices[index].token
          : null,
      )
      .filter(Boolean);
    if (stale.length) {
      warn(`${tag} removing ${stale.length} stale token(s).`);
      await db.deviceToken.deleteMany({ where: { token: { in: stale } } });
    }
    log(`--- end sendPushToUser ${tag} ---`);
  } catch (error) {
    warn("FCM push failed:", error?.message || error);
    errorLog(`${tag} stack:`, error?.stack || error);
  }
}

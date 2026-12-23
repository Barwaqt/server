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

// The admin panel can send the same action twice (button retry, or assign plus a
// status update). Remember recent pushes so the user gets one notification, not
// two. Key = recipient + type + order + status; kept for one minute only.
const recentPushes = new Map();
const DUPLICATE_WINDOW_MS = 60 * 1000;

function alreadySent(key) {
  const now = Date.now();
  for (const [oldKey, at] of recentPushes) {
    if (now - at > DUPLICATE_WINDOW_MS) recentPushes.delete(oldKey);
  }
  return recentPushes.has(key);
}

// Remember only after FCM accepted the message, so a failed send can retry.
function remember(key) {
  recentPushes.set(key, Date.now());
}

// Send an FCM notification to every registered device of a user.
// Push delivery is best effort: a provider outage must never fail the
// business action that triggered it.
export async function sendPushToUser(userId, { title, body, data, link }) {
  const tag = [
    `user=${userId}`,
    `type=${data?.type || "-"}`,
    data?.orderId ? `order=${data.orderId}` : "",
    data?.status ? `status=${data.status}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  try {
    if (!userId) {
      warn(`${tag} skipped: no recipient user id`);
      return;
    }
    if (!pushConfigured()) {
      warn(
        `${tag} skipped: server FCM keys are not set. Check FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY in server/.env.`,
      );
      return;
    }

    const devices = await db.deviceToken.findMany({
      where: { userId },
      select: { token: true, platform: true },
    });
    if (!devices.length) {
      warn(
        `${tag} skipped: no device token for this user. Sign in on the app or web and allow notifications to register one.`,
      );
      return;
    }

    const key = [userId, data?.type || "", data?.orderId || "", data?.status || ""].join("|");
    if (alreadySent(key)) {
      log(`${tag} skipped: same push was sent less than a minute ago`);
      return;
    }

    const messaging = await getMessaging();
    if (!messaging) {
      warn(`${tag} skipped: FCM client is not ready`);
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
    log(`${tag} devices=${devices.length} title="${title}"`);

    const response = await messaging.sendEachForMulticast(payload);
    if (response.successCount) remember(key);
    const platforms = [...new Set(devices.map((d) => d.platform))].join("+");
    const summary = `${tag} sent: ok=${response.successCount} fail=${response.failureCount} devices=${devices.length} platform=${platforms}`;
    if (response.failureCount) warn(summary);
    else log(summary);
    response.responses.forEach((result, index) => {
      if (result.error) {
        errorLog(
          `${tag} device ${index + 1} (${devices[index].platform}) FAILED: ${result.error.code} - ${result.error.message}`,
        );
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
      warn(`${tag} removed ${stale.length} dead token(s)`);
      await db.deviceToken.deleteMany({ where: { token: { in: stale } } });
    }
  } catch (error) {
    errorLog(`${tag} failed:`, error?.message || error);
    if (error?.stack) errorLog(`${tag} stack:`, error.stack);
  }
}

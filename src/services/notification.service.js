import { db } from "../config/database.js";
import { env } from "../config/env.js";
// Public Firebase web client config for the customer and rider web apps. These
// values are public identifiers, not secrets; they are served to the browser at
// runtime so the web apps keep no Firebase keys in their own environment.
export const webConfig = (app = "CUSTOMER") => {
  const rider = app === "RIDER";
  const apiKey = rider
    ? env.FIREBASE_RIDER_WEB_API_KEY
    : env.FIREBASE_WEB_API_KEY;
  const authDomain = rider
    ? env.FIREBASE_RIDER_WEB_AUTH_DOMAIN
    : env.FIREBASE_WEB_AUTH_DOMAIN;
  const storageBucket = rider
    ? env.FIREBASE_RIDER_WEB_STORAGE_BUCKET
    : env.FIREBASE_WEB_STORAGE_BUCKET;
  const messagingSenderId = rider
    ? env.FIREBASE_RIDER_WEB_MESSAGING_SENDER_ID
    : env.FIREBASE_WEB_MESSAGING_SENDER_ID;
  const appId = rider ? env.FIREBASE_RIDER_WEB_APP_ID : env.FIREBASE_WEB_APP_ID;
  const vapidKey = rider
    ? env.FIREBASE_RIDER_WEB_VAPID_KEY || env.FIREBASE_WEB_VAPID_KEY
    : env.FIREBASE_WEB_VAPID_KEY;
  const projectId = env.FIREBASE_PROJECT_ID;
  if (!apiKey || !projectId || !messagingSenderId || !appId || !vapidKey) {
    return null;
  }
  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket,
    messagingSenderId,
    appId,
    vapidKey,
  };
};
export const list = (user) =>
  db.notification.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
export const markRead = (user, id) =>
  db.notification.updateMany({
    where: { id, userId: user.id },
    data: { readAt: new Date() },
  });
// FCM tokens are unique per browser/app install; upsert so a token that was
// previously linked to another account follows the current signed-in user.
export const registerDevice = async (user, input) => {
  const record = await db.deviceToken.upsert({
    where: { token: input.token },
    create: {
      token: input.token,
      userId: user.id,
      platform: input.platform,
    },
    update: { userId: user.id, platform: input.platform },
  });
  console.log("[push] device registered", {
    userId: user.id,
    role: user.role,
    platform: input.platform,
    token: `${String(input.token).slice(0, 12)}...`,
  });
  return record;
};
export const unregisterDevice = (user, token) =>
  db.deviceToken.deleteMany({ where: { token, userId: user.id } });
// Actionable counts for sidebar badges, scoped to the caller's role.
// Keys map to dashboard menus; menus without pending activity report 0.
export async function badgeCounts(user) {
  const counts = {
    notifications: await db.notification.count({
      where: { userId: user.id, readAt: null },
    }),
  };
  if (user.role === "ADMIN") {
    const [orders, products, payments, returns, finance] = await Promise.all([
      db.vendorOrder.count({ where: { status: "NEW" } }),
      db.product.count({ where: { reviewStatus: "PENDING" } }),
      db.paymentSubmission.count({ where: { status: "SUBMITTED" } }),
      db.returnRequest.count({ where: { status: "REQUESTED" } }),
      db.settlement.count({ where: { status: "PENDING" } }),
    ]);
    Object.assign(counts, { orders, products, payments, returns, finance });
  } else if (user.role === "VENDOR" && user.vendor) {
    const vendorId = user.vendor.id;
    const [orders, products, returns, finance] = await Promise.all([
      db.vendorOrder.count({ where: { vendorId, status: "NEW" } }),
      db.product.count({ where: { vendorId, reviewStatus: "REJECTED" } }),
      db.returnRequest.count({
        where: { status: "REQUESTED", vendorOrder: { vendorId } },
      }),
      db.settlement.count({ where: { vendorId, status: "PENDING" } }),
    ]);
    Object.assign(counts, { orders, products, returns, finance });
  }
  return counts;
}

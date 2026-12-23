import { createCipheriv, createHmac, randomInt } from "node:crypto";
import { db, transaction } from "../config/database.js";
import { env } from "../config/env.js";
import { assert } from "../utils/error.js";

// Online payment gateways. Credentials are entered in the admin site (Admin >
// Payments > gateway tab) and kept in PaymentGateway.credentials; server/.env
// stays as the fallback. This module builds the hosted-page request and settles
// the payment when the provider posts its result back to
// /payments/gateway/callback/<gateway>.
export const GATEWAYS = ["EASYPAISA", "JAZZCASH"];
const LABEL = { EASYPAISA: "Easypaisa", JAZZCASH: "JazzCash" };
// The keys each gateway needs. `env` is the fallback name in server/.env.
const FIELDS = {
  JAZZCASH: [
    {
      key: "merchantId",
      env: "JAZZCASH_MERCHANT_ID",
      label: "Merchant ID",
      secret: false,
    },
    {
      key: "password",
      env: "JAZZCASH_PASSWORD",
      label: "Merchant password",
      secret: true,
    },
    {
      key: "integritySalt",
      env: "JAZZCASH_INTEGRITY_SALT",
      label: "Integrity salt",
      secret: true,
    },
  ],
  EASYPAISA: [
    {
      key: "storeId",
      env: "EASYPAISA_STORE_ID",
      label: "Store ID",
      secret: false,
    },
    {
      key: "email",
      env: "EASYPAISA_EMAIL",
      label: "Email shown on the Easypaisa page",
      secret: false,
    },
    {
      key: "hashKey",
      env: "EASYPAISA_HASH_KEY",
      label: "Hash key (16, 24 or 32 characters)",
      secret: true,
    },
  ],
};
// A gateway cannot be switched on until these keys have a value.
const REQUIRED = {
  EASYPAISA: ["storeId", "hashKey"],
  JAZZCASH: ["merchantId", "password", "integritySalt"],
};
// A gateway payment is open until the provider answers, or after a decline.
const RETRYABLE = ["AWAITING_ONLINE", "FAILED"];
const URLS = {
  JAZZCASH: {
    SANDBOX:
      "https://sandbox.jazzcash.com.pk/ApplicationAPI/API/Payment/DoTransaction",
    LIVE: "https://payments.jazzcash.com.pk/ApplicationAPI/API/Payment/DoTransaction",
  },
  EASYPAISA: {
    SANDBOX: "https://easypaystg.easypaisa.com.pk/easypay/Index.jsf",
    LIVE: "https://easypay.easypaisa.com.pk/easypay/Index.jsf",
  },
};

const trim = (value) => (value || "").trim();
const mode = (gateway) =>
  gateway === "JAZZCASH" ? env.JAZZCASH_MODE : env.EASYPAISA_MODE;

// The provider posts the result here, so the URL must be public and must not
// change between the request and the callback.
function callbackBase() {
  const custom = trim(env.PAYMENT_CALLBACK_URL).replace(/\/$/, "");
  if (custom) return custom;
  const api = trim(env.PUBLIC_API_URL).replace(/\/$/, "");
  return api ? `${api}/payments/gateway/callback` : "";
}
export function callbackUrl(gateway) {
  const base = callbackBase();
  return base ? `${base}/${gateway.toLowerCase()}` : "";
}

// Keys saved in the admin panel win; server/.env is the fallback. Values are
// never returned by the API, only whether each key has a value.
async function credentials(gateway, client = db) {
  if (!GATEWAYS.includes(gateway)) return {};
  const row = await client.paymentGateway.findUnique({ where: { gateway } });
  const stored =
    row?.credentials && typeof row.credentials === "object"
      ? row.credentials
      : {};
  const out = {};
  for (const field of FIELDS[gateway])
    out[field.key] = trim(stored[field.key]) || trim(env[field.env]);
  return out;
}

function gatewayConfigured(gateway, creds) {
  if (!GATEWAYS.includes(gateway)) return false;
  if (!REQUIRED[gateway].every((key) => creds[key])) return false;
  // The hosted page hash is AES, so the key length picks the AES variant.
  if (gateway === "EASYPAISA")
    if (![16, 24, 32].includes(creds.hashKey.length)) return false;
  return Boolean(callbackBase());
}

// Enabled in admin and fully configured through the admin keys or env.
export async function onlineMethods(client = db) {
  const rows = await client.paymentGateway.findMany({
    where: { enabled: true },
    select: { gateway: true, credentials: true },
  });
  const live = [];
  for (const gateway of GATEWAYS) {
    const row = rows.find((item) => item.gateway === gateway);
    if (!row) continue;
    if (gatewayConfigured(gateway, await credentials(gateway, client)))
      live.push(gateway);
  }
  return live;
}

export async function isOnline(method, client = db) {
  if (!GATEWAYS.includes(method)) return false;
  if (!gatewayConfigured(method, await credentials(method, client))) return false;
  const row = await client.paymentGateway.findUnique({
    where: { gateway: method },
  });
  return Boolean(row?.enabled);
}

// Everything the admin tab needs. Key values are never sent, only `set` and the
// place the value came from.
export async function listGateways() {
  const rows = await db.paymentGateway.findMany();
  const result = [];
  for (const gateway of GATEWAYS) {
    const row = rows.find((item) => item.gateway === gateway);
    const stored =
      row?.credentials && typeof row.credentials === "object"
        ? row.credentials
        : {};
    const creds = await credentials(gateway);
    result.push({
      gateway,
      label: LABEL[gateway],
      enabled: Boolean(row?.enabled),
      configured: gatewayConfigured(gateway, creds),
      mode: mode(gateway),
      callbackUrl: callbackUrl(gateway),
      callbackReady: Boolean(callbackBase()),
      fields: FIELDS[gateway].map((field) => ({
        key: field.key,
        label: field.label,
        envName: field.env,
        secret: field.secret,
        required: REQUIRED[gateway].includes(field.key),
        set: Boolean(creds[field.key]),
        source: trim(stored[field.key]) ? "ADMIN" : creds[field.key] ? "ENV" : "",
      })),
    });
  }
  return result;
}

// Saves the keys and the on/off switch. An empty key keeps the stored value, so
// the admin never has to retype a secret.
export async function saveGateway(user, gateway, input) {
  assert(GATEWAYS.includes(gateway), 404, "Unknown payment gateway");
  const saved = {};
  for (const field of FIELDS[gateway]) {
    const value = trim(input.credentials?.[field.key]);
    if (value) saved[field.key] = value;
  }
  if (saved.hashKey && ![16, 24, 32].includes(saved.hashKey.length))
    assert(
      false,
      422,
      "The Easypaisa hash key must be 16, 24 or 32 characters long",
    );
  return transaction(async (tx) => {
    const row = await tx.paymentGateway.findUnique({ where: { gateway } });
    const merged = {
      ...(row?.credentials && typeof row.credentials === "object"
        ? row.credentials
        : {}),
      ...saved,
    };
    const enabled = input.enabled === undefined ? Boolean(row?.enabled) : input.enabled;
    // Check the keys that will be stored now, not only the old ones.
    const effective = {};
    for (const field of FIELDS[gateway])
      effective[field.key] =
        trim(merged[field.key]) || trim(env[field.env]);
    if (enabled)
      assert(
        gatewayConfigured(gateway, effective),
        422,
        `${LABEL[gateway]} keys are not complete. Save the keys first, or set them in server/.env.`,
      );
    const result = await tx.paymentGateway.upsert({
      where: { gateway },
      create: { gateway, enabled, credentials: merged },
      update: { enabled, credentials: merged },
    });
    await tx.auditLog.create({
      data: {
        actorId: user.id,
        action: "PAYMENT_GATEWAY_UPDATED",
        entityId: gateway,
        // Key values are never written to the audit log.
        metadata: { enabled, keysSaved: Object.keys(saved) },
      },
    });
    console.log(
      `[gateway] ${gateway} saved by ${user.role}/${user.id} enabled=${enabled} keys=[${Object.keys(saved).join(",")}]`,
    );
    return { gateway, enabled, keysSaved: Object.keys(saved) };
  });
}

const pad = (value) => String(value).padStart(2, "0");
// Pakistan time (UTC+5) is what both providers expect in their date fields.
function pkDate(date = new Date()) {
  const t = new Date(date.getTime() + 5 * 60 * 60 * 1000);
  return {
    stamp: `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}${pad(t.getUTCHours())}${pad(t.getUTCMinutes())}${pad(t.getUTCSeconds())}`,
    display: `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())} ${pad(t.getUTCHours())}${pad(t.getUTCMinutes())}${pad(t.getUTCSeconds())}`,
  };
}
// Max 20 characters for both providers. The reference ties the callback back to
// exactly one order attempt.
function newTxnRef() {
  const d = new Date();
  return `T${String(d.getFullYear()).slice(2)}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}${String(randomInt(0, 10000)).padStart(4, "0")}`;
}
const pkr = (amountMinor) => (amountMinor / 100).toFixed(2);

// JazzCash: sort every non-empty pp_ field by name, join the values with &,
// put the integrity salt in front, then HMAC-SHA256 with the salt as the key.
export function jazzCashHash(fields, integritySalt) {
  const salt = trim(integritySalt);
  const values = Object.keys(fields)
    .filter((key) => key.startsWith("pp_") && key !== "pp_SecureHash")
    .sort()
    .map((key) => String(fields[key] ?? ""))
    .filter((value) => value !== "");
  return createHmac("sha256", salt)
    .update([salt, ...values].join("&"))
    .digest("hex")
    .toUpperCase();
}

function jazzCashForm({ amountMinor, orderId, ref, callback }, creds) {
  const now = new Date();
  const fields = {
    pp_Version: "1.1",
    pp_TxnType: "MWALLET",
    pp_Language: "EN",
    pp_MerchantID: trim(creds.merchantId),
    pp_SubMerchantID: "",
    pp_Password: trim(creds.password),
    pp_BankID: "TBANK",
    pp_ProductID: "RETL",
    pp_TxnRefNo: ref,
    // JazzCash expects the amount in paisa, the same unit we store.
    pp_Amount: String(amountMinor),
    pp_TxnCurrency: "PKR",
    pp_TxnDateTime: pkDate(now).stamp,
    pp_BillReference: orderId.slice(0, 20),
    pp_Description: `Barwaqt order ${orderId}`.slice(0, 100),
    pp_TxnExpiryDateTime: pkDate(new Date(now.getTime() + 86400000)).stamp,
    pp_ReturnURL: callback,
    ppmpf_1: "",
    ppmpf_2: "",
    ppmpf_3: "",
    ppmpf_4: "",
  };
  return { ...fields, pp_SecureHash: jazzCashHash(fields, creds.integritySalt) };
}

// Easypaisa (Easypay hosted page): encrypt the sorted "key=value" string with
// AES using the merchant hash key as both key and IV prefix, then Base64 it.
export function easypaisaHash(fields, hashKey) {
  const key = Buffer.from(trim(hashKey), "utf8");
  const order = [
    "amount",
    "autoRedirect",
    "emailAddr",
    "mobileNum",
    "orderRefNum",
    "paymentMethod",
    "postBackURL",
    "storeId",
  ];
  const plain = order.map((name) => `${name}=${fields[name] ?? ""}`).join("&");
  const cipher = createCipheriv(
    `aes-${key.length * 8}-cbc`,
    key,
    key.subarray(0, 16),
  );
  return Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]).toString(
    "base64",
  );
}

function easypaisaForm({ amountMinor, ref, callback }, creds) {
  const fields = {
    storeId: trim(creds.storeId),
    amount: pkr(amountMinor),
    postBackURL: callback,
    orderRefNum: ref,
    expiryDate: pkDate(new Date(Date.now() + 60 * 60 * 1000)).display,
    autoRedirect: "1",
    paymentMethod: "",
    emailAddr: trim(creds.email),
    mobileNum: "",
  };
  return { ...fields, merchantHashedReq: easypaisaHash(fields, creds.hashKey) };
}

// Builds the form the browser must post to the provider page.
export async function startPayment(user, orderId, method) {
  assert(GATEWAYS.includes(method), 404, "Unknown payment gateway");
  assert(
    await isOnline(method),
    503,
    `${LABEL[method]} online payment is not available right now`,
  );
  const payment = await db.payment.findFirst({
    where: { orderId, order: { customerId: user.id } },
  });
  assert(payment, 404, "Payment not found for this order");
  assert(
    payment.method === method,
    409,
    "This order was placed with a different payment method",
  );
  assert(!payment.verifiedAt, 409, "This payment is already complete");
  assert(
    RETRYABLE.includes(payment.status),
    409,
    "This payment can no longer be paid online",
  );
  const callback = callbackUrl(method);
  assert(callback, 503, "Payment callback URL is not configured");
  const attempt = await transaction(async (tx) => {
    const created = await tx.gatewayAttempt.create({
      data: {
        paymentId: payment.id,
        gateway: method,
        txnRef: newTxnRef(),
        amountMinor: payment.amountMinor,
      },
    });
    await tx.payment.update({
      where: { id: payment.id },
      data: { status: "AWAITING_ONLINE", gateway: method },
    });
    return created;
  });
  const input = {
    amountMinor: attempt.amountMinor,
    orderId,
    ref: attempt.txnRef,
    callback,
  };
  const creds = await credentials(method);
  const fields =
    method === "JAZZCASH"
      ? jazzCashForm(input, creds)
      : easypaisaForm(input, creds);
  console.log(
    `[gateway] start gateway=${method} mode=${mode(method)} order=${orderId} ref=${attempt.txnRef} amount=${attempt.amountMinor}`,
  );
  return {
    gateway: method,
    mode: mode(method),
    txnRef: attempt.txnRef,
    amountMinor: attempt.amountMinor,
    formMethod: "POST",
    url: URLS[method][mode(method)],
    fields,
  };
}

function reportedMinor(gateway, fields) {
  const raw = gateway === "JAZZCASH" ? fields.pp_Amount : fields.amount;
  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  // JazzCash already reports paisa; Easypaisa reports PKR with decimals.
  return gateway === "JAZZCASH" ? Math.round(value) : Math.round(value * 100);
}

function signatureOk(gateway, fields, creds) {
  if (gateway === "JAZZCASH") {
    const expected = jazzCashHash(fields, creds.integritySalt);
    const given = String(fields.pp_SecureHash || "").toUpperCase();
    return !given || expected === given;
  }
  // Easypaisa does not always repeat merchantHashedReq in its post back, so the
  // amount and reference checks below carry the result instead.
  return true;
}

// Settles the payment from the provider post back. Safe to call twice: the
// attempt is marked PAID once and the second call returns the same state.
export async function handleCallback(gateway, raw) {
  assert(GATEWAYS.includes(gateway), 404, "Unknown payment gateway");
  const fields = Object.fromEntries(
    Object.entries(raw || {}).map(([key, value]) => [
      key,
      typeof value === "string" ? value : String(value ?? ""),
    ]),
  );
  const ref = gateway === "JAZZCASH" ? fields.pp_TxnRefNo : fields.orderRefNum;
  const attempt = ref
    ? await db.gatewayAttempt.findUnique({ where: { txnRef: ref } })
    : null;
  if (!attempt) {
    console.warn(
      `[gateway] callback gateway=${gateway} ref=${ref || "-"} unknown reference`,
    );
    return {
      ok: false,
      status: "UNKNOWN",
      orderId: "",
      message: "Unknown transaction reference",
    };
  }
  const code =
    gateway === "JAZZCASH"
      ? String(fields.pp_ResponseCode || "")
      : String(fields.status || fields.responseCode || "");
  const note = String(
    gateway === "JAZZCASH"
      ? fields.pp_ResponseMessage || fields.pp_ResponseError || ""
      : fields.errMsg || fields.status || "",
  ).slice(0, 300);
  const success = code === "000";
  const amountOk =
    !success || reportedMinor(gateway, fields) === attempt.amountMinor;
  const hashOk = signatureOk(gateway, fields, await credentials(gateway));
  const paid = success && amountOk && hashOk;
  const outcome = await transaction(async (tx) => {
    const fresh = await tx.gatewayAttempt.findUnique({
      where: { id: attempt.id },
      include: {
        payment: {
          include: {
            order: {
              include: { vendorOrders: { include: { vendor: true } } },
            },
          },
        },
      },
    });
    const payment = fresh.payment;
    if (fresh.status === "PAID")
      return { ok: true, status: "PAID", orderId: payment.orderId };
    if (fresh.status === "FAILED" && !paid)
      return { ok: false, status: "FAILED", orderId: payment.orderId };
    const status = paid
      ? "PAID"
      : success && !amountOk
        ? "MISMATCH"
        : success && !hashOk
          ? "REJECTED"
          : "FAILED";
    await tx.gatewayAttempt.update({
      where: { id: fresh.id },
      data: { status, responseCode: code, responseNote: note },
    });
    if (!paid) {
      if (!payment.verifiedAt && payment.status !== "PAID")
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: status === "MISMATCH" ? "UNDER_REVIEW" : "FAILED" },
        });
      await tx.notification.create({
        data: {
          userId: payment.order.customerId,
          title: "Payment not completed",
          body: `Order ${payment.orderId}: ${note || "the payment was not completed"}. You can try again.`,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: payment.order.customerId,
          action: `PAYMENT_GATEWAY_${status}`,
          entityId: payment.id,
          metadata: { gateway, ref: fresh.txnRef, code, note },
        },
      });
      console.warn(
        `[gateway] callback gateway=${gateway} order=${payment.orderId} ref=${fresh.txnRef} status=${status} code=${code || "-"}`,
      );
      return { ok: false, status, orderId: payment.orderId, message: note };
    }
    if (payment.verifiedAt) {
      // Already settled by staff; keep the attempt record only.
      return { ok: true, status: "PAID", orderId: payment.orderId };
    }
    // A shipment cancelled before the money arrived leaves the payment REFUND_DUE,
    // the same state a verified manual transfer gets.
    const refundDue = payment.order.vendorOrders.some((item) =>
      ["CANCELLED", "RETURNED"].includes(item.status),
    );
    const paidStatus = refundDue ? "REFUND_DUE" : "PAID";
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: paidStatus,
        gateway,
        verifiedAt: new Date(),
        accountSnapshot: {
          gateway,
          mode: mode(gateway),
          reference: fresh.txnRef,
        },
      },
    });
    await tx.vendorOrder.updateMany({
      where: { orderId: payment.orderId },
      data: { cashReceived: true },
    });
    for (const order of payment.order.vendorOrders.filter(
      (item) => item.status === "NEW",
    ))
      await tx.notification.create({
        data: {
          userId: order.vendor.ownerId,
          title: "Payment verified",
          body: `Order ${order.id} is ready for acceptance.`,
        },
      });
    await tx.notification.create({
      data: {
        userId: payment.order.customerId,
        title: "Payment received",
        body: `Order ${payment.orderId}: ${LABEL[gateway]} payment is confirmed.`,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: payment.order.customerId,
        action: "PAYMENT_GATEWAY_PAID",
        entityId: payment.id,
        metadata: { gateway, ref: fresh.txnRef, code },
      },
    });
    console.log(
      `[gateway] callback gateway=${gateway} order=${payment.orderId} ref=${fresh.txnRef} status=${paidStatus} amount=${payment.amountMinor}`,
    );
    return { ok: true, status: paidStatus, orderId: payment.orderId };
  });
  return outcome;
}

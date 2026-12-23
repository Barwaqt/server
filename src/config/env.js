import { config } from "dotenv";
import { fileURLToPath } from "node:url";
config({
  path: fileURLToPath(new URL("../../.env", import.meta.url)),
  quiet: true,
});
import { z } from "zod";
const schema = z.object({
  VEEVO_SMS_API_KEY: z.string().default(""),
  VEEVO_SMS_SENDER: z.string().default(""),
  VEEVO_WHATSAPP_API_KEY: z.string().default(""),
  GOOGLE_MAPS_API_KEY: z.string().default(""),
  UPLOAD_DIR: z.string().default("uploads"),
  PUBLIC_API_URL: z.union([z.url(), z.literal("")]).default(""),
  RETURN_WINDOW_DAYS: z.coerce.number().int().min(1).max(365).default(14),
  GOOGLE_CLIENT_ID: z.string().default(""),
  APPLE_CLIENT_ID: z.string().default(""),
  APPLE_REDIRECT_URI: z.string().default(""),
  SMTP_HOST: z.string().default(""),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  SMTP_USER: z.string().default(""),
  SMTP_PASS: z.string().default(""),
  SMTP_FROM: z.string().default(""),
  EMAIL_LOGO_URL: z.string().default(""),
  FIREBASE_PROJECT_ID: z.string().default(""),
  FIREBASE_CLIENT_EMAIL: z.string().default(""),
  FIREBASE_PRIVATE_KEY: z.string().default(""),
  FIREBASE_WEB_API_KEY: z.string().default(""),
  FIREBASE_WEB_AUTH_DOMAIN: z.string().default(""),
  FIREBASE_WEB_STORAGE_BUCKET: z.string().default(""),
  FIREBASE_WEB_MESSAGING_SENDER_ID: z.string().default(""),
  FIREBASE_WEB_APP_ID: z.string().default(""),
  FIREBASE_WEB_VAPID_KEY: z.string().default(""),
  FIREBASE_RIDER_WEB_API_KEY: z.string().default(""),
  FIREBASE_RIDER_WEB_AUTH_DOMAIN: z.string().default(""),
  FIREBASE_RIDER_WEB_STORAGE_BUCKET: z.string().default(""),
  FIREBASE_RIDER_WEB_MESSAGING_SENDER_ID: z.string().default(""),
  FIREBASE_RIDER_WEB_APP_ID: z.string().default(""),
  FIREBASE_RIDER_WEB_VAPID_KEY: z.string().default(""),
  WEB_URL: z.url().default("http://localhost:3000"),
  VENDOR_WEB_URL: z.url().default("http://localhost:3001"),
  // Online payment gateways. Keys live only here; the admin site shows which
  // ones are set and lets staff switch a gateway on or off.
  PAYMENT_CALLBACK_URL: z.union([z.url(), z.literal("")]).default(""),
  JAZZCASH_MODE: z.enum(["SANDBOX", "LIVE"]).default("SANDBOX"),
  JAZZCASH_MERCHANT_ID: z.string().default(""),
  JAZZCASH_PASSWORD: z.string().default(""),
  JAZZCASH_INTEGRITY_SALT: z.string().default(""),
  EASYPAISA_MODE: z.enum(["SANDBOX", "LIVE"]).default("SANDBOX"),
  EASYPAISA_STORE_ID: z.string().default(""),
  EASYPAISA_EMAIL: z.string().default(""),
  EASYPAISA_HASH_KEY: z.string().default(""),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000,http://localhost:3001"),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100000).default(30),
  ACCESS_TOKEN_MINUTES: z.coerce.number().int().min(1).max(60).default(15),
  REFRESH_TOKEN_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  DELIVERY_FEE_MINOR: z.coerce
    .number()
    .int()
    .min(0)
    .max(1000000)
    .default(15000),
});
const result = schema.safeParse(process.env);
if (!result.success) {
  const fields = [
    ...new Set(result.error.issues.map((issue) => issue.path.join("."))),
  ];
  throw new Error(
    `Invalid server configuration: ${fields.join(", ")}. Configure server/.env using .env.example before starting the API.`,
  );
}
export const env = result.data;

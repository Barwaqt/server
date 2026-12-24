import { createIntegrationDocsRouter } from "./routes/integration-docs.routes.js";
import { paymentRouter } from "./routes/payment.routes.js";
import { uploadRouter } from "./routes/upload.routes.js";
import { careerRouter } from "./routes/career.routes.js";
import { deliveryRouter } from "./routes/delivery.routes.js";
import { returnRouter } from "./routes/return.routes.js";
import express from "express";
import helmet from "helmet";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import pinoHttp from "pino-http";
import { randomUUID } from "node:crypto";
import { env } from "./config/env.js";
import { publicUploadPath, publicUploadRoot } from "./config/paths.js";
import { db } from "./config/database.js";
import { errorHandler } from "./middlewares/error.middleware.js";
import { ApiError } from "./utils/error.js";
import { authRouter } from "./routes/auth.routes.js";
import { catalogRouter } from "./routes/catalog.routes.js";
import { customerRouter } from "./routes/customer.routes.js";
import { orderRouter } from "./routes/order.routes.js";
import { adminRouter } from "./routes/admin.routes.js";
import { vendorRouter } from "./routes/vendor.routes.js";
import { riderRouter } from "./routes/rider.routes.js";
import { financeRouter } from "./routes/finance.routes.js";
import { notificationRouter } from "./routes/notification.routes.js";
import { mapsRouter } from "./routes/maps.routes.js";
export const app = express();
app.disable("x-powered-by");
// Nginx connects locally; do not trust forwarded headers from remote peers.
app.set("trust proxy", "loopback");
app.use(helmet());
app.use(
  pinoHttp({
    genReqId: () => randomUUID(),
    autoLogging: false,
    redact: [
      "req.headers.authorization",
      "req.headers.cookie",
      "res.headers.set-cookie",
    ],
    level: env.NODE_ENV === "test" ? "silent" : "info",
  }),
);
const origins = env.CORS_ORIGINS.split(",").map((s) => s.trim());
app.use(
  cors({
    origin(origin, cb) {
      cb(null, !origin || origins.includes(origin));
    },
    allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key"],
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  }),
);
// Uploaded images are public files, so serve them before the API rate limiter;
// image traffic must not consume the JSON request budget. Helmet's default
// same-origin resource policy lets only the API origin embed them, so relax it
// here to allow the storefront, vendor and admin frontends to render them.
app.use(
  publicUploadPath,
  helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }),
  express.static(publicUploadRoot, {
    dotfiles: "ignore",
    index: false,
    redirect: false,
    immutable: true,
    maxAge: "365d",
  }),
);
// A miss here means the file is not in the public upload directory, not that the
// route is missing; say so instead of falling through to the generic 404.
app.use(publicUploadPath, (req, res, next) =>
  next(new ApiError(404, "Upload not found")),
);
app.use(
  rateLimit({
    windowMs: 60000,
    limit: 300,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  }),
);
app.use("/integerate/api", createIntegrationDocsRouter());
app.use("/api/v1/uploads", uploadRouter);
// Mounted before the shared JSON parser: a CV upload needs a larger body limit.
app.use("/api/v1/careers", careerRouter);
app.use(express.json({ limit: "256kb" }));
app.get(["/", "/api/v1"], (req, res) =>
  res.json({
    name: "Barwaqt API",
    version: "1.0.0",
    message: "API is running. Use the endpoints below to access the backend.",
    endpoints: {
      health: "/health",
      readiness: "/ready",
      categories: "/api/v1/catalog/categories",
      products: "/api/v1/catalog/products",
      login: "POST /api/v1/auth/login",
    },
  }),
);
app.get("/favicon.ico", (req, res) => res.status(204).end());
app.get("/health", (req, res) =>
  res.json({ status: true, message: "Barwaqt API is Running..." }),
);
app.get("/ready", async (req, res) => {
  await db.$queryRaw`SELECT 1`;
  res.json({ status: "ready" });
});
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/catalog", catalogRouter);
app.use("/api/v1/customer", customerRouter);
app.use("/api/v1/orders", orderRouter);
app.use("/api/v1/admin", adminRouter);
app.use("/api/v1/vendor", vendorRouter);
app.use("/api/v1/rider", riderRouter);
app.use("/api/v1/finance", financeRouter);
app.use("/api/v1/payments", paymentRouter);
app.use("/api/v1/notifications", notificationRouter);
app.use("/api/v1/delivery", deliveryRouter);
app.use("/api/v1/returns", returnRouter);
app.use("/api/v1/maps", mapsRouter);
app.use((req, res, next) => next(new ApiError(404, "Route not found")));
app.use(errorHandler);

import express, { Router } from "express";
import { z } from "zod";
import { authenticate, roles } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { orderId } from "../validators/common.validator.js";
import * as v from "../validators/payment.validator.js";
import * as c from "../controllers/payment.controller.js";
export const paymentRouter = Router();
// `:id` is an order number on /orders/:id/submissions and a UUID elsewhere.
const anyId = z.union([z.uuid(), orderId]);
paymentRouter.param("id", (req, res, next, id) => {
  anyId.parse(id);
  next();
});
// Easypaisa and JazzCash post the payment result here as a form. The route is
// public and must stay before the auth guard.
const providerBody = express.urlencoded({ extended: false, limit: "64kb" });
paymentRouter.get("/gateway/callback/:gateway", c.callback);
paymentRouter.post("/gateway/callback/:gateway", providerBody, c.callback);
paymentRouter.use(authenticate);
paymentRouter.get("/gateways", roles("ADMIN", "FINANCE"), c.listGateways);
paymentRouter.put(
  "/gateways/:gateway",
  roles("ADMIN"),
  validate(v.gatewayToggle),
  c.saveGateway,
);
paymentRouter.post(
  "/orders/:id/gateway",
  roles("CUSTOMER"),
  validate(v.gatewayStart),
  c.startGateway,
);
paymentRouter.get(
  "/accounts",
  roles("CUSTOMER", "ADMIN", "FINANCE"),
  c.accounts,
);
paymentRouter.put(
  "/accounts",
  roles("ADMIN"),
  validate(v.account),
  c.saveAccount,
);
paymentRouter.get(
  "/",
  roles("CUSTOMER", "ADMIN", "FINANCE"),
  validate(v.paymentQuery, "query"),
  c.list,
);
paymentRouter.post(
  "/orders/:id/submissions",
  roles("CUSTOMER"),
  validate(v.submission),
  c.submit,
);
paymentRouter.post(
  "/submissions/:id/review",
  roles("ADMIN", "FINANCE"),
  validate(v.review),
  c.review,
);

import * as s from "../services/payment.service.js";
import * as g from "../services/gateway.service.js";
import { env } from "../config/env.js";
export const accounts = async (req, res) =>
  res.json({ data: await s.accounts(req.user?.role === "ADMIN") });
export const saveAccount = async (req, res) =>
  res.json({ data: await s.saveAccount(req.user, req.input.body) });
export const list = async (req, res) =>
  res.json({ data: await s.list(req.user, req.input.query) });
export const submit = async (req, res) =>
  res
    .status(201)
    .json({ data: await s.submit(req.user, req.params.id, req.input.body) });
export const review = async (req, res) =>
  res.json({ data: await s.review(req.user, req.params.id, req.input.body) });
export const listGateways = async (req, res) =>
  res.json({ data: await g.listGateways() });
export const saveGateway = async (req, res) =>
  res.json({
    data: await g.saveGateway(
      req.user,
      String(req.params.gateway || "").toUpperCase(),
      req.input.body,
    ),
  });
export const startGateway = async (req, res) =>
  res.json({
    data: await g.startPayment(req.user, req.params.id, req.input.body.method),
  });
// Provider post back: no auth, no JSON, always answers with a redirect.
const callback = async (req, res) => {
  const gateway = String(req.params.gateway || "").toUpperCase();
  let result = { status: "ERROR", orderId: "" };
  try {
    result = await g.handleCallback(gateway, {
      ...req.query,
      ...(req.body && typeof req.body === "object" ? req.body : {}),
    });
  } catch (error) {
    console.error(
      `[gateway] callback gateway=${gateway} failed: ${error.message}`,
    );
  }
  const web = env.WEB_URL.replace(/\/$/, "");
  const target =
    `${web}/profile?payment=${encodeURIComponent(result.status || "ERROR")}` +
    (result.orderId ? `&order=${encodeURIComponent(result.orderId)}` : "");
  res.redirect(303, target);
};
export { callback };

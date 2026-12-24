import { rateLimit } from "express-rate-limit";
import { getSupport } from "../services/support.service.js";
import { sendContactEmail } from "../services/mail.service.js";
import { ApiError } from "../utils/error.js";
import { recordSearch } from "../services/search.service.js";
import { get as homepage } from "../controllers/homepage.controller.js";
import { z } from "zod";
import { Router } from "express";
import * as c from "../controllers/catalog.controller.js";
import { validate } from "../middlewares/validate.middleware.js";
import { page } from "../validators/common.validator.js";
import { env } from "../config/env.js";
export const catalogRouter = Router();
const slug = z.string().regex(/^[a-z0-9-]{1,180}$/);
catalogRouter.param("id", (req, res, next, value) => {
  z.union([z.uuid(), slug]).parse(value);
  next();
});
catalogRouter.param("vendorId", (req, res, next, value) => {
  z.union([z.uuid(), slug]).parse(value);
  next();
});
catalogRouter.get("/homepage", homepage);
catalogRouter.get("/support", async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ data: await getSupport() });
});
// Storefront contact form. Public by design, so the route is rate limited and the
// message only goes to the support inbox configured in settings.
const contactMessage = z
  .object({
    name: z.string().trim().min(2).max(80),
    email: z.email().toLowerCase(),
    phone: z.union([z.literal(""), z.string().trim().max(30)]).default(""),
    topic: z
      .enum(["Order", "Payment", "Delivery", "Return", "Vendor", "Other"])
      .default("Other"),
    orderNumber: z.string().trim().max(40).default(""),
    message: z.string().trim().min(10).max(3000),
  })
  .strict();
catalogRouter.post(
  "/contact",
  rateLimit({
    windowMs: 10 * 60000,
    limit: 5,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  }),
  validate(contactMessage),
  async (req, res) => {
    const input = req.input.body;
    const support = await getSupport();
    // Fall back to the sender address when support is not configured, so the
    // message still reaches someone instead of being dropped.
    const inbox = support.email || env.SMTP_USER || env.SMTP_FROM;
    try {
      await sendContactEmail(inbox, input);
    } catch {
      // A mail outage must not read like a form bug, so point the sender at the
      // support address they can use instead.
      throw new ApiError(
        502,
        `We could not send your message right now. Please email us at ${inbox}.`,
      );
    }
    res.status(201).json({
      data: {
        message:
          "Thanks for writing to us. Our team will reply within one business day.",
      },
    });
  },
);
catalogRouter.post(
  "/searches",
  rateLimit({
    windowMs: 60000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  }),
  validate(z.object({ term: z.string().trim().min(2).max(100) }).strict()),
  async (req, res) => {
    await recordSearch(req.input.body.term);
    res.status(204).end();
  },
);
catalogRouter.get(
  "/categories",
  validate(z.object({ ids: z.string().optional() }), "query"),
  c.categoriesFiltered,
);
catalogRouter.get("/brands", validate(page, "query"), c.brands);
// Product listing accepts the shared paging filters plus brand and deal
// filters. Rating and recommendation sorts are computed from review and order
// aggregates, which are not stored columns.
const productQuery = page.extend({
  brandId: z.uuid().optional(),
  deals: z.enum(["true", "false"]).optional(),
  sort: z
    .enum([
      "newest",
      "price-asc",
      "price-desc",
      "name",
      "rating",
      "recommended",
    ])
    .default("newest"),
});
catalogRouter.get("/products", validate(productQuery, "query"), c.products);
catalogRouter.get("/products/:id", c.product);

catalogRouter.get("/vendors", validate(page, "query"), c.vendors);
catalogRouter.get(
  "/vendors/top",
  validate(
    z
      .object({
        limit: z.coerce.number().int().min(1).max(24).default(8),
        city: z.string().trim().max(120).optional(),
        zone: z.string().trim().max(120).optional(),
      })
      .strict(),
    "query",
  ),
  c.topVendors,
);
catalogRouter.get("/vendors/:vendorId", c.vendor);

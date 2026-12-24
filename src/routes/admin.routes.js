import * as marketing from "../services/marketing.service.js";
import { rateLimit } from "express-rate-limit";
import {
  getSupport,
  saveSupport,
  supportInput,
} from "../services/support.service.js";
import {
  getSettings,
  saveSettings,
  settingsInput,
} from "../services/settings.service.js";
import * as customers from "../services/admin-customer.service.js";
import {
  searchTerms,
  deleteSearchTerm,
  clearSearchTerms,
} from "../services/search.service.js";
import * as homepage from "../controllers/homepage.controller.js";
import { publishHomepage } from "../validators/homepage.validator.js";
import * as m from "../controllers/management.controller.js";
import {
  category,
  categoryUpdate,
  categoryReorder,
  categoryDeleteQuery,
  brand,
  brandUpdate,
  couponUpdate,
  job,
  jobUpdate,
} from "../validators/management.validator.js";
import * as careers from "../services/career.service.js";
import { page } from "../validators/common.validator.js";
import { Router } from "express";
import { z } from "zod";
import * as c from "../controllers/admin.controller.js";
import { authenticate, roles } from "../middlewares/auth.middleware.js";
import { validate } from "../middlewares/validate.middleware.js";
import { vendor, staff, coupon } from "../validators/commerce.validator.js";
import {
  vendorQuery,
  vendorUpdate,
  productQuery,
  staffQuery,
  productUpdate,
  productReview,
  staffUpdate,
} from "../validators/admin.validator.js";
export const adminRouter = Router();
adminRouter.param("id", (req, res, next, value) => {
  z.uuid().parse(value);
  next();
});
adminRouter.use(authenticate, roles("ADMIN"));
adminRouter.get("/marketing/config", (req, res) =>
  res.json({ data: marketing.configuration() }),
);
adminRouter.get("/marketing/campaigns", async (req, res) =>
  res.json({ data: await marketing.campaigns() }),
);
adminRouter.post(
  "/marketing/campaigns",
  rateLimit({ windowMs: 3600000, limit: 20 }),
  validate(marketing.campaignInput),
  async (req, res) =>
    res.status(202).json({
      data: await marketing.createCampaign(
        req.user,
        req.input.body,
        req.get("Idempotency-Key"),
      ),
    }),
);
adminRouter.get("/support", async (req, res) =>
  res.json({ data: await getSupport() }),
);
adminRouter.put("/support", validate(supportInput), async (req, res) =>
  res.json({ data: await saveSupport(req.user, req.input.body) }),
);
adminRouter.get("/settings", async (req, res) =>
  res.json({ data: await getSettings() }),
);
adminRouter.put("/settings", validate(settingsInput), async (req, res) =>
  res.json({ data: await saveSettings(req.user, req.input.body) }),
);
adminRouter.get("/search-terms", validate(page, "query"), async (req, res) =>
  res.json({ data: await searchTerms(req.input.query) }),
);
adminRouter.delete("/search-terms", async (req, res) =>
  res.json({ data: await clearSearchTerms(req.user) }),
);
adminRouter.delete("/search-terms/:term", async (req, res) =>
  res.json({ data: await deleteSearchTerm(req.user, req.params.term) }),
);
adminRouter.get("/customers", validate(page, "query"), async (req, res) =>
  res.json({ data: await customers.customers(req.input.query) }),
);
adminRouter.get("/customers/:id", validate(page, "query"), async (req, res) =>
  res.json({ data: await customers.customer(req.params.id, req.input.query) }),
);
adminRouter.delete("/customers/:id", async (req, res) =>
  res.json({ data: await customers.deleteCustomer(req.user, req.params.id) }),
);
adminRouter.get("/homepage", homepage.get);
adminRouter.put("/homepage", validate(publishHomepage), homepage.publish);
adminRouter.post("/vendors", validate(vendor), c.createVendor);
adminRouter.get("/vendors", validate(vendorQuery, "query"), c.vendors);
adminRouter.get("/vendors/:id", c.vendor);
adminRouter.patch("/vendors/:id", validate(vendorUpdate), c.updateVendor);
adminRouter.get("/products", validate(productQuery, "query"), c.products);
adminRouter.post(
  "/products/:id/review",
  validate(productReview),
  c.reviewProduct,
);
adminRouter.patch(
  "/products/:id",
  validate(productUpdate, "body", { partial: true }),
  c.updateProduct,
);
adminRouter.delete("/products/:id", c.deleteProduct);
adminRouter.get("/staff", validate(staffQuery, "query"), c.staff);
adminRouter.patch("/staff/:id", validate(staffUpdate), c.updateStaff);
adminRouter.post("/staff", validate(staff), c.createStaff);
adminRouter.get("/categories", validate(page, "query"), m.categories);
adminRouter.get("/categories/roots", m.rootCategories);
adminRouter.post("/categories", validate(category), m.createCategory);
adminRouter.post(
  "/categories/reorder",
  validate(categoryReorder),
  m.reorderCategories,
);
adminRouter.patch(
  "/categories/:id",
  validate(categoryUpdate),
  m.updateCategory,
);
adminRouter.delete(
  "/categories/:id",
  validate(categoryDeleteQuery, "query"),
  m.deleteCategory,
);
adminRouter.get("/brands", validate(page, "query"), m.brands);
adminRouter.post("/brands", validate(brand), m.createBrand);
adminRouter.patch("/brands/:id", validate(brandUpdate), m.updateBrand);
adminRouter.delete("/brands/:id", m.deleteBrand);
adminRouter.get("/coupons", validate(page, "query"), m.coupons);
adminRouter.post("/coupons", validate(coupon), m.createCoupon);
adminRouter.patch("/coupons/:id", validate(couponUpdate), m.updateCoupon);
adminRouter.delete("/coupons/:id", m.deleteCoupon);
adminRouter.get("/jobs", validate(page, "query"), async (req, res) =>
  res.json({ data: await careers.jobPosts(req.input.query) }),
);
adminRouter.post("/jobs", validate(job), async (req, res) =>
  res
    .status(201)
    .json({ data: await careers.saveJobPost(req.user, null, req.input.body) }),
);
adminRouter.patch("/jobs/:id", validate(jobUpdate), async (req, res) =>
  res.json({
    data: await careers.saveJobPost(req.user, req.params.id, req.input.body),
  }),
);
adminRouter.delete("/jobs/:id", async (req, res) => {
  await careers.deleteJobPost(req.user, req.params.id);
  res.status(204).end();
});
adminRouter.get("/reports", c.report);
adminRouter.get("/audit-logs", c.audits);

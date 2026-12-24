import express, { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { validate } from "../middlewares/validate.middleware.js";
import { openJobs, readCv, applicationJob } from "../services/career.service.js";
import { sendApplicationEmail } from "../services/mail.service.js";
import { jobApplication } from "../validators/management.validator.js";
import { getSupport } from "../services/support.service.js";
import { ApiError } from "../utils/error.js";
import { env } from "../config/env.js";

/**
 * Public careers routes. The router mounts before the shared JSON parser because
 * a CV does not fit the 256 KB API body limit.
 */
export const careerRouter = Router();
careerRouter.get("/", async (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ data: await openJobs() });
});
careerRouter.post(
  "/apply",
  // A 5 MB PDF is about 7 MB once encoded as base64.
  express.json({ limit: "8mb" }),
  rateLimit({
    windowMs: 10 * 60000,
    limit: 5,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  }),
  validate(jobApplication),
  async (req, res) => {
    const input = req.input.body;
    const job = await applicationJob(input.jobId);
    const cv = readCv(input.cv);
    // Applications use the same inbox as the contact form: the support address,
    // or the sender address when support has not been configured yet.
    const support = await getSupport();
    const inbox = support.email || env.SMTP_USER || env.SMTP_FROM;
    try {
      await sendApplicationEmail(
        inbox,
        {
          jobTitle: job?.title || "",
          department: job?.department || "",
          city: job?.city || "",
          fullName: input.fullName,
          email: input.email,
          phone: input.phone,
          cvName: cv.filename,
        },
        cv,
      );
    } catch {
      // A mail outage must not read like a form bug, so point the sender at the
      // address they can use instead.
      throw new ApiError(
        502,
        `We could not send your application right now. Please email your CV to ${inbox}.`,
      );
    }
    res.status(201).json({
      data: {
        message:
          "Thank you. We received your application and will contact you if your profile fits the role.",
      },
    });
  },
);

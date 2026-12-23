import { z } from "zod";
import { text, page } from "./common.validator.js";
export const methods = z.enum(["BANK_TRANSFER", "JAZZCASH", "EASYPAISA"]);
export const account = z
  .object({
    method: methods,
    accountTitle: text,
    accountNumber: z.string().trim().min(5).max(100),
    bankName: z.string().trim().max(200).default(""),
    instructions: z.string().trim().max(1000).default(""),
    active: z.boolean().default(false),
  })
  .strict();
export const submission = z
  .object({
    reference: z
      .string()
      .trim()
      .min(3)
      .max(100)
      .transform((v) => v.toUpperCase()),
  })
  .strict();
export const review = z
  .object({
    action: z.enum(["verify", "reject"]),
    note: z.string().trim().min(3).max(1000),
  })
  .strict();
export const paymentQuery = page.omit({ status: true }).extend({
  status: z
    .enum([
      "AWAITING_TRANSFER",
      "AWAITING_ONLINE",
      "FAILED",
      "UNDER_REVIEW",
      "REJECTED",
      "PAID",
      "REFUND_DUE",
      "REFUNDED",
      "CANCELLED",
    ])
    .optional(),
});
export const gateway = z.enum(["EASYPAISA", "JAZZCASH"]);
// Admin gateway tab: the on/off switch plus any merchant keys the admin types.
// An empty key keeps the stored value.
export const gatewayToggle = z
  .object({
    enabled: z.boolean().optional(),
    credentials: z
      .object({
        merchantId: z.string().max(200).optional(),
        password: z.string().max(200).optional(),
        integritySalt: z.string().max(200).optional(),
        storeId: z.string().max(200).optional(),
        email: z.string().max(200).optional(),
        hashKey: z.string().max(200).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export const gatewayStart = z.object({ method: gateway }).strict();

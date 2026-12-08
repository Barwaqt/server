import { vendorPayout } from "./vendor-payout.validator.js";
import { z } from "zod";
import { text, minor, id, phone, email, password } from "./common.validator.js";
export const address = z
  .object({
    kind: z.enum(["Home", "Work", "Other"]).default("Home"),
    firstName: text,
    lastName: z.string().max(100).default(""),
    phone,
    city: text,
    zone: text,
    street: text,
    building: z.string().max(200).default(""),
    apartment: z.string().max(100).default(""),
    directions: z.string().max(500).default(""),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
  })
  .strict();
export const addressFromLocation = z
  .object({
    kind: z.enum(["Home", "Work", "Other"]).default("Home"),
    firstName: text.optional(),
    lastName: z.string().max(100).default(""),
    phone: phone.optional(),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    city: text.optional(),
    zone: text.optional(),
    street: z.string().max(200).optional(),
    building: z.string().max(200).default(""),
    apartment: z.string().max(100).default(""),
    directions: z.string().max(500).default(""),
  })
  .strict();
export const productVariant = z
  .object({
    id: id.optional(),
    name: z.string().trim().min(1).max(120),
    priceMinor: minor.positive(),
    compareAtPriceMinor: minor.positive().nullable().optional(),
    stock: z.number().int().min(0).max(1000000),
    image: z
      .string()
      .max(2000)
      .refine((v) => /^https:\/\//.test(v) || /^\/(?!\/)/.test(v))
      .nullable()
      .optional(),
    options: z.record(z.string().max(50), z.string().max(100)).optional(),
  })
  .strict();
export const product = z
  .object({
    name: text,
    slug: z
      .string()
      .regex(/^[a-z0-9-]+$/)
      .max(180),
    categoryId: id,
    brandId: id.nullable().optional(),
    description: z.string().max(10000).default(""),
    priceMinor: minor.positive(),
    compareAtPriceMinor: minor.positive().nullable().optional(),
    discountPercent: z.number().int().min(0).max(99).nullable().optional(),
    stock: z.number().int().min(0).max(1000000),
    images: z
      .array(
        z
          .string()
          .max(2000)
          .refine((v) => /^https:\/\//.test(v) || /^\/(?!\/)/.test(v)),
      )
      .max(12)
      .default([]),
    attributes: z.record(z.string().max(50), z.string().max(500)).default({}),
    variants: z.array(productVariant).max(50).optional(),
    expressDelivery: z.boolean().optional(),
    expressEtaMinutes: z.number().int().min(15).max(1440).nullable().optional(),
    standardDeliveryDays: z.number().int().min(1).max(7).optional(),
    active: z.boolean().default(true),
  })
  .strict();
export const vendorCategoryIds = z
  .array(id)
  .min(1)
  .max(50)
  .refine(
    (values) => new Set(values).size === values.length,
    "Choose each category only once",
  );
export const imageUrl = z
  .string()
  .max(2000)
  .refine((v) => v === "" || /^https:\/\//.test(v) || /^\/(?!\/)/.test(v));
export const vendor = z
  .object({
    email,
    password,
    phone,
    firstName: text,
    lastName: text.optional(),
    name: text,
    slug: z
      .string()
      .regex(/^[a-z0-9-]+$/)
      .max(180),
    logo: imageUrl.nullable().optional(),
    coverImage: imageUrl.nullable().optional(),
    businessType: text.default("Retail"),
    description: z.string().max(5000).optional(),
    city: text,
    zone: text,
    address: text,
    categoryId: id.optional(),
    categoryIds: vendorCategoryIds.optional(),
    categoryCommissions: z
      .record(id, z.number().int().min(0).max(10000))
      .optional(),
    commissionBps: z.number().int().min(0).max(10000).optional(),
    bankDetails: vendorPayout,
  })
  .strict()
  .refine(
    (value) => Boolean(value.categoryId || value.categoryIds?.length),
    "Select at least one vendor category",
  );
export const staff = z
  .object({
    email,
    password,
    phone: phone.optional(),
    firstName: text,
    lastName: text.optional(),
    role: z.enum(["RIDER", "DISPATCHER", "FINANCE"]),
  })
  .strict();
export const coupon = z
  .object({
    categoryIds: z
      .array(id)
      .min(1)
      .max(500)
      .refine(
        (values) => new Set(values).size === values.length,
        "Choose each category only once",
      ),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{3,30}$/),
    percentBps: z.number().int().min(1).max(10000),
    maxDiscountMinor: minor.positive(),
    minSubtotalMinor: minor.default(0),
    maxUses: z.number().int().min(1).max(1000000),
    expiresAt: z.iso.datetime().transform((v) => new Date(v)),
  })
  .strict();
export const checkout = z
  .object({
    addressId: id,
    deliverySlotId: id.optional(),
    deliveryOption: z.enum(["EXPRESS", "STANDARD"]).default("STANDARD"),
    productIds: z.array(id).min(1).max(100).optional(),
    couponCode: z.string().max(30).optional(),
    paymentMethod: z
      .enum(["COD", "CARD", "JAZZCASH", "EASYPAISA", "BANK_TRANSFER"])
      .default("COD"),
  })
  .strict();
export const action = z
  .object({
    action: z.enum([
      "accept",
      "reject",
      "ready",
      "cancel",
      "pickup",
      "deliver",
      "fail",
      "retry",
      "return",
    ]),
    reason: z.string().trim().min(3).max(500).optional(),
    proofImage: z
      .string()
      .max(2000)
      .regex(/^\/api\/media\/[0-9a-f-]{36}$/)
      .optional(),
    cashCollectedMinor: minor.optional(),
  })
  .strict();
export const assign = z.object({ riderId: id }).strict();
export const quantity = z
  .object({
    quantity: z.number().int().min(0).max(99),
    variantId: id.nullable().optional(),
  })
  .strict();

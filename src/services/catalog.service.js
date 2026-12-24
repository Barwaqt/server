import { reviewReset } from "../utils/product-review.js";
import { descendantCategoryIds } from "../utils/category-tree.js";
import { db, transaction } from "../config/database.js";
import { pagination } from "../validators/common.validator.js";
import { assert } from "../utils/error.js";
import { publicApiUrl } from "../config/paths.js";
import { applyProductDeliveryFields } from "../utils/delivery-options.js";

export function normalizeImages(images) {
  if (!Array.isArray(images)) return [];
  return images.map((img) =>
    typeof img === "string" && img.startsWith("/uploads/")
      ? `${publicApiUrl}${img}`
      : img,
  );
}

export function normalizeProduct(p) {
  if (!p) return p;
  return {
    ...p,
    compareAtPriceMinor: p.compareAtPriceMinor ?? null,
    discountPercent: p.discountPercent ?? null,
    images: normalizeImages(p.images),
    ...(p.brand
      ? {
          brand: {
            ...p.brand,
            image:
              normalizeImages(p.brand.image ? [p.brand.image] : [])[0] ?? null,
          },
        }
      : {}),
    ...(p.variants
      ? {
          variants: p.variants.map((v) => ({
            ...v,
            compareAtPriceMinor: v.compareAtPriceMinor ?? null,
            image:
              typeof v.image === "string" && v.image.startsWith("/uploads/")
                ? `${publicApiUrl}${v.image}`
                : v.image,
          })),
        }
      : {}),
  };
}
// Card ratings come from approved reviews. Aggregating once per page keeps the
// product list cheap instead of loading every review for every card.
async function reviewStats(productIds) {
  if (!productIds.length) return new Map();
  const rows = await db.review.groupBy({
    by: ["productId"],
    where: { productId: { in: productIds } },
    _avg: { rating: true },
    _count: { _all: true },
  });
  return new Map(
    rows.map((row) => [
      row.productId,
      {
        rating: Math.round((row._avg.rating ?? 0) * 10) / 10,
        reviewCount: row._count._all,
      },
    ]),
  );
}
// Delivered quantities drive "best seller" ranking on the storefront. Counting
// only the products on this page keeps listings cheap.
async function soldStats(productIds) {
  if (!productIds.length) return new Map();
  const rows = await db.orderItem.groupBy({
    by: ["productId"],
    where: {
      productId: { in: productIds },
      vendorOrder: { status: "DELIVERED" },
    },
    _sum: { quantity: true },
  });
  return new Map(rows.map((row) => [row.productId, row._sum.quantity ?? 0]));
}
const variantInclude = { variants: { orderBy: { createdAt: "asc" } } };
const productCardInclude = {
  category: true,
  brand: true,
  vendor: {
    select: {
      id: true,
      name: true,
      slug: true,
      logo: true,
      city: true,
      zone: true,
    },
  },
  ...variantInclude,
};
function assertVariantNames(variants) {
  const names = variants.map((variant) => variant.name.trim().toLowerCase());
  assert(
    new Set(names).size === names.length,
    422,
    "Variant names must be unique",
  );
}
// Keep the listing price and stock in step with its variants so cards and
// filters stay accurate. Variants without stock still count towards the price.
function variantTotals(variants, discountPercent) {
  if (!variants.length) return {};
  const hasCompare = variants.some((variant) => variant.compareAtPriceMinor);
  return {
    priceMinor: Math.min(...variants.map((variant) => variant.priceMinor)),
    compareAtPriceMinor: hasCompare
      ? Math.min(
          ...variants.map(
            (variant) => variant.compareAtPriceMinor || variant.priceMinor,
          ),
        )
      : null,
    stock: variants.reduce((sum, variant) => sum + variant.stock, 0),
    ...(discountPercent !== undefined
      ? {
          discountPercent:
            discountPercent && discountPercent > 0 ? discountPercent : null,
        }
      : {}),
  };
}
async function syncVariants(tx, productId, variants, discountPercent) {
  assertVariantNames(variants);
  const kept = variants
    .filter((variant) => variant.id)
    .map((variant) => variant.id);
  await tx.productVariant.deleteMany({
    where: { productId, ...(kept.length ? { id: { notIn: kept } } : {}) },
  });
  for (const variant of variants) {
    let priceMinor = variant.priceMinor;
    let compareAtPriceMinor = variant.compareAtPriceMinor ?? null;
    if (discountPercent && discountPercent > 0) {
      const basePrice = compareAtPriceMinor || priceMinor;
      compareAtPriceMinor = basePrice;
      priceMinor = Math.max(
        1,
        Math.round(basePrice * (1 - discountPercent / 100)),
      );
    } else if (discountPercent === 0 || discountPercent === null) {
      priceMinor = compareAtPriceMinor || priceMinor;
      compareAtPriceMinor = null;
    }
    const data = {
      name: variant.name.trim(),
      priceMinor,
      compareAtPriceMinor,
      stock: variant.stock,
      image: variant.image ?? null,
      options: variant.options ?? {},
    };
    if (variant.id) {
      const updated = await tx.productVariant.updateMany({
        where: { id: variant.id, productId },
        data,
      });
      assert(updated.count, 404, "Variant not found");
    } else {
      await tx.productVariant.create({ data: { ...data, productId } });
    }
  }
}
export async function categoryList() {
  const rows = await db.category.findMany({
    // Admin-managed position drives the storefront navigation order.
    orderBy: [{ position: "asc" }, { name: "asc" }],
    include: {
      catalogProducts: {
        where: {
          active: true,
          reviewStatus: "APPROVED",
          vendor: { status: "APPROVED" },
        },
        select: { id: true },
      },
    },
  });
  return rows.map(({ catalogProducts, ...category }) => ({
    ...category,
    productIds: catalogProducts.map((p) => p.id),
  }));
}
export async function brands(q) {
  const where = q.search
    ? { name: { contains: q.search, mode: "insensitive" } }
    : {};
  const rows = await db.brand.findMany({
    where,
    ...pagination(q),
    orderBy: { name: "asc" },
  });
  return rows.map((brand) => ({
    ...brand,
    image: normalizeImages(brand.image ? [brand.image] : [])[0] ?? null,
  }));
}
export async function categoriesFiltered(input) {
  const ids = input.ids ? input.ids.split(",").filter(Boolean) : null;
  const rows = await db.category.findMany({
    where: ids ? { id: { in: ids } } : undefined,
    // Admin-managed order drives the storefront navigation; name is the fallback.
    orderBy: [{ position: "asc" }, { name: "asc" }],
    include: {
      products: {
        where: {
          active: true,
          reviewStatus: "APPROVED",
          vendor: { status: "APPROVED" },
        },
        select: { id: true },
      },
      catalogProducts: {
        where: {
          active: true,
          reviewStatus: "APPROVED",
          vendor: { status: "APPROVED" },
        },
        select: { id: true },
      },
    },
  });
  return rows.map(({ products, catalogProducts, ...category }) => ({
    ...category,
    productIds: Array.from(
      new Set([
        ...(products || []).map((p) => p.id),
        ...(catalogProducts || []).map((p) => p.id),
      ]),
    ),
  }));
}
// Rating and recommendation ranks are derived from review and delivered-order
// aggregates rather than stored columns, so the matching ids are ranked before
// the requested page of full product rows is loaded.
async function rankedProducts(where, q) {
  const matches = await db.product.findMany({
    where,
    select: { id: true, createdAt: true },
  });
  const ids = matches.map((row) => row.id);
  const [stats, sold] = await Promise.all([reviewStats(ids), soldStats(ids)]);
  const ranked = matches.map((row) => {
    const stat = stats.get(row.id) ?? { rating: 0, reviewCount: 0 };
    const soldCount = sold.get(row.id) ?? 0;
    // Same weighting as the "top vendors" ranking: the rating is pulled
    // towards the 4.2 platform average until a product has enough reviews, so
    // a single 5-star review cannot outrank a proven seller.
    const weightedRating = stat.reviewCount
      ? (stat.rating * stat.reviewCount + 4.2 * 5) / (stat.reviewCount + 5)
      : 0;
    return {
      ...row,
      rating: stat.rating,
      reviewCount: stat.reviewCount,
      soldCount,
      score: weightedRating * 100 + stat.reviewCount * 2 + soldCount,
    };
  });
  ranked.sort((a, b) =>
    q.sort === "rating"
      ? b.rating - a.rating ||
        b.reviewCount - a.reviewCount ||
        b.createdAt - a.createdAt
      : b.score - a.score ||
        b.soldCount - a.soldCount ||
        b.rating - a.rating ||
        b.createdAt - a.createdAt,
  );
  const page = ranked.slice((q.page - 1) * q.limit, q.page * q.limit);
  const rows = page.length
    ? await db.product.findMany({
        where: { id: { in: page.map((row) => row.id) } },
        include: productCardInclude,
      })
    : [];
  const byId = new Map(rows.map((row) => [row.id, row]));
  return {
    items: page.map((row) =>
      normalizeProduct({
        ...byId.get(row.id),
        rating: row.rating,
        reviewCount: row.reviewCount,
        soldCount: row.soldCount,
      }),
    ),
    total: matches.length,
    page: q.page,
    limit: q.limit,
  };
}
export async function products(q) {
  assert(
    q.minPriceMinor === undefined ||
      q.maxPriceMinor === undefined ||
      q.minPriceMinor <= q.maxPriceMinor,
    422,
    "Minimum price must not exceed maximum price",
  );
  const categoryIds = q.categoryId
    ? [
        ...descendantCategoryIds(
          await db.category.findMany({
            select: { id: true, slug: true, parentSlug: true },
          }),
          [q.categoryId],
        ),
      ]
    : [];
  const where = {
    active: true,
    reviewStatus: "APPROVED",
    ...(q.minPriceMinor !== undefined || q.maxPriceMinor !== undefined
      ? {
          priceMinor: {
            ...(q.minPriceMinor !== undefined ? { gte: q.minPriceMinor } : {}),
            ...(q.maxPriceMinor !== undefined ? { lte: q.maxPriceMinor } : {}),
          },
        }
      : {}),
    ...(q.inStock === "true" ? { stock: { gt: 0 } } : {}),
    vendor: {
      status: "APPROVED",
      ...(q.city ? { city: { equals: q.city, mode: "insensitive" } } : {}),
      ...(q.zone ? { zone: { equals: q.zone, mode: "insensitive" } } : {}),
    },
    ...(q.search ? { name: { contains: q.search, mode: "insensitive" } } : {}),
    ...(q.brandId ? { brandId: q.brandId } : {}),
    ...(q.vendorId ? { vendorId: q.vendorId } : {}),
    // Category and deal filters each need an OR/AND clause, so they are
    // combined here instead of overwriting each other.
    ...(q.categoryId || q.deals === "true"
      ? {
          AND: [
            ...(q.categoryId
              ? [
                  {
                    OR: [
                      { categoryId: { in: categoryIds } },
                      { catalogCategories: { some: { id: q.categoryId } } },
                    ],
                  },
                ]
              : []),
            ...(q.deals === "true" ? [{ discountPercent: { gt: 0 } }] : []),
          ],
        }
      : {}),
  };
  if (q.sort === "rating" || q.sort === "recommended")
    return rankedProducts(where, q);
  const [items, total] = await Promise.all([
    db.product.findMany({
      where,
      ...pagination(q),
      include: productCardInclude,
      orderBy:
        q.sort === "price-asc"
          ? { priceMinor: "asc" }
          : q.sort === "price-desc"
            ? { priceMinor: "desc" }
            : q.sort === "name"
              ? { name: "asc" }
              : { createdAt: "desc" },
    }),
    db.product.count({ where }),
  ]);
  const ids = items.map((item) => item.id);
  const [stats, sold] = await Promise.all([reviewStats(ids), soldStats(ids)]);
  return {
    items: items.map((item) =>
      normalizeProduct({
        ...item,
        ...(stats.get(item.id) ?? { rating: 0, reviewCount: 0 }),
        soldCount: sold.get(item.id) ?? 0,
      }),
    ),
    total,
    page: q.page,
    limit: q.limit,
  };
}
export async function product(identifier) {
  const result = await db.product.findFirst({
    where: {
      OR: [{ id: identifier }, { slug: identifier }],
      active: true,
      reviewStatus: "APPROVED",
      vendor: { status: "APPROVED" },
    },
    include: {
      category: true,
      brand: true,
      vendor: {
        select: {
          id: true,
          name: true,
          slug: true,
          logo: true,
          city: true,
          zone: true,
        },
      },
      reviews: {
        take: 50,
        orderBy: { createdAt: "desc" },
        select: { rating: true, comment: true, createdAt: true },
      },
      _count: { select: { reviews: true } },
      ...variantInclude,
    },
  });
  assert(result, 404, "Product not found");
  const { _count, ...rest } = result;
  const reviews = rest.reviews ?? [];
  return normalizeProduct({
    ...rest,
    rating: reviews.length
      ? Math.round(
          (reviews.reduce((sum, review) => sum + review.rating, 0) /
            reviews.length) *
            10,
        ) / 10
      : 0,
    reviewCount: _count?.reviews ?? reviews.length,
  });
}
export async function vendorProducts(user, q) {
  const items = await db.product.findMany({
    where: {
      vendorId: user.vendor.id,
      ...(q.reviewStatus ? { reviewStatus: q.reviewStatus } : {}),
      ...(q.search
        ? { name: { contains: q.search, mode: "insensitive" } }
        : {}),
      ...(q.categoryId ? { categoryId: q.categoryId } : {}),
    },
    ...pagination(q),
    include: { ...variantInclude, brand: true },
    orderBy: { createdAt: "desc" },
  });
  return items.map(normalizeProduct);
}
export async function saveProduct(user, id, input) {
  const { variants, ...fields } = input;
  const data = {
    ...fields,
    ...(fields.images ? { images: normalizeImages(fields.images) } : {}),
  };
  if (!id) {
    applyProductDeliveryFields(data);
    if (data.discountPercent && data.discountPercent > 0) {
      if (!variants?.length && data.priceMinor) {
        const basePrice = data.compareAtPriceMinor || data.priceMinor;
        data.compareAtPriceMinor = basePrice;
        data.priceMinor = Math.max(
          1,
          Math.round(basePrice * (1 - data.discountPercent / 100)),
        );
      }
    } else {
      data.discountPercent = null;
      data.compareAtPriceMinor = null;
    }
    return transaction(async (tx) => {
      const created = await tx.product.create({
        data: { ...data, vendorId: user.vendor.id, reviewStatus: "PENDING" },
      });
      if (variants?.length) {
        await syncVariants(tx, created.id, variants, data.discountPercent);
        await tx.product.update({
          where: { id: created.id },
          data: variantTotals(variants, data.discountPercent),
        });
      }
      return normalizeProduct(
        await tx.product.findUnique({
          where: { id: created.id },
          include: variantInclude,
        }),
      );
    });
  }
  return transaction(async (tx) => {
    const owned = await tx.product.findFirst({
      where: { id, vendorId: user.vendor.id },
      include: variantInclude,
    });
    assert(owned, 404, "Product not found");
    applyProductDeliveryFields(data, owned);
    const effDiscount =
      data.discountPercent !== undefined
        ? data.discountPercent
        : owned.discountPercent;
    if (effDiscount && effDiscount > 0) {
      if (
        !variants?.length &&
        (data.priceMinor !== undefined || data.discountPercent !== undefined)
      ) {
        const basePrice =
          data.compareAtPriceMinor ||
          data.priceMinor ||
          owned.compareAtPriceMinor ||
          owned.priceMinor;
        data.compareAtPriceMinor = basePrice;
        data.priceMinor = Math.max(
          1,
          Math.round(basePrice * (1 - effDiscount / 100)),
        );
      }
      data.discountPercent = effDiscount;
    } else if (data.discountPercent === 0 || data.discountPercent === null) {
      if (
        !variants?.length &&
        (data.priceMinor !== undefined || owned.compareAtPriceMinor)
      ) {
        data.priceMinor =
          data.priceMinor || owned.compareAtPriceMinor || owned.priceMinor;
      }
      data.discountPercent = null;
      data.compareAtPriceMinor = null;
    }
    const variantDiscount =
      data.discountPercent !== undefined
        ? data.discountPercent
        : owned.discountPercent;
    if (variants) await syncVariants(tx, id, variants, variantDiscount);
    const updated = await tx.product.update({
      where: { id },
      data: {
        ...data,
        ...(variants ? variantTotals(variants, variantDiscount) : {}),
        ...reviewReset(owned, { ...data, ...(variants ? { variants } : {}) }),
        reviewVersion: { increment: 1 },
        ...(data.categoryId && data.categoryId !== owned.categoryId
          ? { catalogCategories: { set: [] } }
          : {}),
      },
      include: variantInclude,
    });
    return normalizeProduct(updated);
  });
}

const publicVendor = {
  id: true,
  name: true,
  slug: true,
  logo: true,
  coverImage: true,
  description: true,
  businessType: true,
  city: true,
  zone: true,
};
export async function vendors(q) {
  const where = {
    status: "APPROVED",
    ...(q.search ? { name: { contains: q.search, mode: "insensitive" } } : {}),
    ...(q.city ? { city: { equals: q.city, mode: "insensitive" } } : {}),
    ...(q.zone ? { zone: { equals: q.zone, mode: "insensitive" } } : {}),
  };
  const [items, total] = await Promise.all([
    db.vendor.findMany({
      where,
      select: publicVendor,
      ...pagination(q),
      orderBy: { name: "asc" },
    }),
    db.vendor.count({ where }),
  ]);
  // Each store card shows a rating and a product count, so both are read for
  // the stores on this page only.
  const ids = items.map((vendor) => vendor.id);
  const [counts, reviews] = ids.length
    ? await Promise.all([
        db.product.groupBy({
          by: ["vendorId"],
          where: {
            vendorId: { in: ids },
            active: true,
            reviewStatus: "APPROVED",
          },
          _count: { _all: true },
        }),
        db.review.findMany({
          where: { product: { vendorId: { in: ids } } },
          select: { rating: true, product: { select: { vendorId: true } } },
        }),
      ])
    : [[], []];
  const productCount = new Map(
    counts.map((row) => [row.vendorId, row._count._all]),
  );
  const ratingSum = new Map();
  const reviewCount = new Map();
  for (const row of reviews) {
    const id = row.product.vendorId;
    ratingSum.set(id, (ratingSum.get(id) || 0) + row.rating);
    reviewCount.set(id, (reviewCount.get(id) || 0) + 1);
  }
  return {
    items: items.map((vendor) => {
      const count = reviewCount.get(vendor.id) || 0;
      const average = count ? (ratingSum.get(vendor.id) || 0) / count : 0;
      return {
        ...vendor,
        rating: Math.round(average * 10) / 10,
        reviewCount: count,
        productCount: productCount.get(vendor.id) || 0,
      };
    }),
    total,
    page: q.page,
    limit: q.limit,
  };
}
const topVendorSelect = {
  ...publicVendor,
  products: {
    where: { active: true, reviewStatus: "APPROVED" },
    select: { id: true, name: true, slug: true, images: true },
    orderBy: { createdAt: "asc" },
  },
};
// Top vendors are ranked from real activity rather than a stored score, so new
// reviews and delivered orders move a vendor up without an admin refresh.
// The rating is weighted towards the platform average (4.2) until a vendor has
// enough reviews, which stops a single 5-star review from topping the list.
export async function topVendors(q = {}) {
  const limit = q.limit ?? 8;
  const vendors = await db.vendor.findMany({
    where: {
      status: "APPROVED",
      ...(q.city ? { city: { equals: q.city, mode: "insensitive" } } : {}),
      ...(q.zone ? { zone: { equals: q.zone, mode: "insensitive" } } : {}),
    },
    select: topVendorSelect,
  });
  const productVendor = new Map();
  for (const vendor of vendors)
    for (const product of vendor.products)
      productVendor.set(product.id, vendor.id);
  const productIds = [...productVendor.keys()];
  const [reviews, sold] = productIds.length
    ? await Promise.all([
        db.review.groupBy({
          by: ["productId"],
          where: { productId: { in: productIds } },
          _avg: { rating: true },
          _count: { _all: true },
        }),
        db.orderItem.groupBy({
          by: ["productId"],
          where: {
            productId: { in: productIds },
            vendorOrder: { status: "DELIVERED" },
          },
          _sum: { quantity: true },
        }),
      ])
    : [[], []];
  const stats = new Map(
    vendors.map((vendor) => [
      vendor.id,
      { ratingSum: 0, reviewCount: 0, soldCount: 0 },
    ]),
  );
  for (const row of reviews) {
    const stat = stats.get(productVendor.get(row.productId));
    if (!stat) continue;
    const count = row._count._all;
    stat.reviewCount += count;
    stat.ratingSum += (row._avg.rating ?? 0) * count;
  }
  for (const row of sold) {
    const stat = stats.get(productVendor.get(row.productId));
    if (stat) stat.soldCount += row._sum.quantity ?? 0;
  }
  const ranked = vendors.map((vendor) => {
    const stat = stats.get(vendor.id);
    const rating = stat.reviewCount ? stat.ratingSum / stat.reviewCount : 0;
    const weightedRating = stat.reviewCount
      ? (rating * stat.reviewCount + 4.2 * 5) / (stat.reviewCount + 5)
      : 0;
    const top =
      vendor.products.find((product) => product.images?.length) ??
      vendor.products[0];
    return {
      id: vendor.id,
      name: vendor.name,
      slug: vendor.slug,
      logo: vendor.logo,
      description: vendor.description,
      businessType: vendor.businessType,
      city: vendor.city,
      zone: vendor.zone,
      rating: Math.round(rating * 10) / 10,
      reviewCount: stat.reviewCount,
      soldCount: stat.soldCount,
      productCount: vendor.products.length,
      topProduct: top
        ? {
            id: top.id,
            name: top.name,
            slug: top.slug,
            image: normalizeImages(top.images ?? [])[0] ?? null,
          }
        : null,
      score: weightedRating * 100 + stat.reviewCount * 2 + stat.soldCount,
    };
  });
  ranked.sort(
    (a, b) =>
      b.score - a.score ||
      b.reviewCount - a.reviewCount ||
      a.name.localeCompare(b.name),
  );
  return {
    items: ranked.slice(0, limit).map(({ score, ...vendor }) => {
      void score;
      return vendor;
    }),
  };
}
export async function vendor(identifier) {
  const result = await db.vendor.findFirst({
    where: {
      status: "APPROVED",
      OR: [{ id: identifier }, { slug: identifier }],
    },
    // categoryIds is a scalar list, not a Prisma relation, so categories are
    // resolved in a second query below.
    select: { ...publicVendor, categoryIds: true },
  });
  assert(result, 404, "Vendor not found");
  const { categoryIds, ...vendor } = result;
  // Storefront ratings come from the reviews left on the vendor's products.
  const [categories, reviews, grouped] = await Promise.all([
    categoryIds.length
      ? db.category.findMany({
          where: { id: { in: categoryIds } },
          select: { id: true, name: true, slug: true },
          orderBy: { name: "asc" },
        })
      : [],
    db.review.findMany({
      where: { product: { vendorId: result.id } },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: {
        rating: true,
        comment: true,
        createdAt: true,
        user: { select: { firstName: true, lastName: true } },
        product: { select: { name: true, slug: true } },
      },
    }),
    db.review.groupBy({
      by: ["rating"],
      where: { product: { vendorId: result.id } },
      _count: { _all: true },
    }),
  ]);
  const breakdown = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let total = 0;
  let sum = 0;
  for (const row of grouped) {
    const count = row._count._all;
    breakdown[row.rating] = count;
    total += count;
    sum += row.rating * count;
  }
  return {
    ...vendor,
    categories,
    rating: total ? Math.round((sum / total) * 10) / 10 : 0,
    reviewCount: total,
    ratingBreakdown: breakdown,
    reviews: reviews.map((review) => ({
      rating: review.rating,
      comment: review.comment,
      createdAt: review.createdAt,
      customer: [review.user?.firstName, review.user?.lastName]
        .filter(Boolean)
        .join(" "),
      product: review.product,
    })),
  };
}

import { categoryDiscount } from "../utils/coupon-discount.js";
import { descendantCategoryIds } from "../utils/category-tree.js";
import { createPayment, syncPayment } from "./payment.service.js";
import { onlineMethods } from "./gateway.service.js";
import { reserveSlot, releaseCancelledSlot } from "./delivery.service.js";
import { db, transaction } from "../config/database.js";
import { deliveryFeesMinor } from "./settings.service.js";
import { assert, ApiError } from "../utils/error.js";
import { hashToken } from "../utils/security.js";
import { allocate, percentage } from "../utils/money.js";
import { orderInclude, sanitizeOrder } from "../models/order.model.js";
import { allocateOrderNumber } from "../utils/order-number.js";
import { pagination } from "../validators/common.validator.js";
import { searchLocations, getPlaceDetails } from "./maps.service.js";
import { sendPushToUser } from "./push.service.js";
import {
  productsEtaMinutes,
  resolveDeliveryOption,
} from "../utils/delivery-options.js";
const ended = ["DELIVERED", "CANCELLED", "RETURNED"];
// Customer-facing push text for each shipment status.
const statusCopy = {
  PREPARING: [
    "Order accepted",
    "The vendor accepted order {id} and started preparing it.",
  ],
  READY: ["Order ready", "Order {id} is ready for pickup."],
  ASSIGNED: ["Rider assigned", "A rider is assigned to pick up order {id}."],
  PICKED_UP: [
    "Order picked up",
    "Your rider picked up order {id} and is on the way.",
  ],
  DELIVERED: [
    "Order delivered",
    "Order {id} was delivered. Thank you for shopping with Barwaqt.",
  ],
  CANCELLED: ["Order cancelled", "Order {id} was cancelled."],
  FAILED: [
    "Delivery failed",
    "Delivery of order {id} failed. Support will contact you.",
  ],
  RETURNED: ["Order returned", "Order {id} was returned to the vendor."],
};
export const WSPAN_THRESHOLD = 2;
// Orders from customers who have cancelled >= WSPAN_THRESHOLD shipments are
// flagged isWspan and routed to the separate WSPAN section (admin/vendor).
export async function cancelledShipments(tx, customerId) {
  return tx.vendorOrder.count({
    where: { order: { customerId }, status: "CANCELLED" },
  });
}
async function wspaanFlag(tx, customerId) {
  const cancelled = await cancelledShipments(tx, customerId);
  return {
    cancelledShipments: cancelled,
    isWspan: cancelled >= WSPAN_THRESHOLD,
  };
}
async function notify(tx, userId, title, body) {
  await tx.notification.create({ data: { userId, title, body } });
}
// Customers who enter an address manually (no map pin) have null coordinates,
// so vendor/admin/rider map links fall back to a text search and show an
// approximate location. Geocode such addresses once at checkout (best
// effort — checkout never fails because of geocoding) and persist the pin
// on the saved address so the order snapshot and all map links are exact.
async function ensureAddressPin(tx, address) {
  if (
    typeof address.latitude === "number" &&
    typeof address.longitude === "number"
  )
    return address;
  const query = [address.street, address.zone, address.city, "Pakistan"]
    .filter(Boolean)
    .join(", ");
  if (!query) return address;
  try {
    const results = await searchLocations({ query });
    const placeId = results[0]?.placeId;
    if (!placeId) return address;
    const details = await getPlaceDetails({ placeId });
    if (
      typeof details.latitude !== "number" ||
      typeof details.longitude !== "number" ||
      !details.latitude ||
      !details.longitude
    )
      return address;
    return await tx.address.update({
      where: { id: address.id },
      data: { latitude: details.latitude, longitude: details.longitude },
    });
  } catch {
    // Geocoding is best-effort; the text address remains as the fallback.
    return address;
  }
}
// Run before the checkout transaction opens: geocoding performs external
// HTTP calls that must not hold a DB transaction open.
async function pinAddressBeforeCheckout(user, input) {
  const address = await db.address.findFirst({
    where: { id: input.addressId, userId: user.id },
  });
  if (address) await ensureAddressPin(db, address);
}
const unitPrice = (item) => item.variant?.priceMinor ?? item.product.priceMinor;
async function prepareCheckout(tx, user, input, reserve = false) {
  const address = await tx.address.findFirst({
    where: { id: input.addressId, userId: user.id },
  });
  assert(address, 404, "Address not found");
  const cart = await tx.cartItem.findMany({
    where: {
      userId: user.id,
      ...(input.productIds ? { productId: { in: input.productIds } } : {}),
    },
    include: {
      variant: true,
      product: {
        include: {
          vendor: true,
          catalogCategories: { select: { id: true } },
          variants: { select: { id: true } },
        },
      },
    },
  });
  assert(cart.length, 422, "Cart is empty");
  if (input.productIds)
    assert(
      cart.length === new Set(input.productIds).size,
      409,
      "A selected product is no longer in your cart",
    );
  assert(cart.length <= 100, 422, "Cart cannot exceed 100 distinct products");
  const deliverySlot = await reserveSlot(
    tx,
    input.deliverySlotId,
    address,
    reserve,
  );
  const grouped = new Map();
  for (const item of cart) {
    const p = item.product;
    assert(
      p.active &&
        p.reviewStatus === "APPROVED" &&
        p.vendor.status === "APPROVED",
      409,
      `${p.name} is unavailable`,
    );
    assert(
      !p.variants.length || item.variant,
      409,
      `${p.name}: choose an available variant`,
    );
    const available = item.variant ? item.variant.stock : p.stock;
    assert(available >= item.quantity, 409, `${p.name} has insufficient stock`);
    if (reserve) {
      if (item.variant) {
        const variantStock = await tx.productVariant.updateMany({
          where: { id: item.variant.id, stock: { gte: item.quantity } },
          data: { stock: { decrement: item.quantity } },
        });
        assert(variantStock.count, 409, `${p.name} has insufficient stock`);
      }
      const stock = await tx.product.updateMany({
        where: {
          id: p.id,
          stock: { gte: item.quantity },
          active: true,
          reviewStatus: "APPROVED",
        },
        data: { stock: { decrement: item.quantity } },
      });
      assert(stock.count, 409, `${p.name} has insufficient stock`);
    }
    const list = grouped.get(p.vendorId) || [];
    list.push(item);
    grouped.set(p.vendorId, list);
  }
  const groups = [...grouped.values()];
  const subtotals = groups.map((items) =>
    items.reduce((s, i) => s + unitPrice(i) * i.quantity, 0),
  );
  const subtotal = subtotals.reduce((a, b) => a + b, 0);
  assert(subtotal <= 1000000000, 422, "Order exceeds the maximum value");
  let discounts = subtotals.map(() => 0);
  let discount = 0,
    coupon;
  if (input.couponCode) {
    coupon = await tx.coupon.findUnique({
      where: { code: input.couponCode.toUpperCase() },
    });
    assert(
      coupon &&
        coupon.active &&
        coupon.expiresAt > new Date() &&
        coupon.used < coupon.maxUses,
      422,
      "Coupon is invalid, expired or exhausted",
    );
    ({ discount, discounts } = categoryDiscount(groups, {
      ...coupon,
      categoryIds: [
        ...descendantCategoryIds(
          await tx.category.findMany({
            select: { id: true, slug: true, parentSlug: true },
          }),
          coupon.categoryIds,
        ),
      ],
    }));
    if (reserve)
      await tx.coupon.update({
        where: { id: coupon.id },
        data: { used: { increment: 1 } },
      });
  }
  const deliveryFees = await deliveryFeesMinor(tx);
  const delivery = resolveDeliveryOption(
    groups.flatMap((items) => items.map((item) => item.product)),
    input.deliveryOption,
  );
  const deliveryFee = deliveryFees[delivery.option];
  const fees = allocate(deliveryFee, subtotals);
  return {
    delivery: {
      ...delivery,
      options: delivery.options.map((choice) => ({
        ...choice,
        feeMinor: deliveryFees[choice.option],
      })),
    },
    deliverySlot,
    address,
    groups,
    subtotals,
    subtotal,
    discount,
    coupon,
    discounts,
    deliveryFee,
    fees,
  };
}
export async function quote(user, input) {
  await pinAddressBeforeCheckout(user, input);
  return transaction(async (tx) => {
    const p = await prepareCheckout(tx, user, input);
    const wsp = await wspaanFlag(tx, user.id);
    return {
      ...wsp,
      section: wsp.isWspan ? "wspan" : "regular",
      currency: "PKR",
      paymentMethods: [
        "COD",
        ...new Set([
          // Online gateways that are switched on and configured, plus manual
          // collection accounts the platform has enabled.
          ...(await onlineMethods(tx)),
          ...(
            await tx.paymentAccount.findMany({
              where: { active: true },
              select: { method: true },
            })
          ).map((a) => a.method),
        ]),
      ],
      addressId: p.address.id,
      deliverySlot: p.deliverySlot,
      deliveryOption: p.delivery.option,
      deliveryEtaMinutes: p.delivery.etaMinutes,
      deliveryLabel: p.delivery.label,
      deliveryOptions: p.delivery.options,
      subtotalMinor: p.subtotal,
      discountMinor: p.discount,
      deliveryMinor: p.deliveryFee,
      totalMinor: p.subtotal - p.discount + p.deliveryFee,
      vendorOrders: p.groups.map((items, i) => ({
        vendorId: items[0].product.vendorId,
        vendorName: items[0].product.vendor.name,
        deliveryOption: p.delivery.option,
        deliveryEtaMinutes: productsEtaMinutes(
          items.map((item) => item.product),
          p.delivery.option,
        ),
        subtotalMinor: p.subtotals[i],
        discountMinor: p.discounts[i],
        deliveryMinor: p.fees[i],
        totalMinor: p.subtotals[i] - p.discounts[i] + p.fees[i],
        items: items.map((item) => ({
          productId: item.productId,
          variantId: item.variantId,
          variantName: item.variant?.name ?? null,
          name: item.product.name,
          quantity: item.quantity,
          unitPriceMinor: unitPrice(item),
          images: item.product.images,
        })),
      })),
    };
  });
}

export async function checkout(user, input, key) {
  await pinAddressBeforeCheckout(user, input);
  assert(
    key && /^[a-zA-Z0-9_-]{8,100}$/.test(key),
    422,
    "Provide an Idempotency-Key header (8–100 letters, digits, - or _)",
  );
  assert(
    input.paymentMethod !== "CARD",
    503,
    "Card processing is not configured",
  );
  const requestHash = hashToken(JSON.stringify(input));
  // A six-digit ID can collide under load; the unique constraint rolls the
  // transaction back, so retry with fresh numbers.
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await transaction(async (tx) => {
        const previous = await tx.order.findUnique({
          where: {
            customerId_idempotencyKey: {
              customerId: user.id,
              idempotencyKey: key,
            },
          },
          include: orderInclude,
        });
        if (previous) {
          assert(
            previous.requestHash === requestHash,
            409,
            "Idempotency key was used with a different request",
          );
          return sanitizeOrder(previous);
        }
        const {
          delivery,
          deliverySlot,
          address,
          groups,
          subtotals,
          subtotal,
          discount,
          coupon,
          discounts,
          deliveryFee,
          fees,
        } = await prepareCheckout(tx, user, input, true);
        const wsp = await wspaanFlag(tx, user.id);
        const { userId, ...snapshot } = address;
        const reserved = new Set();
        const parent = await tx.order.create({
          data: {
            id: await allocateOrderNumber(tx, reserved),
            customerId: user.id,
            paymentMethod: input.paymentMethod,
            deliveryOption: delivery.option,
            deliveryEtaMinutes: delivery.etaMinutes,
            idempotencyKey: key,
            requestHash,
            address: snapshot,
            deliverySlotId: deliverySlot?.id,
            deliveryWindow: deliverySlot
              ? {
                  startsAt: deliverySlot.startsAt.toISOString(),
                  endsAt: deliverySlot.endsAt.toISOString(),
                  city: deliverySlot.city,
                  zone: deliverySlot.zone,
                }
              : undefined,
            subtotalMinor: subtotal,
            discountMinor: discount,
            deliveryMinor: deliveryFee,
            totalMinor: subtotal - discount + deliveryFee,
            couponId: coupon?.id,
            isWspan: wsp.isWspan,
            cancelledShipments: wsp.cancelledShipments,
          },
        });
        await createPayment(tx, parent, input.paymentMethod);
        for (let i = 0; i < groups.length; i++) {
          const items = groups[i];
          const vendor = items[0].product.vendor;
          const net = subtotals[i] - discounts[i];
          const commissions =
            vendor.categoryCommissions &&
            typeof vendor.categoryCommissions === "object"
              ? vendor.categoryCommissions
              : {};
          const itemTotals = items.map((it) => unitPrice(it) * it.quantity);
          const itemNets = allocate(net, itemTotals);
          const commission = itemNets.reduce((sum, itemNet, j) => {
            const prod = items[j].product;
            const rate =
              prod.categoryId && commissions[prod.categoryId] !== undefined
                ? commissions[prod.categoryId]
                : (vendor.commissionBps ?? 1000);
            return sum + percentage(itemNet, rate);
          }, 0);
          const child = await tx.vendorOrder.create({
            data: {
              id: await allocateOrderNumber(tx, reserved),
              orderId: parent.id,
              vendorId: vendor.id,
              deliveryOption: delivery.option,
              deliveryEtaMinutes: productsEtaMinutes(
                items.map((item) => item.product),
                delivery.option,
              ),
              subtotalMinor: subtotals[i],
              discountMinor: discounts[i],
              deliveryMinor: fees[i],
              totalMinor: net + fees[i],
              commissionMinor: commission,
              payableMinor: net - commission,
              items: {
                create: items.map((item) => ({
                  productId: item.productId,
                  variantId: item.variantId,
                  variantName: item.variant?.name ?? null,
                  name: item.product.name,
                  unitPriceMinor: unitPrice(item),
                  quantity: item.quantity,
                  image: item.variant?.image || item.product.images[0],
                })),
              },
              events: { create: { actorId: user.id, status: "NEW" } },
            },
          });
          await notify(
            tx,
            vendor.ownerId,
            "New order",
            input.paymentMethod === "COD"
              ? `Order ${child.id} is waiting for acceptance.`
              : `Order ${child.id} is awaiting platform payment verification.`,
          );
        }
        await tx.cartItem.deleteMany({
          where: {
            userId: user.id,
            ...(input.productIds
              ? { productId: { in: input.productIds } }
              : {}),
          },
        });
        return sanitizeOrder(
          await tx.order.findUnique({
            where: { id: parent.id },
            include: orderInclude,
          }),
        );
      });
    } catch (error) {
      if (error.code !== "P2002") throw error;
    }
  }
  throw new ApiError(
    503,
    "Could not allocate a unique order number. Please retry.",
  );
}
export async function list(user, q) {
  const section = q.section; // "wspan" | "regular" | undefined
  const search = q.search?.trim();
  if (user.role === "CUSTOMER")
    return (
      await db.order.findMany({
        where: {
          customerId: user.id,
          ...(q.status ? { vendorOrders: { some: { status: q.status } } } : {}),
          ...(section ? { isWspan: section === "wspan" } : {}),
          ...(search ? { id: { contains: search, mode: "insensitive" } } : {}),
        },
        ...pagination(q),
        include: orderInclude,
        orderBy: { createdAt: "desc" },
      })
    ).map(sanitizeOrder);
  const where = {
    ...(user.role === "VENDOR"
      ? { vendorId: user.vendor.id }
      : user.role === "RIDER"
        ? { riderId: user.id }
        : {}),
    ...(q.status ? { status: q.status } : {}),
    ...(section ? { order: { isWspan: section === "wspan" } } : {}),
    ...(search
      ? {
          OR: [
            { id: { contains: search, mode: "insensitive" } },
            { order: { id: { contains: search, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
  return (
    await db.vendorOrder.findMany({
      where,
      ...pagination(q),
      include: {
        items: true,
        vendor: {
          select: { name: true, address: true, city: true, zone: true },
        },
        rider: { select: { firstName: true, lastName: true, phone: true } },
        order: {
          select: {
            id: true,
            address: true,
            customer: {
              select: {
                firstName: true,
                lastName: true,
                email: true,
                phone: true,
              },
            },
            payment: { select: { status: true } },
            currency: true,
            paymentMethod: true,
            deliveryWindow: true,
            isWspan: true,
            cancelledShipments: true,
          },
        },
        events: { orderBy: { createdAt: "asc" } },
      },
      orderBy: { createdAt: "desc" },
    })
  ).map(sanitizeOrder);
}
export async function get(user, id) {
  if (user.role === "CUSTOMER") {
    const order = await db.order.findFirst({
      where: { id, customerId: user.id },
      include: orderInclude,
    });
    assert(order, 404, "Order not found");
    return sanitizeOrder(order);
  }
  const order = await db.vendorOrder.findFirst({
    where: {
      id,
      ...(user.role === "VENDOR"
        ? { vendorId: user.vendor.id }
        : user.role === "RIDER"
          ? { riderId: user.id }
          : {}),
    },
    include: {
      items: true,
      vendor: { select: { name: true, address: true, city: true, zone: true } },
      rider: { select: { firstName: true, lastName: true, phone: true } },
      events: true,
      order: {
        select: {
          id: true,
          address: true,
          customer: {
            select: {
              firstName: true,
              lastName: true,
              email: true,
              phone: true,
            },
          },
          payment: { select: { status: true } },
          currency: true,
          paymentMethod: true,
          deliveryWindow: true,
          isWspan: true,
          cancelledShipments: true,
        },
      },
    },
  });
  assert(order, 404, "Order not found");
  return sanitizeOrder(order);
}
async function releaseRider(tx, riderId) {
  if (!riderId) return;
  const active = await tx.vendorOrder.count({
    where: { riderId, status: { in: ["ASSIGNED", "PICKED_UP", "FAILED"] } },
  });
  if (!active)
    await tx.shift.updateMany({
      where: { riderId, endedAt: null, status: "BUSY" },
      data: { status: "AVAILABLE" },
    });
}
export async function assign(actor, id, riderId) {
  let vendorName = "the vendor";
  let customerId;
  console.log(
    `[assign] start order=${id} rider=${riderId} by=${actor?.role}/${actor?.id}`,
  );
  const assigned = await transaction(async (tx) => {
    const order = await tx.vendorOrder.findUnique({
      where: { id },
      include: {
        vendor: { select: { name: true, ownerId: true } },
        order: { select: { customerId: true } },
      },
    });
    const rider = await tx.user.findFirst({
      where: { id: riderId, role: "RIDER", active: true },
    });
    const shift = await tx.shift.findFirst({
      where: { riderId, endedAt: null, status: "AVAILABLE" },
    });
    // One line per attempt so a failed assign shows the reason in server output.
    console.log(
      `[assign] order=${id} status=${order?.status} riderFound=${Boolean(rider)} riderActive=${Boolean(rider?.active)} shiftAvailable=${Boolean(shift)}`,
    );
    assert(order?.status === "READY", 409, "Only ready orders can be assigned");
    assert(rider, 404, "Rider not found");
    assert(shift, 409, "Rider must be on an available shift");
    await tx.shift.update({
      where: { id: shift.id },
      data: { status: "BUSY" },
    });
    const result = await tx.vendorOrder.update({
      where: { id },
      data: {
        riderId,
        status: "ASSIGNED",
        events: { create: { actorId: actor.id, status: "ASSIGNED" } },
      },
    });
    vendorName = order.vendor.name;
    customerId = order.order.customerId;
    await notify(
      tx,
      riderId,
      "New delivery assigned",
      `You have been assigned delivery order ${id}. Collect it from ${order.vendor.name}.`,
    );
    await notify(
      tx,
      customerId,
      "Rider assigned",
      `A rider is assigned to pick up order ${id}.`,
    );
    await notify(
      tx,
      order.vendor.ownerId,
      "Rider assigned",
      `Order ${id}: a rider has been assigned for pickup.`,
    );
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "RIDER_ASSIGNED",
        entityId: id,
        metadata: { riderId },
      },
    });
    return sanitizeOrder(result);
  });
  // Sent after commit so a rolled-back assignment never reaches the rider.
  console.log(
    `[assign] committed order=${id} rider=${riderId} customer=${customerId}`,
  );
  await sendPushToUser(riderId, {
    title: "New delivery assigned",
    body: `You have been assigned delivery order ${id}. Collect it from ${vendorName}.`,
    data: { type: "ORDER_ASSIGNED", orderId: id },
    link: "/",
  });
  await sendPushToUser(customerId, {
    title: statusCopy.ASSIGNED[0],
    body: statusCopy.ASSIGNED[1].replace("{id}", id),
    data: { type: "ORDER_STATUS", orderId: id, status: "ASSIGNED" },
    link: "/profile",
  });
  return assigned;
}
export async function transition(actor, id, input) {
  let customerId;
  let nextStatus;
  const result = await transaction(async (tx) => {
    const order = await tx.vendorOrder.findUnique({
      where: { id },
      include: { items: true, order: true, vendor: true },
    });
    assert(order, 404, "Order not found");
    const ownVendor =
      actor.role === "VENDOR" && actor.vendor?.id === order.vendorId;
    const ownCustomer =
      actor.role === "CUSTOMER" && order.order.customerId === actor.id;
    const ownRider = actor.role === "RIDER" && order.riderId === actor.id;
    const dispatch = ["ADMIN", "DISPATCHER"].includes(actor.role);
    let status;
    switch (input.action) {
      case "accept":
        assert(ownVendor, 403, "Vendor ownership required");
        assert(order.status === "NEW", 409, "Order is not new");
        assert(
          order.order.paymentMethod === "COD" || order.cashReceived,
          409,
          "Payment must be verified by the platform before acceptance",
        );
        status = "PREPARING";
        break;
      case "reject":
        assert(ownVendor, 403, "Vendor ownership required");
        assert(order.status === "NEW", 409, "Only new orders may be rejected");
        assert(input.reason, 422, "Reason required");
        status = "CANCELLED";
        break;
      case "ready":
        assert(ownVendor, 403, "Vendor ownership required");
        assert(order.status === "PREPARING", 409, "Order is not preparing");
        status = "READY";
        break;
      case "cancel":
        assert(
          ownCustomer || actor.role === "ADMIN",
          403,
          "Order ownership required",
        );
        assert(order.status === "NEW", 409, "Only new orders may be cancelled");
        status = "CANCELLED";
        break;
      case "pickup":
        assert(ownRider, 403, "Assigned rider required");
        assert(order.status === "ASSIGNED", 409, "Order is not assigned");
        status = "PICKED_UP";
        break;
      case "deliver":
        assert(ownRider, 403, "Assigned rider required");
        assert(
          order.status === "PICKED_UP",
          409,
          "Pickup is required before delivery",
        );
        assert(
          input.proofImage &&
            /^\/api\/media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
              input.proofImage,
            ),
          422,
          "Attach a photo of the delivery location",
        );
        assert(
          await tx.upload.findFirst({
            where: {
              id: input.proofImage.slice("/api/media/".length),
              ownerId: actor.id,
              kind: "IMAGE",
            },
            select: { id: true },
          }),
          422,
          "Delivery photo not found",
        );
        assert(
          order.order.paymentMethod === "COD"
            ? input.cashCollectedMinor === order.totalMinor
            : order.cashReceived && (input.cashCollectedMinor ?? 0) === 0,
          422,
          "Correct cash amount required (zero for prepaid orders)",
        );
        status = "DELIVERED";
        break;
      case "fail":
        assert(ownRider, 403, "Assigned rider required");
        assert(
          ["ASSIGNED", "PICKED_UP"].includes(order.status),
          409,
          "Order cannot fail at this stage",
        );
        assert(input.reason, 422, "Failure reason required");
        status = "FAILED";
        break;
      case "retry":
        assert(dispatch, 403, "Dispatcher required");
        assert(
          order.status === "FAILED",
          409,
          "Only failed orders can be retried",
        );
        status = "ASSIGNED";
        break;
      case "return":
        assert(dispatch, 403, "Dispatcher required");
        assert(
          order.status === "FAILED",
          409,
          "Only failed orders can be returned",
        );
        assert(input.reason, 422, "Return reason required");
        status = "RETURNED";
        break;
      default:
        throw new ApiError(422, "Unsupported action");
    }
    if (ownVendor)
      assert(actor.vendor.status === "APPROVED", 403, "Vendor suspended");
    if (["CANCELLED", "RETURNED"].includes(status))
      for (const item of order.items) {
        await tx.product.update({
          where: { id: item.productId },
          data: { stock: { increment: item.quantity } },
        });
        if (item.variantId)
          await tx.productVariant.updateMany({
            where: { id: item.variantId },
            data: { stock: { increment: item.quantity } },
          });
      }
    const updated = await tx.vendorOrder.update({
      where: { id },
      data: {
        status,
        ...(status === "DELIVERED"
          ? {
              codCollectedMinor:
                order.order.paymentMethod === "COD" ? order.totalMinor : 0,
              deliveredAt: new Date(),
              proofImage: input.proofImage,
            }
          : {}),
        ...(status === "FAILED" ? { failureReason: input.reason } : {}),
        events: { create: { actorId: actor.id, status, note: input.reason } },
      },
    });
    if (status === "CANCELLED") await releaseCancelledSlot(tx, order.orderId);
    if (["CANCELLED", "RETURNED"].includes(status))
      await syncPayment(tx, order.orderId);
    if (ended.includes(status)) await releaseRider(tx, order.riderId);
    const copy = statusCopy[status];
    await notify(
      tx,
      order.order.customerId,
      copy ? copy[0] : "Order updated",
      copy ? copy[1].replace("{id}", id) : `Order ${id}: ${status}.`,
    );
    customerId = order.order.customerId;
    nextStatus = status;
    if (actor.id !== order.vendor.ownerId) {
      await notify(
        tx,
        order.vendor.ownerId,
        "Order updated",
        `Order ${id}: ${status}.`,
      );
    }
    if (["DELIVERED", "FAILED", "RETURNED"].includes(status)) {
      const admins = await tx.user.findMany({
        where: { role: "ADMIN", active: true },
        select: { id: true },
      });
      if (admins.length)
        await tx.notification.createMany({
          data: admins.map((admin) => ({
            userId: admin.id,
            title: "Order updated",
            body: `Order ${id}: ${status}.${status === "DELIVERED" && order.order.paymentMethod === "COD" ? " COD collected by rider; record cash receipt in Finance before settlement." : ""}`,
          })),
        });
    }
    await tx.auditLog.create({
      data: { actorId: actor.id, action: `ORDER_${status}`, entityId: id },
    });
    return sanitizeOrder(updated);
  });
  // Sent after commit so a rolled-back status change never reaches the customer.
  await sendPushToUser(customerId, {
    title: statusCopy[nextStatus][0],
    body: statusCopy[nextStatus][1].replace("{id}", id),
    data: { type: "ORDER_STATUS", orderId: id, status: nextStatus },
    link: "/profile",
  });
  return result;
}
export async function location(actor, id, input) {
  const result = await db.vendorOrder.updateMany({
    where: { id, riderId: actor.id, status: { in: ["ASSIGNED", "PICKED_UP"] } },
    data: { ...input, locationAt: new Date() },
  });
  assert(result.count, 404, "Active assignment not found");
  return { updated: true };
}

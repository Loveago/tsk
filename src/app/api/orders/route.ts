import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { sendOrdersSchema } from "@/lib/validation";
import { createOrder, isOrderProcessingHalted, isNetworkOrdersPaused, verifyUserPricingProfileActive, resolveUserWholesalePrice } from "@/lib/orders";
import {
  validateMtnOrderRecipient,
  isMtnVerificationEnabled,
  normalizeGhanaPhoneNumber,
  recordUnverifiedMtnNumbersBatch,
} from "@/lib/mtn-verification";
import { nextBatchCode } from "@/lib/batches";
import { recordAudit } from "@/lib/audit";
import { handleRouteError, apiError } from "@/lib/api-helpers";
import { normalizeOrderStatus, sanitizeCustomerRefundNote } from "@/lib/types";
import { parseOrderCode } from "@/lib/utils";

/** In-flight submissions lock per user to prevent duplicate concurrent submissions */
const inFlightUserSubmissions = new Set<string>();

export async function POST(request: NextRequest) {
  let userIdForLock: string | null = null;
  try {
    const user = await requireUser();
    userIdForLock = user.id;

    if (inFlightUserSubmissions.has(user.id)) {
      return apiError(409, "An order submission is already processing for your account. Please wait a moment.");
    }
    inFlightUserSubmissions.add(user.id);

    if (await isOrderProcessingHalted()) {
      return apiError(503, "Order processing is temporarily halted. Please try again later.");
    }

    const killSwitch = await prisma.systemSetting.findUnique({
      where: { key: "number_submission_page_enabled" },
    });
    if (killSwitch?.value === "false") {
      return apiError(503, "Number submission is currently disabled by administrator.");
    }

    // Verify user pricing profile is active - users on disabled profiles cannot purchase data
    const profileStatus = await verifyUserPricingProfileActive(user);
    if (!profileStatus.allowed) {
      return apiError(
        403,
        profileStatus.error || "Your pricing plan is currently disabled. You cannot purchase data at this time. Please contact support."
      );
    }

    const body = await request.json();
    const input = sendOrdersSchema.parse(body);

    // Deduplicate within the submission batch so only one order per phone number is processed
    const seenPhones = new Set<string>();
    const deduplicatedOrders: typeof input.orders = [];
    for (const o of input.orders) {
      if (!seenPhones.has(o.phoneNumber)) {
        seenPhones.add(o.phoneNumber);
        deduplicatedOrders.push(o);
      }
    }

    if (deduplicatedOrders.length === 0) {
      return apiError(400, "No valid orders provided.");
    }

    // Rapid duplicate submission check: prevent accidental double-submits from identical batch within 10 seconds
    const tenSecondsAgo = new Date(Date.now() - 10000);
    const recentOrders = await prisma.order.findMany({
      where: {
        userId: user.id,
        createdAt: { gte: tenSecondsAgo },
        phoneNumber: { in: deduplicatedOrders.map((o) => o.phoneNumber) },
      },
      select: { phoneNumber: true, gbAmount: true },
    });
    if (recentOrders.length > 0 && recentOrders.length === deduplicatedOrders.length) {
      const recentKeys = new Set(recentOrders.map((ro) => `${ro.phoneNumber}:${ro.gbAmount}`));
      const allMatch = deduplicatedOrders.every((o) => recentKeys.has(`${o.phoneNumber}:${o.gbAmount}`));
      if (allMatch) {
        return apiError(409, "Duplicate submission detected. These orders were just submitted and are currently processing.");
      }
    }

    const maxOrdersSetting = await prisma.systemSetting.findUnique({
      where: { key: "max_orders_per_submission" },
    });
    const maxAllowed = maxOrdersSetting?.value ? parseInt(maxOrdersSetting.value, 10) : 500;
    if (deduplicatedOrders.length > maxAllowed) {
      return apiError(400, `Maximum ${maxAllowed} orders allowed per submission.`);
    }

    // Enforce package availability: admin-disabled packages must not be
    // orderable, even from a stale page or a crafted request.
    const activePackages = await prisma.dataPackage.findMany({
      where: { active: true },
      select: { id: true, network: true, gbAmount: true },
    });
    const activeKeys = new Set(activePackages.map((p) => `${p.network}:${p.gbAmount}`));
    const activeIds = new Set(activePackages.map((p) => p.id));
    for (const o of deduplicatedOrders) {
      if (o.packageId) {
        if (!activeIds.has(o.packageId)) {
          return apiError(400, "One or more selected packages are currently unavailable.");
        }
      } else if (!activeKeys.has(`${o.network}:${o.gbAmount}`)) {
        return apiError(
          400,
          `${o.network} ${o.gbAmount}GB is currently unavailable. Please refresh the page and try again.`
        );
      }
    }

    for (const o of deduplicatedOrders) {

      if (await isNetworkOrdersPaused(o.network)) {
        return apiError(
          503,
          `${o.network} orders are temporarily paused by administrator for maintenance. Please select another network or check back shortly.`
        );
      }
    }

    if (user.status === "FROZEN") {
      return apiError(403, "Your account is frozen. You cannot place orders. Please contact support.");
    }

    // Check if any recipient number currently has an active in-flight order (§15).
    // If a number was part of a batch and was completed (SUCCESS), failed, or cancelled,
    // it should not be blocked regardless of other pending recipients in the batch.
    const activeOrders: Array<{ phoneNumber: string; status: string; network?: string; gbAmount?: number }> = [];
    for (const o of deduplicatedOrders) {
      const latestOrder = await prisma.order.findFirst({
        where: { phoneNumber: o.phoneNumber },
        orderBy: { createdAt: "desc" },
        select: { phoneNumber: true, status: true, network: true, gbAmount: true },
      });
      if (latestOrder && (latestOrder.status === "PENDING" || latestOrder.status === "PROCESSING")) {
        activeOrders.push({
          phoneNumber: o.phoneNumber,
          status: latestOrder.status,
          network: latestOrder.network,
          gbAmount: latestOrder.gbAmount,
        });
      }
    }
    if (activeOrders.length > 0) {
      const errorMessage =
        activeOrders.length === 1
          ? `Cannot place order for ${activeOrders[0].phoneNumber}: this number currently has an active order in ${activeOrders[0].status.toLowerCase()} status.`
          : `${activeOrders.length} numbers currently have orders that are pending or processing: ${activeOrders.slice(0, 3).map((a) => a.phoneNumber).join(", ")}${activeOrders.length > 3 ? "..." : ""}`;

      return NextResponse.json(
        {
          error: errorMessage,
          code: "ACTIVE_ORDERS_EXIST",
          activeNumbers: activeOrders.map((a) => a.phoneNumber),
          activeOrders,
        },
        { status: 400 }
      );
    }

    // MTN single order per number a day toggle check
    const singleOrderPerDay = await prisma.systemSetting.findUnique({
      where: { key: "mtn_single_order_per_day_enabled" },
    });
    if (singleOrderPerDay?.value === "true") {
      const now = new Date();
      const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
      for (const o of deduplicatedOrders) {
        if (o.network === "MTN") {
          const existingToday = await prisma.order.findFirst({
            where: {
              phoneNumber: o.phoneNumber,
              network: "MTN",
              createdAt: { gte: startOfDay },
              status: { notIn: ["CANCELLED", "REFUNDED"] },
            },
          });
          if (existingToday) {
            return apiError(
              400,
              `MTN number ${o.phoneNumber} already has an order placed today. Only 1 order per MTN number per day is permitted.`
            );
          }
        }
      }
    }

    // Resolve prices & total
    const profile = profileStatus.profile;
    const profileId = profile?.id ?? user.pricingProfileId ?? null;
    const isCustomProfile = profile && !profile.isDefault;

    const tiers = (isCustomProfile && profileId)
      ? await prisma.priceTier.findMany({ where: { profileId } })
      : [];
    const priceMap = new Map(tiers.map((t) => [t.gbAmount, t.priceGHS]));

    // Check if custom profile has distinct per-network rates
    let profileNetworkRates: Record<string, Array<{ gbAmount: number; priceGHS: number }>> | null = null;
    if (isCustomProfile && profileId) {
      const setting = await prisma.systemSetting.findUnique({
        where: { key: `pricing_profile_network_rates:${profileId}` },
      });
      if (setting?.value) {
        try {
          profileNetworkRates = JSON.parse(setting.value);
        } catch {
          // ignore
        }
      }
    }

    const packages = await prisma.dataPackage.findMany({ where: { active: true } });
    const pkgMap = new Map(packages.map((p) => [`${p.network.toUpperCase()}:${p.gbAmount}`, p]));

    const affPriceMap = new Map<string, number>();
    if (user.referredById) {
      const affRows = await prisma.affiliatePackagePrice.findMany({
        where: { agentId: user.referredById },
        select: { packageId: true, priceGHS: true },
      });
      for (const row of affRows) {
        if (row.priceGHS > 0) affPriceMap.set(row.packageId, row.priceGHS);
      }
    }

    let total = 0;
    const priced: Array<(typeof deduplicatedOrders)[number] & { price: number; packageId?: string }> = [];
    for (const o of deduplicatedOrders) {
      const netUpper = o.network.toUpperCase();
      const pkg = pkgMap.get(`${netUpper}:${o.gbAmount}`);

      let price: number | null = null;
      if (pkg && affPriceMap.has(pkg.id)) {
        price = await resolveUserWholesalePrice(user, pkg);
      } else {
        if (profileNetworkRates && Array.isArray(profileNetworkRates[netUpper])) {
          const match = profileNetworkRates[netUpper].find((t) => t.gbAmount === o.gbAmount);
          if (match && typeof match.priceGHS === "number" && match.priceGHS > 0) {
            price = match.priceGHS;
          }
        }
        if (price == null && isCustomProfile && priceMap.has(o.gbAmount)) {
          const customP = priceMap.get(o.gbAmount);
          if (typeof customP === "number" && customP > 0) price = customP;
        }
        if (price == null) {
          const fallback = pkg?.retailPriceGHS ?? priceMap.get(o.gbAmount) ?? null;
          if (typeof fallback === "number" && fallback > 0) price = fallback;
        }
      }

      if (price == null || price <= 0) {
        return apiError(
          400,
          `Cannot place order: No valid price configured for ${o.network} ${o.gbAmount}GB. Orders must have a valid price.`
        );
      }
      total += price;
      priced.push({ ...o, price, packageId: pkg?.id ?? o.packageId });
    }

    if (total <= 0) {
      return apiError(400, "Cannot place order: Total order amount must be greater than zero.");
    }

    // Check if any recipient numbers are blocked from purchasing on the system
    const allPhones = Array.from(
      new Set(deduplicatedOrders.map((o) => normalizeGhanaPhoneNumber(o.phoneNumber)))
    );
    const blockedRecipientRows = await prisma.blockedNumber.findMany({
      where: { normalizedNumber: { in: allPhones } },
      select: { normalizedNumber: true, number: true },
    });
    if (blockedRecipientRows.length > 0) {
      const sample = blockedRecipientRows.slice(0, 3).map((b) => b.number || b.normalizedNumber).join(", ");
      const more = blockedRecipientRows.length > 3 ? ` and ${blockedRecipientRows.length - 3} more` : "";
      return apiError(
        400,
        `Cannot place order: ${blockedRecipientRows.length} number(s) (${sample}${more}) are blocked from purchasing on our system.`
      );
    }

    // Validate MTN numbers before balance deduction in batch (§2, §16)
    const mtnOrders = deduplicatedOrders.filter((o) => o.network.toUpperCase() === "MTN");
    const acceptedMtnSet = new Set<string>();
    if (mtnOrders.length > 0) {
      const verificationEnabled = await isMtnVerificationEnabled();
      const mtnCanonicalList = Array.from(
        new Set(mtnOrders.map((o) => normalizeGhanaPhoneNumber(o.phoneNumber)))
      );
      const acceptedRows = await prisma.acceptedMtnNumber.findMany({
        where: { normalizedNumber: { in: mtnCanonicalList } },
        select: { normalizedNumber: true },
      });
      for (const r of acceptedRows) {
        acceptedMtnSet.add(r.normalizedNumber);
      }

      // Check unverified against Clickyfied if verification API is enabled
      let unverified = mtnOrders.filter(
        (o) => !acceptedMtnSet.has(normalizeGhanaPhoneNumber(o.phoneNumber))
      );

      if (unverified.length > 0) {
        const clickyfiedSetting = await prisma.systemSetting.findUnique({
          where: { key: "clickyfied_mtn_verification_enabled" },
        });
        if (clickyfiedSetting?.value === "true") {
          try {
            const { getProviderRoutingConfig } = await import("@/lib/provider-apis/router");
            const { ClickyfiedClient } = await import("@/lib/provider-apis/clickyfied");
            const { addAcceptedMtnNumber } = await import("@/lib/mtn-verification");
            const config = await getProviderRoutingConfig();
            const client = new ClickyfiedClient(config.clickyfied);
            const unverifiedPhones = Array.from(
              new Set(unverified.map((o) => normalizeGhanaPhoneNumber(o.phoneNumber)))
            );
            const res = await client.verifyNumbers(unverifiedPhones);
            const validNorms = new Set(res.validNumbers.map((n) => normalizeGhanaPhoneNumber(n)));
            for (const phone of unverifiedPhones) {
              if (validNorms.has(phone)) {
                await addAcceptedMtnNumber(phone, "CLICKYFIED_API", "Automated Verification API").catch(() => {});
                acceptedMtnSet.add(phone);
              }
            }
            // Recompute remaining unverified
            unverified = mtnOrders.filter(
              (o) => !acceptedMtnSet.has(normalizeGhanaPhoneNumber(o.phoneNumber))
            );
          } catch (err) {
            console.error("Clickyfied verification check in /api/orders error:", err);
          }
        }
      }

      if (verificationEnabled) {
        if (unverified.length > 0) {
          // Record unverified numbers in BlockedMtnNumber registry for admin review & verification
          const unverifiedItems = unverified.map((o) => ({ number: o.phoneNumber, userId: user.id }));
          await recordUnverifiedMtnNumbersBatch(unverifiedItems).catch((err) => {
            console.error("Failed to record unverified MTN numbers during order submission:", err);
          });

          const sample = unverified.slice(0, 5).map((o) => o.phoneNumber).join(", ");
          const more = unverified.length > 5 ? ` and ${unverified.length - 5} more` : "";
          return apiError(
            400,
            `Cannot place order: ${unverified.length} MTN number(s) have not been verified yet (${sample}${more}). Please submit for verification or remove them.`
          );
        }
      } else {
        // Verification toggle is OFF: allow orders, but log unverified numbers in bulk
        const unverifiedItems = unverified.map((o) => ({ number: o.phoneNumber, userId: user.id }));
        if (unverifiedItems.length > 0) {
          await recordUnverifiedMtnNumbersBatch(unverifiedItems).catch((err) => {
            console.error("Failed to record unverified MTN numbers during order submission:", err);
          });
        }
      }
    }

    const overdraftLimit = user.overdraftLimit ?? 0;
    if (!user.overdraftEnabled && user.balance < total - 0.0001) {
      return apiError(402, `Insufficient balance. You need GHS ${total.toFixed(2)} but have GHS ${user.balance.toFixed(2)}.`);
    }
    if (user.overdraftEnabled && overdraftLimit > 0 && user.balance - total < -overdraftLimit - 0.0001) {
      const availableWithOverdraft = Math.max(0, user.balance + overdraftLimit);
      return apiError(
        402,
        `Insufficient balance. Order requires GHS ${total.toFixed(2)}, which exceeds your overdraft limit of GHS ${overdraftLimit.toFixed(2)} (available with overdraft: GHS ${availableWithOverdraft.toFixed(2)}).`
      );
    }

    // Group recipients by network — one OrderBatch per network (§2: never mixed)
    const groups = new Map<string, Array<(typeof priced)[number]>>();
    for (const o of priced) {
      const list = groups.get(o.network) ?? [];
      list.push(o);
      groups.set(o.network, list);
    }

    // Execute atomic transaction for balance decrement, batches, orders, and ledger debit
    let created: any[] = [];
    let createdBatches: any[] = [];
    let updatedBalance = user.balance;

    try {
      const txResult = await prisma.$transaction(
        async (tx) => {
          // 1. Atomic balance deduction with balance / overdraft limit check
          const liveUser = await tx.user.findUnique({
            where: { id: user.id },
            select: { balance: true, overdraftEnabled: true, overdraftLimit: true },
          });
          const liveLimit = liveUser?.overdraftLimit ?? 0;
          const minBalanceRequired = !liveUser?.overdraftEnabled
            ? Number((total - 0.0001).toFixed(4))
            : liveLimit > 0
            ? Number((total - liveLimit - 0.0001).toFixed(4))
            : undefined;

          const debited = await tx.user.updateMany({
            where: {
              id: user.id,
              status: "ACTIVE",
              ...(minBalanceRequired !== undefined
                ? { balance: { gte: minBalanceRequired } }
                : { overdraftEnabled: true }),
            },
            data: { balance: { decrement: total } },
          });

          if (debited.count === 0) {
            throw new Error(
              liveUser?.overdraftEnabled && liveLimit > 0
                ? `INSUFFICIENT_BALANCE: Insufficient balance. Order requires GHS ${total.toFixed(2)}, which exceeds your overdraft limit of GHS ${liveLimit.toFixed(2)}.`
                : `INSUFFICIENT_BALANCE: Insufficient balance. You need GHS ${total.toFixed(2)} but your active balance is insufficient.`
            );
          }

          const txBatches: any[] = [];
          const txOrders: any[] = [];

          for (const [network, lines] of groups) {
            const batchCode = await nextBatchCode();
            const batch = await tx.orderBatch.create({
              data: {
                batchCode,
                userId: user.id,
                network,
                totalRecipients: lines.length,
                totalGb: lines.reduce((s, l) => s + l.gbAmount, 0),
                totalAmount: lines.reduce((s, l) => s + l.price, 0),
                status: "PENDING",
              },
            });
            txBatches.push(batch);

            for (const o of lines) {
              const ord = await tx.order.create({
                data: {
                  userId: user.id,
                  phoneNumber: o.phoneNumber,
                  network: o.network,
                  gbAmount: o.gbAmount,
                  packageId: o.packageId ?? null,
                  amount: o.price,
                  status: "PENDING",
                  source: "WEB",
                  batchId: batch.id,
                  isSandbox: false,
                  isUnverified:
                    o.network.toUpperCase() === "MTN" &&
                    !acceptedMtnSet.has(normalizeGhanaPhoneNumber(o.phoneNumber)),
                  providerReference:
                    o.network.toUpperCase() === "MTN" &&
                    !acceptedMtnSet.has(normalizeGhanaPhoneNumber(o.phoneNumber))
                      ? "UNVERIFIED_HOLD"
                      : null,
                  failureReason:
                    o.network.toUpperCase() === "MTN" &&
                    !acceptedMtnSet.has(normalizeGhanaPhoneNumber(o.phoneNumber))
                      ? "Unverified MTN recipient held for manual fulfillment"
                      : null,
                  history: {
                    create: {
                      status: "PENDING",
                      previousStatus: null,
                      note:
                        o.network.toUpperCase() === "MTN" &&
                        !acceptedMtnSet.has(normalizeGhanaPhoneNumber(o.phoneNumber))
                          ? "Order placed with unverified MTN number — held for manual fulfillment"
                          : "Order created via dashboard",
                      changedBy: user.email || "web",
                    },
                  },
                },
              });
              txOrders.push(ord);
            }
          }

          // Itemized ledger debit records
          if (txOrders.length === 1) {
            const o = txOrders[0];
            await tx.walletTransaction.create({
              data: {
                userId: user.id,
                type: "DEBIT",
                amount: o.amount,
                status: "APPROVED",
                reference: `order:${o.id}`,
                note: `Data: ${o.network} ${o.gbAmount}GB to ${o.phoneNumber} (Order #${o.id})`,
              },
            });
          } else if (txOrders.length > 1) {
            await tx.walletTransaction.createMany({
              data: txOrders.map((o) => ({
                userId: user.id,
                type: "DEBIT",
                amount: o.amount,
                status: "APPROVED",
                reference: `order:${o.id}`,
                note: `Data: ${o.network} ${o.gbAmount}GB to ${o.phoneNumber} (Order #${o.id})`,
              })),
            });
          }

          const freshUser = await tx.user.findUnique({
            where: { id: user.id },
            select: { balance: true },
          });

          return {
            batches: txBatches,
            orders: txOrders,
            newBalance: freshUser?.balance ?? (user.balance - total),
          };
        },
        {
          timeout: 45000,
        }
      );

      createdBatches = txResult.batches;
      created = txResult.orders;
      updatedBalance = txResult.newBalance;
    } catch (err: any) {
      if (err?.message?.includes("INSUFFICIENT_BALANCE")) {
        return apiError(402, "Insufficient balance. Please top up and try again.");
      }
      throw err;
    }

    await recordAudit({
      userId: user.id,
      actorLabel: user.email,
      action: "order.create",
      target: `batch:${createdBatches.map((b) => b.batchCode).join(",")}`,
      newValue: JSON.stringify({
        count: created.length,
        total,
        batches: createdBatches.map((b) => ({ code: b.batchCode, network: b.network, recipients: b.totalRecipients })),
      }),
    });

    // Distribute multi-tier affiliate commissions (must await on serverless so Vercel doesn't freeze before completion)
    try {
      const { distributeAffiliateCommissions } = await import("@/lib/affiliate");
      for (const o of created) {
        await distributeAffiliateCommissions(o.id);
      }
    } catch (err) {
      console.error("[Affiliate] Commission distribution error:", err);
    }

    // If automated provider routing is enabled (or Clickify sandbox is active), dispatch to assigned APIs
    try {
      const { getProviderRoutingConfig, dispatchOrdersBatch, shouldAutoDispatch } = await import("@/lib/provider-apis/router");
      const config = await getProviderRoutingConfig();
      if (shouldAutoDispatch(config)) {
        // Trigger batch dispatch for verified orders only
        const dispatchableIds = created.filter((o) => !o.isUnverified).map((o) => o.id);
        if (dispatchableIds.length > 0) {
          dispatchOrdersBatch(dispatchableIds).catch((err) => {
            console.error("Auto dispatch error:", err);
          });
        }
      }
    } catch (err) {
      console.error("Auto-dispatch check error:", err);
    }

    return NextResponse.json({
      orders: created,
      batches: createdBatches,
      total,
      count: created.length,
      newBalance: updatedBalance,
    });
  } catch (err) {
    return handleRouteError(err);
  } finally {
    if (userIdForLock) {
      inFlightUserSubmissions.delete(userIdForLock);
    }
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireUser();
    const { searchParams } = new URL(request.url);
    const page = Math.max(1, Number(searchParams.get("page") ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(searchParams.get("pageSize") ?? 20)));
    const status = searchParams.get("status");
    const network = searchParams.get("network");
    const q = searchParams.get("q");
    const source = searchParams.get("source");
    const from = searchParams.get("from");
    const to = searchParams.get("to");

    const where: Record<string, unknown> = { userId: user.id };
    if (status) where.status = normalizeOrderStatus(status);
    if (network) where.network = network;
    if (source === "API") {
      where.source = "API";
    } else if (source === "WEB" || source === "SINGLE") {
      where.source = { not: "API" };
    }
    if (q) {
      const trimmed = q.trim();
      const parsedId = parseOrderCode(trimmed);
      const idMatch = trimmed.match(/^(?:ORD-|API-)?0*(\d+)$/i);
      const orConditions: any[] = [
        { phoneNumber: { contains: trimmed } },
        { externalReference: { contains: trimmed } },
        { batch: { is: { batchCode: { contains: trimmed } } } },
      ];
      if (parsedId !== null && parsedId < 2147483647) {
        orConditions.push({ id: parsedId });
      } else if (idMatch && Number(idMatch[1]) < 2147483647) {
        orConditions.push({ id: Number(idMatch[1]) });
      }
      where.OR = orConditions;
    }
    if (from || to) {
      where.createdAt = {};
      if (from) (where.createdAt as Record<string, Date>).gte = new Date(from);
      if (to) (where.createdAt as Record<string, Date>).lte = new Date(to);
    }

    const [data, total] = await Promise.all([
      prisma.order.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          dataPackage: {
            select: { name: true },
          },
          apiCredential: {
            select: { name: true, keyPrefix: true },
          },
          batch: {
            select: {
              id: true,
              batchCode: true,
              status: true,
            },
          },
          deliveryReports: {
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              seq: true,
              status: true,
              proofImageMime: true,
            },
          },
        },
      }),
      prisma.order.count({ where }),
    ]);

    // On-demand sync for in-flight Clickyfied orders on this page (throttled to 120s and poller enabled)
    const pollerSetting = await prisma.systemSetting.findUnique({
      where: { key: "provider_sync_poller_enabled" },
    });
    const pollerEnabled = pollerSetting?.value !== "false";

    if (pollerEnabled) {
      const inFlightClickyfied = data.filter(
        (o) =>
          (o.status === "PENDING" || o.status === "PROCESSING") &&
          o.providerReference?.startsWith("CLICKYFIED:") &&
          Date.now() - new Date(o.updatedAt).getTime() > 120000
      );

      if (inFlightClickyfied.length > 0) {
        try {
          const { syncClickyfiedOrder } = await import("@/lib/provider-apis/router");
          await Promise.allSettled(
            inFlightClickyfied.slice(0, 5).map(async (o) => {
              const res = await syncClickyfiedOrder(o, "User Dashboard Sync");
              if (res.changed && res.newStatus) {
                o.status = res.newStatus;
              }
            })
          );
        } catch (syncErr) {
          console.error("On-demand orders sync error:", syncErr);
        }
      }

      // On-demand sync for open delivery reports on this page (throttled to 120s)
      const ordersWithOpenReports = data.filter(
        (o: any) =>
          o.deliveryReports?.some((r: any) => ["OPEN", "UNDER_REVIEW", "INVESTIGATING"].includes(r.status)) &&
          (o.providerReference?.startsWith("CLICKYFIED:") || o.externalReference) &&
          Date.now() - new Date(o.updatedAt).getTime() > 120000
      );

      if (ordersWithOpenReports.length > 0) {
        try {
          const { syncClickyfiedDeliveryReport } = await import("@/lib/provider-apis/router");
          await Promise.allSettled(
            ordersWithOpenReports.slice(0, 5).map(async (o: any) => {
              const rep = o.deliveryReports?.find((r: any) =>
                ["OPEN", "UNDER_REVIEW", "INVESTIGATING"].includes(r.status)
              );
            if (rep) {
              const res = await syncClickyfiedDeliveryReport(rep.id, "Orders Page View Sync");
              if (res.changed) {
                const refreshed = await prisma.deliveryReport.findUnique({
                  where: { id: rep.id },
                  select: { id: true, seq: true, status: true, proofImageMime: true },
                });
                if (refreshed) {
                  rep.status = refreshed.status;
                  rep.proofImageMime = refreshed.proofImageMime;
                }
                const refreshedOrder = await prisma.order.findUnique({
                  where: { id: o.id },
                  select: { status: true, failureReason: true },
                });
                if (refreshedOrder) {
                  o.status = refreshedOrder.status;
                  o.failureReason = refreshedOrder.failureReason;
                }
              }
            }
          })
        );
      } catch (repSyncErr) {
        console.error("On-demand orders delivery report sync error:", repSyncErr);
      }
    }
  }

    // Queue positions across the user's pending/processing orders
    const queueRows = await prisma.order.findMany({
      where: { userId: user.id, status: { in: ["PENDING", "PROCESSING"] } },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    const queueTotal = queueRows.length;
    const positionOf = new Map<number, number>();
    queueRows.forEach((row, index) => positionOf.set(row.id, index + 1));

    const isStaff = user.role === "ADMIN" || user.role === "MANAGER";
    const dataWithQueue = data.map((order) => {
      const isDelivered = order.status === "SUCCESS" || order.status === "COMPLETED";
      const deliveredAt = isDelivered ? (order.completedAt ?? order.updatedAt) : null;
      return {
        ...order,
        providerReference: isStaff ? order.providerReference : null,
        completedAt: deliveredAt ? new Date(deliveredAt).toISOString() : null,
        failureReason: null,
        queuePosition: positionOf.get(order.id) ?? null,
        queueTotal,
      };
    });

    return NextResponse.json({
      data: dataWithQueue,
      total,
      page,
      pageSize,
      pages: Math.ceil(total / pageSize),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

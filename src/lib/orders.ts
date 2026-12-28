import { prisma } from "./prisma";
import { syncCommissionForOrder, processStorefrontPaystackRefund } from "./storefront";
import { dispatchWebhookEvent } from "./webhooks";
import {
  canTransition,
  normalizeOrderStatus,
  type BatchStatus,
  type ExportBatchStatus,
  type OrderStatus,
} from "./types";

import { validateMtnOrderRecipient } from "./mtn-verification";
import { distributeAffiliateCommissions, reverseAffiliateCommissions } from "./affiliate";

export async function getSetting(key: string, fallback = ""): Promise<string> {
  try {
    const row = await prisma.systemSetting.findUnique({ where: { key } });
    return row?.value ?? fallback;
  } catch {
    return fallback;
  }
}

export async function setSetting(key: string, value: string): Promise<void> {
  await prisma.systemSetting.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  });
}

export async function isOrderProcessingHalted(): Promise<boolean> {
  return (await getSetting("order_processing_halted", "false")) === "true";
}

export function normalizeNetwork(network?: string | null): "MTN" | "TELECEL" | "AIRTELTIGO" | null {
  if (!network) return null;
  const upper = network.toUpperCase().trim();
  if (upper.startsWith("MTN")) return "MTN";
  if (upper.startsWith("TELECEL") || upper.startsWith("VODAFONE") || upper === "VODA") return "TELECEL";
  if (upper.startsWith("AIRTEL") || upper.startsWith("TIGO") || upper === "AT") return "AIRTELTIGO";
  return null;
}

export function normalizeApiNetwork(
  network?: string | null
): "MTN" | "TELECEL" | "AIRTELTIGO" | "AIRTELTIGO_BIGTIME" | null {
  if (!network) return null;
  const upper = network.toUpperCase().trim().replace(/[\s-]+/g, "_");
  if (
    upper === "AIRTELTIGO_BIGTIME" ||
    upper === "AIRTELTIGO_BIG_TIME" ||
    upper === "AT_BIGTIME" ||
    upper === "AT_BIG_TIME" ||
    upper === "BIGTIME" ||
    upper === "BIG_TIME"
  ) {
    return "AIRTELTIGO_BIGTIME";
  }
  if (
    upper === "AIRTELTIGO" ||
    upper === "AT" ||
    upper === "AT_ISHARE" ||
    upper === "AIRTELTIGO_ISHARE" ||
    upper === "ISHARE" ||
    upper.startsWith("AIRTEL") ||
    upper.startsWith("TIGO")
  ) {
    return "AIRTELTIGO";
  }
  if (upper.startsWith("MTN")) return "MTN";
  if (upper.startsWith("TELECEL") || upper.startsWith("VODAFONE") || upper === "VODA") return "TELECEL";
  return null;
}

export async function isNetworkOrdersPaused(network?: string | null): Promise<boolean> {
  if (await isOrderProcessingHalted()) return true;
  if (network) {
    const upper = network.toUpperCase().trim();
    if (upper === "AIRTELTIGO_BIGTIME" || upper.includes("BIGTIME") || upper.includes("BIG_TIME")) {
      return (await getSetting("network_airteltigo_bigtime_enabled", "true")) === "false";
    }
  }
  const net = normalizeNetwork(network);
  if (!net) return false;
  if (net === "MTN") {
    return (await getSetting("network_mtn_enabled", "true")) === "false";
  }
  if (net === "TELECEL") {
    return (await getSetting("network_telecel_enabled", "true")) === "false";
  }
  if (net === "AIRTELTIGO") {
    return (await getSetting("network_airteltigo_enabled", "true")) === "false";
  }
  return false;
}

export async function getNetworkPauseSettings(): Promise<{
  isHalted: boolean;
  networkStatus: {
    MTN: boolean;
    TELECEL: boolean;
    AIRTELTIGO: boolean;
    AIRTELTIGO_BIGTIME: boolean;
  };
}> {
  const [halted, mtnVal, telecelVal, atVal, atBtVal] = await Promise.all([
    isOrderProcessingHalted(),
    getSetting("network_mtn_enabled", "true"),
    getSetting("network_telecel_enabled", "true"),
    getSetting("network_airteltigo_enabled", "true"),
    getSetting("network_airteltigo_bigtime_enabled", "true"),
  ]);
  const mtnEnabled = !halted && mtnVal !== "false";
  const telecelEnabled = !halted && telecelVal !== "false";
  const atEnabled = !halted && atVal !== "false";
  const atBtEnabled = !halted && atBtVal !== "false";
  return {
    isHalted: halted,
    networkStatus: {
      MTN: mtnEnabled,
      TELECEL: telecelEnabled,
      AIRTELTIGO: atEnabled,
      AIRTELTIGO_BIGTIME: atBtEnabled,
    },
  };
}


export async function getPricingForProfile(
  profileId: string | null,
  gbAmount: number,
  network?: string | null
): Promise<number | null> {
  if (!profileId) return null;

  if (network) {
    try {
      const netUpper = network.toUpperCase();
      const setting = await prisma.systemSetting.findUnique({
        where: { key: `pricing_profile_network_rates:${profileId}` },
      });
      if (setting?.value) {
        const netRates = JSON.parse(setting.value);
        if (Array.isArray(netRates[netUpper])) {
          const match = netRates[netUpper].find(
            (t: { gbAmount: number; priceGHS: number }) => t.gbAmount === gbAmount
          );
          if (match && typeof match.priceGHS === "number" && match.priceGHS > 0) {
            return match.priceGHS;
          }
        }
      }
    } catch {
      // ignore
    }
  }

  const tier = await prisma.priceTier.findUnique({
    where: { profileId_gbAmount: { profileId, gbAmount } },
  });
  return tier ? tier.priceGHS : null;
}

export async function getPromoExcludedUserIds(): Promise<Set<string>> {
  try {
    const row = await prisma.systemSetting.findUnique({
      where: { key: "promo_pricing_excluded_user_ids" },
    });
    if (!row?.value) return new Set();
    const parsed = JSON.parse(row.value);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.map((id) => String(id).trim()).filter(Boolean));
  } catch {
    return new Set();
  }
}

export async function getActivePromoProfile() {
  const [activeRow, idRow] = await Promise.all([
    prisma.systemSetting.findUnique({ where: { key: "promo_pricing_active" } }),
    prisma.systemSetting.findUnique({ where: { key: "promo_pricing_profile_id" } }),
  ]);
  if (activeRow?.value !== "true" || !idRow?.value) return null;
  const promo = await prisma.pricingProfile.findUnique({ where: { id: idRow.value } });
  if (!promo || !promo.active) return null;
  return promo;
}

export async function getDefaultProfileId(): Promise<string | null> {
  const profile = await prisma.pricingProfile.findFirst({
    where: { isDefault: true },
    select: { id: true },
  });
  return profile?.id ?? null;
}

export async function getUserAssignedPricingProfile(
  userIdOrUser: string | { id?: string; role?: string; pricingProfileId?: string | null; referredById?: string | null },
  options: { skipPromo?: boolean } = {}
) {
  const targetUserId =
    typeof userIdOrUser === "string" ? userIdOrUser : userIdOrUser?.id;

  if (!options.skipPromo) {
    const promo = await getActivePromoProfile();
    if (promo) {
      let isAffiliateUser =
        typeof userIdOrUser !== "string" && Boolean(userIdOrUser?.referredById);
      if (
        !isAffiliateUser &&
        targetUserId &&
        (typeof userIdOrUser === "string" || userIdOrUser?.referredById === undefined)
      ) {
        const refRow = await prisma.user.findUnique({
          where: { id: targetUserId },
          select: { referredById: true },
        });
        isAffiliateUser = Boolean(refRow?.referredById);
      }

      if (!isAffiliateUser) {
        const excludedIds = await getPromoExcludedUserIds();
        if (!targetUserId || !excludedIds.has(targetUserId)) {
          return promo;
        }
      }
    }
  }

  let role: string | undefined;
  let profileId: string | null | undefined;

  if (typeof userIdOrUser === "string") {
    const user = await prisma.user.findUnique({
      where: { id: userIdOrUser },
      select: { role: true, pricingProfileId: true },
    });
    role = user?.role;
    profileId = user?.pricingProfileId;
  } else {
    role = userIdOrUser.role;
    profileId = userIdOrUser.pricingProfileId;
    if (role === undefined && userIdOrUser.id) {
      const user = await prisma.user.findUnique({
        where: { id: userIdOrUser.id },
        select: { role: true, pricingProfileId: true },
      });
      role = user?.role;
      if (profileId === undefined) profileId = user?.pricingProfileId;
    }
  }

  // 1. If user has an explicit pricingProfileId, look it up directly
  if (profileId) {
    const profile = await prisma.pricingProfile.findUnique({ where: { id: profileId } });
    if (profile) return profile;
  }

  // 2. If user's role is RESELLER, look up the RESELLER pricing profile
  if (role === "RESELLER") {
    const resellerProfile = await prisma.pricingProfile.findFirst({
      where: { type: "RESELLER" },
    });
    if (resellerProfile) return resellerProfile;
  }

  // 3. Fallback: Default profile
  return prisma.pricingProfile.findFirst({
    where: { isDefault: true },
  });
}

export async function verifyUserPricingProfileActive(
  userIdOrUser: string | { id?: string; role?: string; pricingProfileId?: string | null }
): Promise<{ allowed: boolean; profile: any | null; error?: string }> {
  const profile = await getUserAssignedPricingProfile(userIdOrUser);
  if (profile && !profile.active) {
    return {
      allowed: false,
      profile,
      error: `Your pricing plan (${profile.name}) is currently disabled by administrator. You cannot purchase data at this time. Please contact support.`,
    };
  }
  return {
    allowed: true,
    profile,
  };
}

export async function getEffectivePricingProfileForUser(
  userIdOrUser: string | { id?: string; role?: string; pricingProfileId?: string | null }
) {
  const profile = await getUserAssignedPricingProfile(userIdOrUser);
  // If the user's applicable pricing profile is disabled, do NOT fall back to default retail
  if (!profile || !profile.active) {
    return null;
  }
  return profile;
}

/**
 * Returns the effective affiliate package price overrides for a sub-agent.
 * Priority: assigned AffiliatePricingProfile -> parent default profile -> legacy profileId: null rows.
 */
export async function getSubAgentAffiliatePriceMap(
  subAgentId: string | null | undefined,
  parentAgentId: string | null | undefined,
  knownAffiliateProfileId?: string | null
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (!parentAgentId) return map;

  let profileId = knownAffiliateProfileId;
  if (profileId === undefined && subAgentId) {
    const sub = await prisma.user.findUnique({
      where: { id: subAgentId },
      select: { affiliateProfileId: true },
    });
    profileId = sub?.affiliateProfileId ?? null;
  }

  let activeProfileId: string | null = null;
  if (profileId) {
    const assigned = await prisma.affiliatePricingProfile.findFirst({
      where: { id: profileId, agentId: parentAgentId },
      select: { id: true },
    });
    activeProfileId = assigned?.id ?? null;
  }

  if (!activeProfileId) {
    const defaultProfile = await prisma.affiliatePricingProfile.findFirst({
      where: { agentId: parentAgentId, isDefault: true },
      select: { id: true },
    });
    activeProfileId = defaultProfile?.id ?? null;
  }

  const rows = activeProfileId
    ? await prisma.affiliatePackagePrice.findMany({
        where: { profileId: activeProfileId },
        select: { packageId: true, priceGHS: true },
      })
    : await prisma.affiliatePackagePrice.findMany({
        where: { agentId: parentAgentId, profileId: null },
        select: { packageId: true, priceGHS: true },
      });

  for (const row of rows) {
    if (row.priceGHS > 0) map.set(row.packageId, row.priceGHS);
  }
  return map;
}

export async function resolveUserWholesalePrice(
  userIdOrUser:
    | string
    | {
        id?: string;
        role?: string;
        pricingProfileId?: string | null;
        referredById?: string | null;
        affiliateProfileId?: string | null;
      },
  pkg: { id?: string; gbAmount: number; network: string; retailPriceGHS?: number | null },
  depth = 0
): Promise<number> {
  // Check affiliate parent custom pricing first (max depth 5)
  if (depth < 5) {
    const userId = typeof userIdOrUser === "string" ? userIdOrUser : userIdOrUser.id;
    let referredById =
      typeof userIdOrUser === "string" ? undefined : userIdOrUser.referredById;
    let affiliateProfileId =
      typeof userIdOrUser === "string" ? undefined : userIdOrUser.affiliateProfileId;

    if (userId && (referredById === undefined || affiliateProfileId === undefined)) {
      const u = await prisma.user.findUnique({
        where: { id: userId },
        select: { referredById: true, affiliateProfileId: true },
      });
      if (referredById === undefined) referredById = u?.referredById ?? null;
      if (affiliateProfileId === undefined) affiliateProfileId = u?.affiliateProfileId ?? null;
    }

    if (referredById) {
      const parentCost = await resolveUserWholesalePrice(referredById, pkg, depth + 1);
      let pkgId = pkg.id;
      if (!pkgId) {
        const foundPkg = await prisma.dataPackage.findUnique({
          where: {
            network_gbAmount: { network: pkg.network, gbAmount: pkg.gbAmount },
          },
          select: { id: true },
        });
        pkgId = foundPkg?.id;
      }

      if (pkgId) {
        let activeProfileId: string | null = null;
        if (affiliateProfileId) {
          const assigned = await prisma.affiliatePricingProfile.findFirst({
            where: { id: affiliateProfileId, agentId: referredById },
            select: { id: true },
          });
          activeProfileId = assigned?.id ?? null;
        }
        if (!activeProfileId) {
          const defaultProfile = await prisma.affiliatePricingProfile.findFirst({
            where: { agentId: referredById, isDefault: true },
            select: { id: true },
          });
          activeProfileId = defaultProfile?.id ?? null;
        }

        const affPrice = activeProfileId
          ? await prisma.affiliatePackagePrice.findUnique({
              where: {
                profileId_packageId: {
                  profileId: activeProfileId,
                  packageId: pkgId,
                },
              },
              select: { priceGHS: true },
            })
          : await prisma.affiliatePackagePrice.findFirst({
              where: {
                agentId: referredById,
                profileId: null,
                packageId: pkgId,
              },
              select: { priceGHS: true },
            });

        if (affPrice && affPrice.priceGHS > 0) {
          return Math.max(parentCost, affPrice.priceGHS);
        }
      }
    }
  }

  const status = await verifyUserPricingProfileActive(userIdOrUser);
  if (!status.allowed) {
    throw new Error(
      status.error || "Your pricing plan is currently disabled. You cannot purchase data at this time. Please contact support."
    );
  }
  const profile = status.profile;
  if (profile) {
    const price = await getPricingForProfile(profile.id, pkg.gbAmount, pkg.network);
    if (price != null && price > 0) return price;
  }
  // If promo is active and didn't define this tier, fall back to user's own assigned profile
  const promo = await getActivePromoProfile();
  if (promo && profile?.id === promo.id) {
    const originalProfile = await getUserAssignedPricingProfile(userIdOrUser, { skipPromo: true });
    if (originalProfile && originalProfile.active && originalProfile.id !== promo.id) {
      const origPrice = await getPricingForProfile(originalProfile.id, pkg.gbAmount, pkg.network);
      if (origPrice != null && origPrice > 0) return origPrice;
    }
  }
  // Check default profile fallback if user's profile didn't specify this tier
  const defaultProfileId = await getDefaultProfileId();
  if (defaultProfileId && profile?.id !== defaultProfileId) {
    const defPrice = await getPricingForProfile(defaultProfileId, pkg.gbAmount, pkg.network);
    if (defPrice != null && defPrice > 0) return defPrice;
  }
  return (pkg.retailPriceGHS && pkg.retailPriceGHS > 0) ? pkg.retailPriceGHS : 0;
}

export interface CreateOrderInput {
  userId: string;
  phoneNumber: string;
  network: string;
  gbAmount: number;
  packageId?: string | null;
  amount?: number;
  source?: "WEB" | "API" | "STOREFRONT";
  batchId?: string | null;
  externalReference?: string | null;
  apiCredentialId?: string | null;
  isSandbox?: boolean;
  createdAt?: Date;
  status?: OrderStatus;
  historyNote?: string;
  historyBy?: string;
  skipMtnValidation?: boolean;
  skipAutoDispatch?: boolean;
}

/**
 * Creates a single recipient order. Orders start as PENDING and are submitted
 * to the provider by the admin export workflow (PENDING -> PROCESSING), so the
 * pending queue is meaningful and networks are never mixed inside an export.
 */
export async function createOrder(
  input: CreateOrderInput,
  client: any = prisma
) {
  const profileStatus = await verifyUserPricingProfileActive(input.userId);
  if (!profileStatus.allowed) {
    throw new Error(
      profileStatus.error || "Your pricing plan is currently disabled. You cannot purchase data at this time. Please contact support."
    );
  }

  const userRecord = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { id: true, role: true, pricingProfileId: true },
  });
  const profile = userRecord ? await getEffectivePricingProfileForUser(userRecord) : null;
  const profileId = profile?.id ?? null;

  let price: number | null | undefined = input.amount;
  if (price == null) {
    if (profileId) {
      const customPrice = await getPricingForProfile(profileId, input.gbAmount, input.network);
      if (customPrice != null) price = customPrice;
    }
    if (price == null && input.packageId) {
      const pkg = await prisma.dataPackage.findUnique({ where: { id: input.packageId } });
      if (pkg?.retailPriceGHS != null) price = pkg.retailPriceGHS;
    }
    if (price == null && input.network && input.gbAmount) {
      const pkg = await prisma.dataPackage.findUnique({
        where: { network_gbAmount: { network: input.network, gbAmount: input.gbAmount } },
      });
      if (pkg?.retailPriceGHS != null) price = pkg.retailPriceGHS;
    }
    if (price == null) {
      const effectiveProfileId = profileId ?? (await getDefaultProfileId());
      price = await getPricingForProfile(effectiveProfileId, input.gbAmount, input.network);
    }
  }

  if (price == null || price <= 0) {
    throw new Error("No price configured or invalid price for this package. Orders cannot have a zero or negative price.");
  }

  if (await isNetworkOrdersPaused(input.network)) {
    throw new Error(`${input.network} orders are temporarily paused by administrator for maintenance.`);
  }

  // Check if phone number is blocked from purchasing on the system
  const { isPhoneNumberBlocked } = await import("./blocked-numbers");
  if (await isPhoneNumberBlocked(input.phoneNumber)) {
    throw new Error(`This phone number (${input.phoneNumber}) is blocked from purchasing on our system.`);
  }

  // Central MTN Number Verification Check (§16, §17)
  if (!input.skipMtnValidation) {
    await validateMtnOrderRecipient(input.phoneNumber, input.network, input.userId, {
      throwOnFailure: true,
    });
  }

  const status = input.status ?? "PENDING";
  const createdAt = input.createdAt ?? new Date();

  const order = await client.order.create({
    data: {
      userId: input.userId,
      phoneNumber: input.phoneNumber,
      network: input.network,
      gbAmount: input.gbAmount,
      packageId: input.packageId ?? null,
      amount: price,
      status,
      source: input.source ?? "WEB",
      batchId: input.batchId ?? null,
      externalReference: input.externalReference ?? null,
      apiCredentialId: input.apiCredentialId ?? null,
      isSandbox: input.isSandbox ?? false,
      createdAt,
      updatedAt: createdAt,
      history: {
        create: {
          status,
          previousStatus: null,
          note: input.historyNote ?? "Order created",
          changedBy: input.historyBy ?? "system",
          createdAt,
        },
      },
    },
  });

  // If provider API routing is enabled (or Clickify sandbox is active), auto-dispatch the new order
  if (!input.skipAutoDispatch) {
    try {
      const { getProviderRoutingConfig, dispatchOrder, shouldAutoDispatch } = await import("./provider-apis/router");
      const config = await getProviderRoutingConfig();
      if (shouldAutoDispatch(config)) {
        dispatchOrder(order.id).catch((err) => {
          console.error(`Auto-dispatch failed for order #${order.id}:`, err);
        });
      }
    } catch (err) {
      console.error(`Provider routing check failed for order #${order.id}:`, err);
    }
  }

  return order;
}

/**
 * Recomputes an OrderBatch status from the individual order statuses (§24).
 */
export async function recomputeBatchStatus(
  batchId: string | null | undefined,
  client: Pick<typeof prisma, "order" | "orderBatch"> = prisma
): Promise<BatchStatus | null> {
  if (!batchId) return null;
  const grouped = await client.order.groupBy({
    by: ["status"],
    where: { batchId },
    _count: { _all: true },
  });
  const counts: Record<string, number> = {};
  let total = 0;
  for (const row of grouped) {
    counts[row.status] = row._count._all;
    total += row._count._all;
  }
  const pending = counts["PENDING"] ?? 0;
  const completed = counts["SUCCESS"] ?? 0;
  const failed = counts["FAILED"] ?? 0;
  const cancelled = counts["CANCELLED"] ?? 0;
  const refunded = counts["REFUNDED"] ?? 0;
  const processing = counts["PROCESSING"] ?? 0;

  const next = computeBatchStatusFromCounts(counts);

  const batch = await client.orderBatch.findUnique({
    where: { id: batchId },
    select: { status: true },
  });
  if (!batch || batch.status === next) return next;
  await client.orderBatch.update({ where: { id: batchId }, data: { status: next } });
  return next;
}

/**
 * Computes OrderBatch status from per-status counts (§24).
 */
export function computeBatchStatusFromCounts(
  counts: Record<string, number>
): BatchStatus {
  let total = 0;
  for (const value of Object.values(counts)) total += value;

  const pending = counts["PENDING"] ?? 0;
  const completed = counts["SUCCESS"] ?? 0;
  const failed = counts["FAILED"] ?? 0;
  const cancelled = counts["CANCELLED"] ?? 0;
  const refunded = counts["REFUNDED"] ?? 0;
  const processing = counts["PROCESSING"] ?? 0;

  if (total === 0) return "PENDING";
  if (completed === total) return "COMPLETED";
  if (cancelled === total) return "CANCELLED";
  if (failed + refunded === total) return "FAILED";
  if (processing > 0 || (pending > 0 && completed + failed + refunded + cancelled > 0)) {
    return "PROCESSING";
  }
  if (completed > 0) return "COMPLETED";
  return "PENDING";
}

/**
 * Derives an ExportBatch status from the per-status counts of its orders.
 * Mirrors the OrderBatch rules (§24): in-flight work always wins.
 */
export function computeExportStatusFromCounts(
  counts: Record<string, number>
): ExportBatchStatus | null {
  let total = 0;
  for (const value of Object.values(counts)) total += value;
  if (total === 0) return null; // nothing linked yet — keep current status

  const completed = counts["SUCCESS"] ?? 0;
  const failed = counts["FAILED"] ?? 0;
  const cancelled = counts["CANCELLED"] ?? 0;
  const refunded = counts["REFUNDED"] ?? 0;
  const inFlight = (counts["PROCESSING"] ?? 0) + (counts["PENDING"] ?? 0);

  if (completed === total) return "COMPLETED";
  if (cancelled === total) return "CANCELLED";
  if (failed + refunded === total) return "FAILED";
  if (inFlight > 0) return "PROCESSING";
  if (completed > 0) return "COMPLETED";
  return "FAILED";
}

/**
 * Recomputes an ExportBatch status from the individual order statuses linked
 * via `exportBatchId`. Keeps the Export Center in sync when orders are
 * completed/failed/cancelled from anywhere in the admin panel.
 */
export async function recomputeExportBatchStatus(
  exportBatchId: string | null | undefined,
  client: Pick<typeof prisma, "order" | "exportBatch"> = prisma
): Promise<ExportBatchStatus | null> {
  if (!exportBatchId) return null;
  const grouped = await client.order.groupBy({
    by: ["status"],
    where: { exportBatchId },
    _count: { _all: true },
  });
  const counts: Record<string, number> = {};
  for (const row of grouped) counts[row.status] = row._count._all;

  const next = computeExportStatusFromCounts(counts);
  if (!next) return null;

  const exportBatch = await client.exportBatch.findUnique({
    where: { id: exportBatchId },
    select: { status: true },
  });
  if (!exportBatch || exportBatch.status === next) return next;
  await client.exportBatch.update({
    where: { id: exportBatchId },
    data: { status: next },
  });
  return next;
}

export interface Actor {
  id: string;
  label: string;
}

export async function changeOrderStatus(
  orderId: number,
  next: string,
  reason: string | null,
  actor: Actor,
  opts: { force?: boolean; skipBatchRecompute?: boolean } = {}
): Promise<{ changed: boolean; override?: boolean }> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      batch: { select: { batchCode: true } },
    },
  });
  if (!order) throw new Error("Order not found");

  const target = normalizeOrderStatus(next);
  if (order.status === target) return { changed: false };

  const hadClickyfiedRef = Boolean(
    order.clickyfiedBatchId ||
      order.providerReference?.startsWith("CLICKYFIED:") ||
      order.providerReference?.startsWith("CLICKYFIED_CLAIMED:") ||
      order.providerReference?.startsWith("CLICKYFIED_MANUAL_HOLD")
  );
  const hadProviderRef = Boolean(
    hadClickyfiedRef ||
      order.providerReference?.startsWith("GHCONNECT:") ||
      order.providerReference?.startsWith("BIGWIN:") ||
      order.providerReference?.startsWith("ADH:")
  );

  const { allowed, override } = canTransition(order.status, target);
  if (!allowed && !opts.force) {
    throw new Error(
      `Illegal status transition ${order.status} → ${target}. Use the override option to force it.`
    );
  }
  if (override && !opts.force) {
    return { changed: false, override: true };
  }

  const note =
    target === "FAILED" && reason ? reason : reason ?? (override ? "Admin override" : undefined);

  await prisma.$transaction([
    prisma.order.update({
      where: { id: orderId },
      data: {
        status: target,
        // The 24h "Not Received" reporting window starts at completion (§3)
        ...(target === "SUCCESS" ? { completedAt: new Date() } : {}),
        ...(target === "PENDING"
          ? {
              exportBatchId: null,
              clickyfiedBatchId: null,
              // Never clear providerReference back to null if Clickify already received this order —
              // hold it in manual mode so the auto-batch runner cannot re-dispatch it.
              providerReference: hadClickyfiedRef
                ? "CLICKYFIED_MANUAL_HOLD:ADMIN_RESET"
                : hadProviderRef
                ? order.providerReference
                : null,
            }
          : {}),
        failureReason: target === "FAILED" ? reason || order.failureReason : null,
      },
    }),
    prisma.orderStatusHistory.create({
      data: {
        orderId,
        status: target,
        previousStatus: order.status,
        note: note ?? undefined,
        changedBy: actor.label,
      },
    }),
  ]);

  if (!opts.skipBatchRecompute) {
    await recomputeBatchStatus(order.batchId);
    await recomputeExportBatchStatus(order.exportBatchId);
  }

  // Storefront commission lifecycle (§25/§38): release on SUCCESS, reverse on
  // refund/failure. No-op for ordinary orders.
  await syncCommissionForOrder(orderId, target);

  if (target === "SUCCESS") {
    await distributeAffiliateCommissions(orderId).catch((err) =>
      console.error("[Affiliate] Commission distribution error:", err)
    );
  }

  if (target === "REFUNDED" || target === "FAILED" || target === "CANCELLED") {
    await reverseAffiliateCommissions(orderId).catch((err) =>
      console.error("[Affiliate] Commission reversal error:", err)
    );
  }

  // If order is REFUNDED, FAILED, or CANCELLED:
  // Ordinary orders (WEB / API): refund to user's wallet balance if not already refunded.
  // Storefront orders: DO NOT credit the agent's wallet — customer is refunded via Paystack/manual.
  if (target === "REFUNDED" || target === "FAILED" || target === "CANCELLED") {
    const isStorefront =
      order.source === "STOREFRONT" ||
      Boolean(await prisma.storefrontOrder.findUnique({ where: { underlyingOrderId: orderId } }));

    if (!isStorefront && order.userId) {
      const existingRefund = await prisma.walletTransaction.findFirst({
        where: {
          userId: order.userId,
          reference: `REF-ORDER-${order.id}`,
        },
      });

      if (!existingRefund) {
        await prisma.$transaction([
          prisma.user.update({
            where: { id: order.userId },
            data: { balance: { increment: order.amount } },
          }),
          prisma.walletTransaction.create({
            data: {
              userId: order.userId,
              type: "REFUND",
              amount: order.amount,
              status: "APPROVED",
              reference: `REF-ORDER-${order.id}`,
              note: `Refund for ${target === "FAILED" ? "Failed" : target === "CANCELLED" ? "Cancelled" : "Refunded"} Order #${order.id} (${order.phoneNumber})`,
            },
          }),
        ]);
      }
    } else if (isStorefront) {
      let paystackAutoRefunded = false;
      let paystackRefundSummary = "";
      let paystackRefundFailedMsg = "";

      if (target === "REFUNDED") {
        const psRefund = await processStorefrontPaystackRefund(orderId, reason);
        if (psRefund.refunded && psRefund.amountPesewas) {
          paystackAutoRefunded = true;
          const ghsAmt = (psRefund.amountPesewas / 100).toFixed(2);
          paystackRefundSummary = `Paystack auto-refunded: GHS ${ghsAmt}${psRefund.refundId ? ` (Ref: ${psRefund.refundId})` : ""}`;
        } else if (psRefund.attempted && !psRefund.refunded && psRefund.error) {
          paystackRefundFailedMsg = psRefund.error;
        }
      }

      const curReason = order.failureReason || reason || "";
      if (paystackAutoRefunded) {
        if (!curReason.toLowerCase().includes("paystack auto-refunded")) {
          await prisma.order.update({
            where: { id: orderId },
            data: {
              failureReason: curReason
                ? `${curReason} [${paystackRefundSummary}]`
                : paystackRefundSummary,
            },
          });
        }
      } else if (paystackRefundFailedMsg) {
        if (!curReason.toLowerCase().includes("manual refund")) {
          const failNote = `Paystack auto-refund failed: ${paystackRefundFailedMsg}. Manual refund required`;
          await prisma.order.update({
            where: { id: orderId },
            data: {
              failureReason: curReason ? `${curReason} [${failNote}]` : failNote,
            },
          });
        }
      } else if (!curReason.toLowerCase().includes("refund")) {
        await prisma.order.update({
          where: { id: orderId },
          data: {
            failureReason: curReason
              ? `${curReason} [Refund required: Storefront customer order]`
              : "Refund required: Storefront customer order",
          },
        });
      }

      // Automatically resolve any open delivery reports for this order
      const activeReports = await prisma.deliveryReport.findMany({
        where: {
          orderId,
          status: { in: ["OPEN", "UNDER_REVIEW", "INVESTIGATING"] },
        },
      });
      for (const rep of activeReports) {
        const reportMsg = paystackAutoRefunded
          ? `Order marked as ${target}. ${paystackRefundSummary} (minus 2% Paystack fee).`
          : `Order marked as ${target}. Storefront order flagged for manual refund.`;

        await prisma.deliveryReport.update({
          where: { id: rep.id },
          data: {
            status: "REFUNDED",
            resolvedAt: new Date(),
            resolvedBy: actor.label,
            adminResponse:
              rep.adminResponse ||
              (paystackAutoRefunded
                ? `Order refunded automatically via Paystack (${paystackRefundSummary}, minus 2% Paystack fee).`
                : "Order failed on provider. Storefront customer manual refund required."),
          },
        });
        await prisma.deliveryReportEvent.create({
          data: {
            reportId: rep.id,
            type: "REFUND",
            message: reportMsg,
            actorLabel: actor.label,
          },
        });
      }
      // Skip the non-storefront deliveryReport loop below
    }

    if (!isStorefront) {
      // Automatically resolve any open delivery reports for this order
      const activeReports = await prisma.deliveryReport.findMany({
        where: {
          orderId,
          status: { in: ["OPEN", "UNDER_REVIEW", "INVESTIGATING"] },
        },
      });
      for (const rep of activeReports) {
        const reportMsg = `Order marked as ${target}. Refund credited to user wallet.`;

        await prisma.deliveryReport.update({
          where: { id: rep.id },
          data: {
            status: "REFUNDED",
            resolvedAt: new Date(),
            resolvedBy: actor.label,
            adminResponse:
              rep.adminResponse || "Order failed on provider. Amount refunded to user wallet.",
          },
        });
        await prisma.deliveryReportEvent.create({
          data: {
            reportId: rep.id,
            type: "REFUND",
            message: reportMsg,
            actorLabel: actor.label,
          },
        });
      }
    }
  }

  // Webhook notification for API and order status updates
  const eventMap: Record<string, "order.created" | "order.processing" | "order.completed" | "order.failed" | "order.cancelled"> = {
    PENDING: "order.created",
    PROCESSING: "order.processing",
    SUCCESS: "order.completed",
    FAILED: "order.failed",
    CANCELLED: "order.cancelled",
  };
  const webhookEvent = eventMap[target];
  if (webhookEvent && order.userId) {
    dispatchWebhookEvent(
      order.userId,
      webhookEvent,
      {
        orderId: `API-${order.id}`,
        reference: order.externalReference || null,
        batchCode: order.batch?.batchCode || null,
        batchOrderId: order.batch?.batchCode ? `API-${order.batch.batchCode}` : null,
        network: order.network,
        gbAmount: order.gbAmount,
        amount: order.amount,
        phoneNumber: order.phoneNumber,
        status: target === "SUCCESS" ? "COMPLETED" : target,
        failureReason: target === "FAILED" ? (reason || order.failureReason) : null,
        createdAt: order.createdAt,
        completedAt: target === "SUCCESS" ? new Date() : order.completedAt,
      },
      order.id
    ).catch(() => undefined);
  }

  return { changed: true, override };
}

/** Bulk status change. Returns applied + skipped counts and whether an override was required. */
export async function bulkChangeOrderStatus(
  orderIds: number[],
  next: string,
  reason: string | null,
  actor: Actor,
  opts: { force?: boolean } = {}
): Promise<{ applied: number; skipped: number; overrideRequired: boolean }> {
  let applied = 0;
  let skipped = 0;
  let overrideRequired = false;
  const target = normalizeOrderStatus(next);
  const protectedIds = new Set<number>();
  if (target === "PENDING" && orderIds.length > 0) {
    // Guard against accidental bulk "Select All -> Pending" resetting completed or already-dispatched orders
    const existingRows = await prisma.order.findMany({
      where: { id: { in: orderIds } },
      select: { id: true, status: true, providerReference: true, clickyfiedBatchId: true },
    });
    for (const row of existingRows) {
      const hasLiveProvider = Boolean(
        row.clickyfiedBatchId ||
          row.providerReference?.startsWith("CLICKYFIED:") ||
          row.providerReference?.startsWith("CLICKYFIED_CLAIMED:") ||
          row.providerReference?.startsWith("GHCONNECT:") ||
          row.providerReference?.startsWith("BIGWIN:") ||
          row.providerReference?.startsWith("ADH:")
      );
      if (row.status === "SUCCESS" || hasLiveProvider) {
        protectedIds.add(row.id);
      }
    }
  }

  for (const id of orderIds) {
    if (protectedIds.has(id)) {
      skipped += 1;
      continue;
    }
    try {
      const result = await changeOrderStatus(id, next, reason, actor, {
        ...opts,
        skipBatchRecompute: true,
      });
      if (result.changed) applied += 1;
      else skipped += 1;
      if (result.override) overrideRequired = true;
    } catch {
      skipped += 1;
    }
  }
  const batchRows = await prisma.order.findMany({
    where: { id: { in: orderIds }, batchId: { not: null } },
    select: { batchId: true },
    distinct: ["batchId"],
  });
  for (const row of batchRows) {
    await recomputeBatchStatus(row.batchId);
  }
  const exportBatchRows = await prisma.order.findMany({
    where: { id: { in: orderIds }, exportBatchId: { not: null } },
    select: { exportBatchId: true },
    distinct: ["exportBatchId"],
  });
  for (const row of exportBatchRows) {
    await recomputeExportBatchStatus(row.exportBatchId);
  }
  return { applied, skipped, overrideRequired };
}

/**
 * Resolves when an order was completed (§3): uses the stored completedAt when
 * present, otherwise derives it from the most recent SUCCESS history entry so
 * legacy orders created before the field existed still get a reporting window.
 */
export function deriveCompletedAt(order: {
  status: string;
  completedAt?: Date | null;
  history?: { status: string; createdAt: Date }[];
  updatedAt?: Date;
}): Date | null {
  if (order.status !== "SUCCESS" && order.status !== "COMPLETED") return null;
  if (order.completedAt) return order.completedAt;
  const successEntry = [...(order.history ?? [])]
    .reverse()
    .find((h) => h.status === "SUCCESS" || h.status === "COMPLETED");
  return successEntry?.createdAt ?? order.updatedAt ?? null;
}

export async function getOrderStats(where: Record<string, unknown>) {
  const [total, byStatus, revenue] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.groupBy({
      by: ["status"],
      where,
      _count: { _all: true },
    }),
    prisma.order.aggregate({
      where: { ...(where as any), status: "SUCCESS" },
      _sum: { amount: true },
    }),
  ]);

  const statusCounts: Record<string, number> = {};
  for (const row of byStatus) statusCounts[row.status] = row._count._all;

  return {
    total,
    success: statusCounts["SUCCESS"] ?? 0,
    pending: statusCounts["PENDING"] ?? 0,
    processing: statusCounts["PROCESSING"] ?? 0,
    failed: statusCounts["FAILED"] ?? 0,
    cancelled: statusCounts["CANCELLED"] ?? 0,
    refunded: statusCounts["REFUNDED"] ?? 0,
    revenue: revenue._sum.amount ?? 0,
  };
}

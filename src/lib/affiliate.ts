import { prisma } from "@/lib/prisma";
import { resolveUserWholesalePrice } from "@/lib/orders";
import { calculateMoMoWithdrawalFeeGHS } from "@/lib/withdrawal-fees";

export const MAX_AFFILIATE_TIERS = 5;
export const AFFILIATE_HOLD_HOURS = 24;
export const MIN_AFFILIATE_WITHDRAWAL_GHS = 1;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function getAffiliateHoldCutoff(): Date {
  return new Date(Date.now() - AFFILIATE_HOLD_HOURS * 60 * 60 * 1000);
}

/**
 * Generates a unique, human-friendly affiliate code (e.g. "TSK-A1B2C3").
 */
export async function generateUniqueAffiliateCode(name?: string | null): Promise<string> {
  const cleanName =
    (name || "TSK")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 4) || "TSK";

  for (let attempt = 0; attempt < 15; attempt++) {
    const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
    const candidate = `${cleanName}-${rand}`;
    const existing = await prisma.user.findUnique({
      where: { affiliateCode: candidate },
      select: { id: true },
    });
    if (!existing) return candidate;
  }

  return `AFF-${Date.now().toString(36).toUpperCase()}`;
}

/**
 * Resolves an affiliate code (case-insensitive) to the owning User ID.
 */
export async function resolveAffiliateOwnerId(code: string | null | undefined): Promise<string | null> {
  const trimmed = (code || "").trim().toUpperCase();
  if (!trimmed) return null;

  const owner = await prisma.user.findFirst({
    where: {
      affiliateCode: { equals: trimmed, mode: "insensitive" },
    },
    select: { id: true, status: true },
  });

  if (!owner || owner.status !== "ACTIVE") return null;
  return owner.id;
}

/**
 * Ensures a user has an affiliateCode assigned, generating one if missing.
 */
export async function ensureUserAffiliateCode(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, affiliateCode: true },
  });
  if (!user) throw new Error("User not found");
  if (user.affiliateCode) return user.affiliateCode;

  const code = await generateUniqueAffiliateCode(user.name);
  await prisma.user.update({
    where: { id: userId },
    data: { affiliateCode: code },
  });
  return code;
}

/**
 * Distributes multi-tier affiliate commissions when a sub-agent places an order.
 * Walks up the `referredById` chain up to MAX_AFFILIATE_TIERS levels.
 * At each step, the parent agent earns (subAgentCost - parentAgentCost) if positive.
 * Idempotent per originOrderId.
 */
export async function distributeAffiliateCommissions(orderId: number): Promise<void> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      user: { select: { id: true, name: true, email: true, referredById: true } },
      dataPackage: {
        select: { id: true, network: true, gbAmount: true, retailPriceGHS: true },
      },
    },
  });

  if (!order || !order.user || !order.user.referredById) return;
  if (order.isSandbox) return;
  if (order.status !== "SUCCESS") return;

  // Idempotency guard
  const existing = await prisma.affiliateCommission.findFirst({
    where: { originOrderId: orderId },
    select: { id: true },
  });
  if (existing) return;

  let pkg = order.dataPackage;
  if (!pkg) {
    pkg = await prisma.dataPackage.findUnique({
      where: {
        network_gbAmount: {
          network: order.network,
          gbAmount: order.gbAmount,
        },
      },
      select: { id: true, network: true, gbAmount: true, retailPriceGHS: true },
    });
  }
  if (!pkg) return;

  let currentSubAgentCost = order.amount;
  if (order.source === "STOREFRONT") {
    const sfOrder = await prisma.storefrontOrder.findUnique({
      where: { underlyingOrderId: order.id },
      select: { productCost: true },
    });
    currentSubAgentCost = sfOrder
      ? round2(sfOrder.productCost / 100)
      : await resolveUserWholesalePrice(order.userId, {
          id: pkg.id,
          network: pkg.network,
          gbAmount: pkg.gbAmount,
          retailPriceGHS: pkg.retailPriceGHS,
        });
  }
  const visited = new Set<string>([order.userId]);
  let currentParentId: string | null = order.user.referredById;

  for (let tierLevel = 1; tierLevel <= MAX_AFFILIATE_TIERS && currentParentId; tierLevel++) {
    if (visited.has(currentParentId)) break;
    visited.add(currentParentId);

    const parent: {
      id: string;
      name: string;
      status: string;
      referredById: string | null;
    } | null = await prisma.user.findUnique({
      where: { id: currentParentId },
      select: { id: true, name: true, status: true, referredById: true },
    });
    if (!parent || parent.status !== "ACTIVE") break;

    const parentCost = await resolveUserWholesalePrice(parent.id, {
      id: pkg.id,
      network: pkg.network,
      gbAmount: pkg.gbAmount,
      retailPriceGHS: pkg.retailPriceGHS,
    });

    const diff = round2(currentSubAgentCost - parentCost);
    const diffPesewas = Math.round(diff * 100);
    if (diff > 0 && diffPesewas > 0) {
      const ref = `AFF-ORDER-${order.id}-T${tierLevel}`;
      const desc = `Tier ${tierLevel} affiliate commission from ${order.user.name || order.user.email} on Order #${order.id} (${order.network} ${order.gbAmount}GB)`;

      await prisma.$transaction(async (tx) => {
        const existingWallet = await tx.storefrontWallet.findUnique({
          where: { userId: parent.id },
        });
        const walletBefore = existingWallet?.balance ?? 0;
        const walletAfter = walletBefore + diffPesewas;

        const wallet = existingWallet
          ? await tx.storefrontWallet.update({
              where: { id: existingWallet.id },
              data: { balance: { increment: diffPesewas } },
            })
          : await tx.storefrontWallet.create({
              data: {
                userId: parent.id,
                balance: diffPesewas,
                pendingBalance: 0,
              },
            });

        await tx.storefrontWalletTransaction.create({
          data: {
            walletId: wallet.id,
            type: "COMMISSION",
            amount: diffPesewas,
            balanceBefore: walletBefore,
            balanceAfter: walletAfter,
            reference: ref,
            description: desc,
          },
        });

        await tx.user.update({
          where: { id: parent.id },
          data: { affiliateBalance: { increment: diff } },
        });

        await tx.affiliateCommission.create({
          data: {
            beneficiaryId: parent.id,
            sourceUserId: order.userId,
            originOrderId: order.id,
            packageId: pkg.id,
            tierLevel,
            agentCost: parentCost,
            subAgentCost: currentSubAgentCost,
            amount: diff,
            status: "PAID",
          },
        });
      });
    }

    currentSubAgentCost = parentCost;
    currentParentId = parent.referredById;
  }
}

/**
 * Reverses any PAID affiliate commissions when an order is FAILED, CANCELLED, or REFUNDED.
 */
export async function reverseAffiliateCommissions(orderId: number): Promise<void> {
  const commissions = await prisma.affiliateCommission.findMany({
    where: { originOrderId: orderId, status: "PAID" },
  });
  if (commissions.length === 0) return;

  for (const comm of commissions) {
    const revRef = `AFF-REV-${orderId}-T${comm.tierLevel}`;
    const revPesewas = Math.round(comm.amount * 100);

    await prisma.$transaction(async (tx) => {
      await tx.affiliateCommission.update({
        where: { id: comm.id },
        data: { status: "REVERSED" },
      });

      await tx.user.update({
        where: { id: comm.beneficiaryId },
        data: { affiliateBalance: { decrement: comm.amount } },
      });

      const wallet = await tx.storefrontWallet.findUnique({
        where: { userId: comm.beneficiaryId },
      });
      if (wallet && revPesewas > 0) {
        const alreadyRev = await tx.storefrontWalletTransaction.findFirst({
          where: { walletId: wallet.id, reference: revRef },
          select: { id: true },
        });
        if (!alreadyRev) {
          const walletBefore = wallet.balance;
          const walletAfter = Math.max(0, walletBefore - revPesewas);
          await tx.storefrontWallet.update({
            where: { id: wallet.id },
            data: { balance: walletAfter },
          });
          await tx.storefrontWalletTransaction.create({
            data: {
              walletId: wallet.id,
              type: "COMMISSION_REVERSAL",
              amount: -revPesewas,
              balanceBefore: walletBefore,
              balanceAfter: walletAfter,
              reference: revRef,
              description: `Reversal of Tier ${comm.tierLevel} affiliate commission for Order #${orderId}`,
            },
          });
        }
      }
    });
  }
}

/**
 * Returns the sum of PAID affiliate commissions earned within the last 24h hold window.
 */
export async function getAgentHeldAffiliateBalance(agentId: string): Promise<number> {
  const cutoff = getAffiliateHoldCutoff();
  const agg = await prisma.affiliateCommission.aggregate({
    where: {
      beneficiaryId: agentId,
      status: "PAID",
      createdAt: { gt: cutoff },
    },
    _sum: { amount: true },
  });
  return round2(agg._sum.amount || 0);
}

/**
 * Builds the affiliate dashboard overview for an agent.
 */
export async function getAgentAffiliateOverview(agentId: string) {
  const affiliateCode = await ensureUserAffiliateCode(agentId);

  const user = await prisma.user.findUnique({
    where: { id: agentId },
    select: {
      id: true,
      balance: true,
      affiliateBalance: true,
      storefrontWallet: { select: { balance: true } },
    },
  });
  if (!user) throw new Error("User not found");

  const storefrontBalanceGHS = round2((user.storefrontWallet?.balance ?? 0) / 100);
  const heldAffiliateBalance = await getAgentHeldAffiliateBalance(agentId);
  const effectiveAffiliateBal = Math.min(user.affiliateBalance || 0, storefrontBalanceGHS);
  const availableAffiliateBalance = Math.max(
    0,
    round2(effectiveAffiliateBal - heldAffiliateBalance)
  );

  // Direct sub-agents (Tier 1) + multi-tier downline (up to MAX_AFFILIATE_TIERS)
  const downline: Array<{
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    joinedAt: string;
    orderCount: number;
    tierLevel: number;
    affiliateProfileId: string | null;
    affiliateProfileName: string | null;
  }> = [];

  let frontierIds = [agentId];
  const seen = new Set<string>([agentId]);
  let directSubAgentsCount = 0;

  for (let tier = 1; tier <= MAX_AFFILIATE_TIERS && frontierIds.length > 0; tier++) {
    const children = await prisma.user.findMany({
      where: { referredById: { in: frontierIds } },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        createdAt: true,
        affiliateProfileId: true,
        affiliateProfile: { select: { name: true } },
        _count: { select: { orders: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    const nextFrontier: string[] = [];
    for (const c of children) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      nextFrontier.push(c.id);
      if (tier === 1) directSubAgentsCount++;
      downline.push({
        id: c.id,
        name: c.name,
        email: c.email,
        phone: c.phone,
        joinedAt: c.createdAt.toISOString(),
        orderCount: c._count.orders,
        tierLevel: tier,
        affiliateProfileId: tier === 1 ? c.affiliateProfileId : null,
        affiliateProfileName: tier === 1 ? c.affiliateProfile?.name ?? null : null,
      });
    }
    frontierIds = nextFrontier;
  }

  const [commAgg, recentCommissionsRaw, withdrawalsRaw, pendingWithdrawalsAgg, approvedWithdrawnAgg] =
    await prisma.$transaction([
      prisma.affiliateCommission.aggregate({
        where: { beneficiaryId: agentId, status: "PAID" },
        _sum: { amount: true },
        _count: true,
      }),
      prisma.affiliateCommission.findMany({
        where: { beneficiaryId: agentId },
        orderBy: { createdAt: "desc" },
        take: 40,
        include: {
          sourceUser: { select: { name: true, email: true } },
          originOrder: { select: { network: true, gbAmount: true } },
        },
      }),
      prisma.affiliateWithdrawal.findMany({
        where: { userId: agentId },
        orderBy: { createdAt: "desc" },
        take: 25,
      }),
      prisma.affiliateWithdrawal.aggregate({
        where: { userId: agentId, status: "PENDING" },
        _sum: { amount: true },
      }),
      prisma.affiliateWithdrawal.aggregate({
        where: { userId: agentId, status: "APPROVED" },
        _sum: { amount: true },
      }),
    ]);

  const pendingWithdrawalAmount = round2(pendingWithdrawalsAgg._sum.amount || 0);

  const { getAffiliateWhiteLabelSettings } = await import("@/lib/whitelabel");
  const wl = await getAffiliateWhiteLabelSettings();
  const affiliatePortalOrigin = wl.portalDomain ? `https://${wl.portalDomain}` : null;

  return {
    affiliateCode,
    affiliatePortalOrigin,
    affiliateBalance: round2(user.affiliateBalance || 0),
    storefrontBalance: storefrontBalanceGHS,
    heldAffiliateBalance,
    availableAffiliateBalance,
    mainBalance: round2(user.balance || 0),
    directSubAgentsCount,
    totalCommissionsEarned: round2(commAgg._sum.amount || 0),
    totalCommissionsCount: commAgg._count || 0,
    totalWithdrawn: round2(approvedWithdrawnAgg._sum.amount || 0),
    hasPendingWithdrawal: pendingWithdrawalAmount > 0,
    pendingWithdrawalAmount,
    downlineCount: downline.length,
    downline,
    recentCommissions: recentCommissionsRaw.map((c) => ({
      id: c.id,
      amount: round2(c.amount),
      subAgentCost: round2(c.subAgentCost),
      agentCost: round2(c.agentCost),
      tierLevel: c.tierLevel,
      status: c.status,
      createdAt: c.createdAt.toISOString(),
      sourceUserName: c.sourceUser?.name || c.sourceUser?.email || "Sub-agent",
      orderId: c.originOrderId,
      network: c.originOrder?.network,
      gbAmount: c.originOrder?.gbAmount,
    })),
    withdrawals: withdrawalsRaw.map((w) => ({
      id: w.id,
      amount: round2(w.amount),
      fee: round2(w.fee),
      netAmount: round2(w.netAmount),
      payoutMethod: w.payoutMethod as "MOMO" | "MAIN_WALLET",
      network: w.network,
      momoNumber: w.momoNumber,
      accountName: w.accountName,
      status: w.status,
      reference: w.reference,
      note: w.note,
      adminNote: w.adminNote,
      createdAt: w.createdAt.toISOString(),
    })),
  };
}

/**
 * Ensures the agent has a default AffiliatePricingProfile and attaches any
 * legacy profileId: null AffiliatePackagePrice rows to it.
 */
export async function ensureDefaultAffiliateProfile(agentId: string) {
  let defaultProfile = await prisma.affiliatePricingProfile.findFirst({
    where: { agentId, isDefault: true },
  });

  if (!defaultProfile) {
    const first = await prisma.affiliatePricingProfile.findFirst({
      where: { agentId },
      orderBy: { createdAt: "asc" },
    });
    if (first) {
      defaultProfile = await prisma.affiliatePricingProfile.update({
        where: { id: first.id },
        data: { isDefault: true },
      });
    } else {
      try {
        defaultProfile = await prisma.affiliatePricingProfile.create({
          data: {
            agentId,
            name: "Default Pricing",
            isDefault: true,
          },
        });
      } catch (e: any) {
        if (e?.code === "P2002") {
          defaultProfile = await prisma.affiliatePricingProfile.findFirst({
            where: { agentId },
            orderBy: { createdAt: "asc" },
          });
        } else {
          throw e;
        }
      }
    }
  }

  if (defaultProfile) {
    await prisma.affiliatePackagePrice.updateMany({
      where: { agentId, profileId: null },
      data: { profileId: defaultProfile.id },
    });
  }

  return defaultProfile!;
}

/**
 * Lists all pricing profiles created by an agent, with assigned sub-agent counts.
 */
export async function getAgentAffiliateProfiles(agentId: string) {
  await ensureDefaultAffiliateProfile(agentId);
  const profiles = await prisma.affiliatePricingProfile.findMany({
    where: { agentId },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    include: {
      _count: {
        select: {
          prices: true,
          assignedUsers: true,
        },
      },
    },
  });

  return profiles.map((p) => ({
    id: p.id,
    name: p.name,
    isDefault: p.isDefault,
    priceCount: p._count.prices,
    assignedCount: p._count.assignedUsers,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  }));
}

/**
 * Creates a new affiliate pricing profile for an agent, optionally cloning prices from an existing profile.
 */
export async function createAgentAffiliateProfile(
  agentId: string,
  input: { name: string; cloneFromProfileId?: string | null }
) {
  await ensureDefaultAffiliateProfile(agentId);
  const name = input.name.trim();
  if (name.length < 2 || name.length > 50) {
    throw new Error("Profile name must be between 2 and 50 characters.");
  }

  const existing = await prisma.affiliatePricingProfile.findFirst({
    where: { agentId, name: { equals: name, mode: "insensitive" } },
    select: { id: true },
  });
  if (existing) {
    throw new Error(`You already have a pricing profile named "${name}".`);
  }

  let sourcePrices: Array<{ packageId: string; priceGHS: number }> = [];
  if (input.cloneFromProfileId) {
    const src = await prisma.affiliatePricingProfile.findFirst({
      where: { id: input.cloneFromProfileId, agentId },
      select: { id: true },
    });
    if (src) {
      sourcePrices = await prisma.affiliatePackagePrice.findMany({
        where: { profileId: src.id },
        select: { packageId: true, priceGHS: true },
      });
    }
  }

  const created = await prisma.$transaction(async (tx) => {
    const profile = await tx.affiliatePricingProfile.create({
      data: {
        agentId,
        name,
        isDefault: false,
      },
    });

    if (sourcePrices.length > 0) {
      await tx.affiliatePackagePrice.createMany({
        data: sourcePrices.map((sp) => ({
          agentId,
          profileId: profile.id,
          packageId: sp.packageId,
          priceGHS: sp.priceGHS,
        })),
        skipDuplicates: true,
      });
    }

    return profile;
  });

  return created;
}

/**
 * Updates an affiliate pricing profile's name or sets it as the agent's default profile.
 */
export async function updateAgentAffiliateProfile(
  agentId: string,
  profileId: string,
  input: { name?: string; isDefault?: boolean }
) {
  const profile = await prisma.affiliatePricingProfile.findFirst({
    where: { id: profileId, agentId },
  });
  if (!profile) {
    throw new Error("Pricing profile not found.");
  }

  const data: { name?: string; isDefault?: boolean } = {};
  if (input.name !== undefined) {
    const trimmed = input.name.trim();
    if (trimmed.length < 2 || trimmed.length > 50) {
      throw new Error("Profile name must be between 2 and 50 characters.");
    }
    const conflict = await prisma.affiliatePricingProfile.findFirst({
      where: {
        agentId,
        name: { equals: trimmed, mode: "insensitive" },
        NOT: { id: profileId },
      },
      select: { id: true },
    });
    if (conflict) {
      throw new Error(`You already have a pricing profile named "${trimmed}".`);
    }
    data.name = trimmed;
  }

  if (input.isDefault === true) {
    return prisma.$transaction(async (tx) => {
      await tx.affiliatePricingProfile.updateMany({
        where: { agentId, isDefault: true },
        data: { isDefault: false },
      });
      return tx.affiliatePricingProfile.update({
        where: { id: profileId },
        data: { ...data, isDefault: true },
      });
    });
  }

  return prisma.affiliatePricingProfile.update({
    where: { id: profileId },
    data,
  });
}

/**
 * Deletes a non-default pricing profile. Any assigned sub-agents revert to the default profile.
 */
export async function deleteAgentAffiliateProfile(agentId: string, profileId: string) {
  const profile = await prisma.affiliatePricingProfile.findFirst({
    where: { id: profileId, agentId },
  });
  if (!profile) {
    throw new Error("Pricing profile not found.");
  }
  if (profile.isDefault) {
    throw new Error("Cannot delete your default pricing profile. Set another profile as default first.");
  }

  await prisma.affiliatePricingProfile.delete({
    where: { id: profileId },
  });

  return { deleted: true };
}

/**
 * Assigns (or clears to default when profileId is null) a pricing profile for a direct sub-agent.
 */
export async function assignAffiliateProfileToSubAgent(
  agentId: string,
  subAgentId: string,
  profileId: string | null
) {
  const subAgent = await prisma.user.findFirst({
    where: { id: subAgentId, referredById: agentId },
    select: { id: true, name: true },
  });
  if (!subAgent) {
    throw new Error("Sub-agent not found in your direct downline.");
  }

  let resolvedProfileId: string | null = null;
  let resolvedProfileName: string | null = null;
  if (profileId) {
    const profile = await prisma.affiliatePricingProfile.findFirst({
      where: { id: profileId, agentId },
      select: { id: true, name: true },
    });
    if (!profile) {
      throw new Error("Selected pricing profile not found.");
    }
    resolvedProfileId = profile.id;
    resolvedProfileName = profile.name;
  }

  await prisma.user.update({
    where: { id: subAgentId },
    data: { affiliateProfileId: resolvedProfileId },
  });

  return {
    subAgentId,
    affiliateProfileId: resolvedProfileId,
    affiliateProfileName: resolvedProfileName,
  };
}

/**
 * Returns all active packages with the agent's own wholesale cost and any custom sub-agent price
 * for the specified pricing profile (or the agent's default profile if omitted).
 */
export async function getAgentAffiliatePricingSheet(agentId: string, profileId?: string | null) {
  const defaultProfile = await ensureDefaultAffiliateProfile(agentId);
  let targetProfile = defaultProfile;
  if (profileId) {
    const found = await prisma.affiliatePricingProfile.findFirst({
      where: { id: profileId, agentId },
    });
    if (!found) {
      throw new Error("Pricing profile not found.");
    }
    targetProfile = found;
  }

  const [packages, customPrices] = await Promise.all([
    prisma.dataPackage.findMany({
      where: { active: true },
      orderBy: [{ network: "asc" }, { gbAmount: "asc" }, { sortOrder: "asc" }],
    }),
    prisma.affiliatePackagePrice.findMany({
      where: { profileId: targetProfile.id },
    }),
  ]);

  const customMap = new Map(customPrices.map((p) => [p.packageId, p.priceGHS]));

  const rows = await Promise.all(
    packages.map(async (pkg) => {
      const agentCost = await resolveUserWholesalePrice(agentId, {
        id: pkg.id,
        network: pkg.network,
        gbAmount: pkg.gbAmount,
        retailPriceGHS: pkg.retailPriceGHS,
      });
      const customPrice = customMap.get(pkg.id) ?? null;
      const roundedCost = round2(agentCost);
      const subAgentWholesalePrice =
        customPrice != null ? round2(Math.max(roundedCost, customPrice)) : roundedCost;
      const profitMargin = round2(Math.max(0, subAgentWholesalePrice - roundedCost));
      return {
        packageId: pkg.id,
        network: pkg.network,
        name: pkg.name,
        gbAmount: pkg.gbAmount,
        retailPriceGHS: pkg.retailPriceGHS,
        agentCost: roundedCost,
        customPrice: customPrice != null ? round2(customPrice) : null,
        subAgentWholesalePrice,
        profitPerSale: profitMargin,
        profitMargin,
        isCustomized: customPrice != null,
      };
    })
  );

  return rows;
}

/**
 * Saves custom sub-agent pricing overrides for an agent's pricing profile.
 * Enforces priceGHS >= agentCost.
 */
export async function saveAgentAffiliatePricingSheet(
  agentId: string,
  items: Array<{ packageId: string; priceGHS: number | null }>,
  profileId?: string | null
) {
  const defaultProfile = await ensureDefaultAffiliateProfile(agentId);
  let targetProfile = defaultProfile;
  if (profileId) {
    const found = await prisma.affiliatePricingProfile.findFirst({
      where: { id: profileId, agentId },
    });
    if (!found) {
      throw new Error("Pricing profile not found.");
    }
    targetProfile = found;
  }

  const packages = await prisma.dataPackage.findMany({
    where: { id: { in: items.map((i) => i.packageId) } },
  });
  const pkgMap = new Map(packages.map((p) => [p.id, p]));

  let updated = 0;
  let cleared = 0;

  for (const item of items) {
    const pkg = pkgMap.get(item.packageId);
    if (!pkg) continue;

    if (item.priceGHS == null || Number.isNaN(Number(item.priceGHS)) || Number(item.priceGHS) <= 0) {
      await prisma.affiliatePackagePrice.deleteMany({
        where: { profileId: targetProfile.id, packageId: pkg.id },
      });
      cleared++;
      continue;
    }

    const agentCost = await resolveUserWholesalePrice(agentId, {
      id: pkg.id,
      network: pkg.network,
      gbAmount: pkg.gbAmount,
      retailPriceGHS: pkg.retailPriceGHS,
    });

    const requested = round2(Number(item.priceGHS));
    const roundedCost = round2(agentCost);
    if (requested < roundedCost) {
      throw new Error(
        `Sub-agent price for ${pkg.network} ${pkg.gbAmount}GB (GHS ${requested.toFixed(2)}) cannot be below your own cost (GHS ${roundedCost.toFixed(2)})`
      );
    }

    // If left at agentCost (no markup), clear any override so downlines receive default pricing
    if (requested === roundedCost) {
      await prisma.affiliatePackagePrice.deleteMany({
        where: { profileId: targetProfile.id, packageId: pkg.id },
      });
      cleared++;
      continue;
    }

    await prisma.affiliatePackagePrice.upsert({
      where: {
        profileId_packageId: { profileId: targetProfile.id, packageId: pkg.id },
      },
      create: {
        agentId,
        profileId: targetProfile.id,
        packageId: pkg.id,
        priceGHS: requested,
      },
      update: {
        priceGHS: requested,
      },
    });
    updated++;
  }

  return { updated, cleared, profileId: targetProfile.id };
}

/**
 * Requests an affiliate balance withdrawal (either instant transfer to MAIN_WALLET or MOMO payout).
 * Enforces the 24-hour dispute hold window on recent commissions.
 */
export async function requestAffiliateWithdrawal(
  agentId: string,
  input: {
    amount: number;
    payoutMethod: "MOMO" | "MAIN_WALLET";
    network?: string | null;
    momoNumber?: string | null;
    accountName?: string | null;
  }
) {
  const amount = round2(Number(input.amount));
  if (!Number.isFinite(amount) || amount < MIN_AFFILIATE_WITHDRAWAL_GHS) {
    throw new Error(`Minimum withdrawal amount is GHS ${MIN_AFFILIATE_WITHDRAWAL_GHS.toFixed(2)}`);
  }

  if (input.payoutMethod !== "MOMO" && input.payoutMethod !== "MAIN_WALLET") {
    throw new Error("Invalid payout method");
  }

  if (input.payoutMethod === "MOMO") {
    if (!input.network || !input.momoNumber || !input.accountName) {
      throw new Error("Network, MoMo number, and account name are required for MoMo payouts");
    }
  }

  const user = await prisma.user.findUnique({
    where: { id: agentId },
    select: {
      id: true,
      name: true,
      affiliateBalance: true,
      storefrontWallet: { select: { id: true, balance: true } },
    },
  });
  if (!user) throw new Error("User not found");

  const storefrontBalanceGHS = round2((user.storefrontWallet?.balance ?? 0) / 100);
  const heldBalance = await getAgentHeldAffiliateBalance(agentId);
  const effectiveAffiliateBal = Math.min(user.affiliateBalance || 0, storefrontBalanceGHS);
  const available = Math.max(0, round2(effectiveAffiliateBal - heldBalance));

  if (amount > available) {
    if (amount <= effectiveAffiliateBal) {
      throw new Error(
        `GHS ${heldBalance.toFixed(2)} of your affiliate balance is within the 24-hour dispute hold window. Available to withdraw: GHS ${available.toFixed(2)}.`
      );
    }
    throw new Error(
      `Insufficient available affiliate balance (Available: GHS ${available.toFixed(2)})`
    );
  }

  const ref = `AFF-WD-${Date.now().toString(36).toUpperCase()}-${Math.random()
    .toString(36)
    .substring(2, 6)
    .toUpperCase()}`;
  const amountPesewas = Math.round(amount * 100);

  if (input.payoutMethod === "MAIN_WALLET") {
    return prisma.$transaction(async (tx) => {
      const withdrawal = await tx.affiliateWithdrawal.create({
        data: {
          userId: agentId,
          amount,
          fee: 0,
          netAmount: amount,
          payoutMethod: "MAIN_WALLET",
          status: "APPROVED",
          reference: ref,
          note: "Instant transfer from Affiliate/Storefront Wallet to Main Wallet",
          processedAt: new Date(),
        },
      });
      await tx.user.update({
        where: { id: agentId },
        data: {
          affiliateBalance: { decrement: amount },
          balance: { increment: amount },
        },
      });
      if (user.storefrontWallet && amountPesewas > 0) {
        const before = user.storefrontWallet.balance;
        const after = Math.max(0, before - amountPesewas);
        await tx.storefrontWallet.update({
          where: { id: user.storefrontWallet.id },
          data: { balance: after },
        });
        await tx.storefrontWalletTransaction.create({
          data: {
            walletId: user.storefrontWallet.id,
            type: "WITHDRAWAL",
            amount: -amountPesewas,
            balanceBefore: before,
            balanceAfter: after,
            reference: ref,
            description: `Transferred GHS ${amount.toFixed(2)} to Main Wallet`,
          },
        });
      }
      await tx.walletTransaction.create({
        data: {
          userId: agentId,
          type: "AFFILIATE_TRANSFER",
          amount,
          status: "APPROVED",
          reference: ref,
          note: `Transferred GHS ${amount.toFixed(2)} from Affiliate/Storefront Wallet to Main Wallet`,
        },
      });
      return withdrawal;
    });
  }

  // MOMO payout: check no other pending MoMo withdrawal
  const pendingExisting = await prisma.affiliateWithdrawal.findFirst({
    where: { userId: agentId, status: "PENDING" },
    select: { id: true },
  });
  if (pendingExisting) {
    throw new Error("You already have a pending affiliate MoMo withdrawal awaiting approval");
  }

  const momoFee = calculateMoMoWithdrawalFeeGHS(amount);
  const netMomoAmount = round2(amount - momoFee);
  if (netMomoAmount <= 0) {
    throw new Error(`Withdrawal amount must exceed the GHS ${momoFee.toFixed(2)} MoMo fee`);
  }

  return prisma.$transaction(async (tx) => {
    const withdrawal = await tx.affiliateWithdrawal.create({
      data: {
        userId: agentId,
        amount,
        fee: momoFee,
        netAmount: netMomoAmount,
        payoutMethod: "MOMO",
        network: input.network || null,
        momoNumber: input.momoNumber || null,
        accountName: input.accountName || null,
        status: "PENDING",
        reference: ref,
        note: `Affiliate MoMo payout request (${input.network} ${input.momoNumber})`,
      },
    });
    await tx.user.update({
      where: { id: agentId },
      data: { affiliateBalance: { decrement: amount } },
    });
    if (user.storefrontWallet && amountPesewas > 0) {
      const before = user.storefrontWallet.balance;
      const after = Math.max(0, before - amountPesewas);
      await tx.storefrontWallet.update({
        where: { id: user.storefrontWallet.id },
        data: { balance: after },
      });
      await tx.storefrontWalletTransaction.create({
        data: {
          walletId: user.storefrontWallet.id,
          type: "WITHDRAWAL",
          amount: -amountPesewas,
          balanceBefore: before,
          balanceAfter: after,
          reference: ref,
          description: `Affiliate MoMo payout request (${input.network} ${input.momoNumber})`,
        },
      });
    }
    return withdrawal;
  });
}

/**
 * Admin: returns summary of all affiliate agents (users with sub-agents, commissions, or affiliateBalance).
 */
export async function getAdminAffiliatesSummary(opts?: { search?: string }) {
  const search = (opts?.search || "").trim();

  const where: any = {
    OR: [
      { subAgents: { some: {} } },
      { affiliateCommissions: { some: {} } },
      { affiliateBalance: { gt: 0 } },
    ],
  };

  if (search) {
    where.AND = [
      {
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { email: { contains: search, mode: "insensitive" } },
          { affiliateCode: { contains: search, mode: "insensitive" } },
        ],
      },
    ];
  }

  const agents = await prisma.user.findMany({
    where,
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      affiliateCode: true,
      affiliateBalance: true,
      createdAt: true,
      _count: {
        select: {
          subAgents: true,
          affiliateCommissions: true,
        },
      },
    },
    orderBy: { affiliateBalance: "desc" },
    take: 100,
  });

  const agentIds = agents.map((a) => a.id);
  const earnedByAgent = await prisma.affiliateCommission.groupBy({
    by: ["beneficiaryId"],
    where: { beneficiaryId: { in: agentIds }, status: "PAID" },
    _sum: { amount: true },
  });
  const earnedMap = new Map(
    earnedByAgent.map((e) => [e.beneficiaryId, round2(e._sum?.amount || 0)])
  );

  return agents.map((a) => ({
    id: a.id,
    name: a.name,
    email: a.email,
    phone: a.phone,
    affiliateCode: a.affiliateCode,
    affiliateBalance: round2(a.affiliateBalance || 0),
    directSubAgentsCount: a._count.subAgents,
    commissionsCount: a._count.affiliateCommissions,
    totalEarned: earnedMap.get(a.id) || 0,
    createdAt: a.createdAt.toISOString(),
  }));
}

/**
 * Admin: returns full affiliate detail for a single agent.
 */
export async function getAdminAffiliateDetail(agentId: string) {
  const agent = await prisma.user.findUnique({
    where: { id: agentId },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      affiliateCode: true,
      affiliateBalance: true,
      parentAgent: { select: { id: true, name: true, email: true, affiliateCode: true } },
    },
  });
  if (!agent) throw new Error("Agent not found");

  const overview = await getAgentAffiliateOverview(agentId);
  return {
    agent,
    overview,
  };
}

/**
 * Admin: lists affiliate MoMo/wallet withdrawal requests.
 */
export async function getAdminAffiliateWithdrawals(opts?: { status?: string }) {
  const where: any = {};
  if (opts?.status && opts.status !== "ALL") {
    where.status = opts.status;
  }

  const rows = await prisma.affiliateWithdrawal.findMany({
    where,
    include: {
      user: { select: { id: true, name: true, email: true, phone: true, affiliateCode: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return rows.map((w) => ({
    id: w.id,
    agentId: w.userId,
    agentName: w.user.name,
    agentEmail: w.user.email,
    agentPhone: w.user.phone,
    affiliateCode: w.user.affiliateCode,
    amount: round2(w.amount),
    fee: round2(w.fee),
    netAmount: round2(w.netAmount),
    payoutMethod: w.payoutMethod,
    network: w.network,
    momoNumber: w.momoNumber,
    accountName: w.accountName,
    status: w.status,
    reference: w.reference,
    note: w.note,
    adminNote: w.adminNote,
    createdAt: w.createdAt.toISOString(),
    processedAt: w.processedAt ? w.processedAt.toISOString() : null,
  }));
}

/**
 * Admin: approves or rejects a PENDING affiliate withdrawal.
 */
export async function processAdminAffiliateWithdrawal(
  withdrawalId: string,
  action: "APPROVE" | "REJECT",
  opts: { adminId: string; adminNote?: string | null; reference?: string | null }
) {
  const wd = await prisma.affiliateWithdrawal.findUnique({
    where: { id: withdrawalId },
  });
  if (!wd) throw new Error("Withdrawal not found");
  if (wd.status !== "PENDING") {
    throw new Error(`Withdrawal is already ${wd.status}`);
  }

  if (action === "APPROVE") {
    return prisma.affiliateWithdrawal.update({
      where: { id: withdrawalId },
      data: {
        status: "APPROVED",
        processedBy: opts.adminId,
        processedAt: new Date(),
        adminNote: opts.adminNote || undefined,
        reference: opts.reference || wd.reference,
      },
    });
  }

  // REJECT: refund affiliateBalance & StorefrontWallet
  const refundPesewas = Math.round(wd.amount * 100);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.affiliateWithdrawal.update({
      where: { id: withdrawalId },
      data: {
        status: "REJECTED",
        processedBy: opts.adminId,
        processedAt: new Date(),
        adminNote: opts.adminNote || "Rejected by admin",
      },
    });
    await tx.user.update({
      where: { id: wd.userId },
      data: { affiliateBalance: { increment: wd.amount } },
    });
    const wallet = await tx.storefrontWallet.findUnique({
      where: { userId: wd.userId },
    });
    if (wallet && refundPesewas > 0) {
      const before = wallet.balance;
      const after = before + refundPesewas;
      await tx.storefrontWallet.update({
        where: { id: wallet.id },
        data: { balance: after },
      });
      await tx.storefrontWalletTransaction.create({
        data: {
          walletId: wallet.id,
          type: "WITHDRAWAL_REVERSAL",
          amount: refundPesewas,
          balanceBefore: before,
          balanceAfter: after,
          reference: wd.reference,
          description: `Refund for rejected affiliate withdrawal (${wd.reference || wd.id})`,
        },
      });
    }
    return updated;
  });
}

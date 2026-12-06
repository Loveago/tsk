import { prisma } from "./prisma";
import { AuthError } from "./auth";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { validateMtnOrderRecipient } from "./mtn-verification";
import {
  verifyTransaction,
  listRecentSuccessfulTransactions,
  PAYSTACK_CURRENCY,
  PAYSTACK_FEE_PERCENT,
  createPaystackRefund,
  isPaystackAutoRefundEnabled,
  isPaystackConfigured,
} from "./paystack";
import { recordAudit } from "./audit";

// ---------------------------------------------------------------------------
// Money — all storefront money is stored as integer pesewas (GHS x 100) so
// that every calculation is exact (§46). Convert at the API/UI boundary.
// ---------------------------------------------------------------------------

export function toPesewas(ghs: number): number {
  return Math.round(ghs * 100);
}

export function fromPesewas(pesewas: number): number {
  return Math.round(pesewas) / 100;
}

export function formatGhs(pesewas: number): string {
  return `GHS ${fromPesewas(pesewas).toFixed(2)}`;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const STOREFRONT_STATUSES = [
  "NOT_ENABLED",
  "PENDING",
  "ENABLED",
  "SUSPENDED",
  "REJECTED",
] as const;
export type StorefrontStatus = (typeof STOREFRONT_STATUSES)[number];

/** Statuses that grant access to the storefront owner area. */
export function isOwnedStorefrontStatus(status: string): boolean {
  return status === "ENABLED" || status === "SUSPENDED";
}

export const COMMISSION_STATES = ["PENDING", "AVAILABLE", "WITHDRAWN", "REVERSED"] as const;
export type CommissionState = (typeof COMMISSION_STATES)[number];

export const MIN_WITHDRAWAL_P = 50 * 100; // GHS 50.00 (§26)

export type PrismaTransactionClient = Prisma.TransactionClient;

/** Slugs: lowercase letters, numbers and dashes, 3-32 chars (§5). */
export function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}

export function isValidSlug(slug: string): boolean {
  return /^[a-z0-9][a-z0-9-]{2,31}$/.test(slug) && !slug.includes("--");
}

export function generateStorefrontOrderCode(): string {
  const now = new Date();
  const day = String(now.getDate()).padStart(2, "0");
  const year = String(now.getFullYear());
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let random6 = "";
  for (let i = 0; i < 6; i++) {
    random6 += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `GH-${day}-${year}-${random6}`;
}

export function storefrontOrderCode(seq: number, reference?: string | null): string {
  if (reference && (reference.startsWith("GH-") || reference.startsWith("STF-") || reference.startsWith("TSK-") || reference.startsWith("CF-"))) {
    return reference;
  }
  return `TSK-ST-${String(seq).padStart(5, "0")}`;
}

export function withdrawalCode(seq: number): string {
  return `TSK-WD-${String(seq).padStart(5, "0")}`;
}

/**
 * Generates a clean guest buyer email for Paystack transactions, e.g.:
 * guest1234@tskdatastore.com
 * Prevents exposing store owner or admin personal email on public checkouts.
 */
export function generateGuestEmail(domain: string): string {
  const randomNum = Math.floor(1000 + Math.random() * 9000);
  return `guest${randomNum}@${domain}`;
}

/**
 * Resolves the storefront domain from incoming request headers or configured environment,
 * stripping port and 'www.' prefixes, with fallback to STOREFRONT_DOMAIN.
 */
export function resolveStorefrontDomain(
  requestHeaders?: Headers | { get(name: string): string | null }
): string {
  const configuredDomain = (
    process.env.STOREFRONT_DOMAIN ||
    process.env.NEXT_PUBLIC_STOREFRONT_DOMAIN ||
    "tskdatastore.com"
  )
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");

  const mainDomain = (
    process.env.MAIN_DOMAIN ||
    process.env.NEXT_PUBLIC_MAIN_DOMAIN ||
    "tsk05.net"
  )
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");

  if (!requestHeaders) return configuredDomain;

  const forwardedHost = requestHeaders.get("x-forwarded-host");
  const hostHeader = forwardedHost
    ? forwardedHost.split(",")[0].trim()
    : requestHeaders.get("host")?.split(",")[0].trim();

  let requestHost = hostHeader ? hostHeader.split(":")[0].trim().toLowerCase() : "";
  requestHost = requestHost.replace(/^www\./, "");

  if (
    !requestHost ||
    requestHost === "localhost" ||
    requestHost === "127.0.0.1" ||
    requestHost.endsWith(".local") ||
    requestHost === mainDomain
  ) {
    return configuredDomain;
  }

  return requestHost;
}

/** Reserved slugs that would collide with real routes (§5). */
export const RESERVED_SLUGS = new Set([
  "api", "admin", "dashboard", "storefront", "store", "login", "register",
  "forgot-password", "reset-password", "public", "_next", "settings",
]);

// ---------------------------------------------------------------------------
// Custom Domain Normalization, Validation & URL Helpers
// ---------------------------------------------------------------------------

/**
 * Strips protocol, www., port, query string, and path from a raw domain input.
 * Example: "https://www.KofiData.com/shop?ref=1" -> "kofidata.com"
 */
export function normalizeCustomDomain(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .split("/")[0]
    .split("?")[0]
    .split("#")[0]
    .split(":")[0]
    .replace(/^www\./, "")
    .replace(/\.+$/, "");
}

/**
 * Validates that a normalized domain is syntactically valid and not one of the
 * platform's reserved domains.
 */
export function validateCustomDomain(raw: string): {
  valid: boolean;
  domain: string;
  error?: string;
} {
  const domain = normalizeCustomDomain(raw);
  if (!domain) {
    return { valid: false, domain: "", error: "Please enter a valid domain name (e.g. mybranddata.com)." };
  }
  if (domain.length < 4 || domain.length > 253) {
    return { valid: false, domain, error: "Domain name must be between 4 and 253 characters." };
  }

  // Must match standard domain format: labels separated by dots, valid TLD of at least 2 letters
  const domainRegex = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;
  if (!domainRegex.test(domain) || domain.includes("..")) {
    return {
      valid: false,
      domain,
      error: "Invalid domain format. Enter a clean domain like 'kofidata.com' or 'shop.kofidata.com' without http:// or slashes.",
    };
  }

  const mainDomain = (process.env.MAIN_DOMAIN || process.env.NEXT_PUBLIC_MAIN_DOMAIN || "tsk05.net")
    .toLowerCase()
    .replace(/^www\./, "");
  const storefrontDomain = getCurrentStorefrontDomain();
  const adminCustomDomain = (process.env.ADMIN_CUSTOM_DOMAIN || "data-deals.com")
    .toLowerCase()
    .replace(/^www\./, "");

  const reservedDomains = [
    mainDomain,
    storefrontDomain,
    adminCustomDomain,
    "localhost",
    "127.0.0.1",
    "tsk05.net",
    "tskdatastore.com",
    "tskstore.net",
    "datadgh.com",
    "data-deals.com",
    "paystack.com",
    "cloudflare.com",
  ];

  for (const reserved of reservedDomains) {
    if (domain === reserved || domain.endsWith(`.${reserved}`)) {
      return {
        valid: false,
        domain,
        error: `"${domain}" is a reserved platform domain and cannot be connected as a custom storefront domain.`,
      };
    }
  }

  if (domain.endsWith(".vercel.app") || domain.endsWith(".local") || domain.endsWith(".internal")) {
    return {
      valid: false,
      domain,
      error: "Please connect a registered custom domain (e.g. .com, .store, .shop, .net, .org, .africa).",
    };
  }

  return { valid: true, domain };
}

/**
 * Returns the platform DNS targets that storefront owners should point their custom domain to.
 */
export function getCurrentStorefrontDomain(): string {
  return (
    process.env.STOREFRONT_DOMAIN ||
    process.env.NEXT_PUBLIC_STOREFRONT_DOMAIN ||
    "datadgh.com"
  )
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
}

export function getLegacyStorefrontDomains(): string[] {
  return (process.env.LEGACY_STOREFRONT_DOMAINS || "tskdatastore.com,tskstore.net")
    .split(",")
    .map((d) => d.trim().toLowerCase().replace(/^www\./, ""))
    .filter(Boolean);
}

export function getStorefrontDnsConfig() {
  const storefrontDomain = getCurrentStorefrontDomain();

  const mainDomain = (
    process.env.MAIN_DOMAIN ||
    process.env.NEXT_PUBLIC_MAIN_DOMAIN ||
    "tsk05.net"
  )
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");

  const cnameTarget = (
    process.env.STOREFRONT_CNAME_TARGET ||
    process.env.NEXT_PUBLIC_STOREFRONT_CNAME_TARGET ||
    storefrontDomain
  )
    .trim()
    .toLowerCase();

  const vpsIp = (
    process.env.VPS_IP ||
    process.env.NEXT_PUBLIC_VPS_IP ||
    "2.28.97.253"
  ).trim();

  return {
    storefrontDomain,
    mainDomain,
    cnameTarget,
    vpsIp,
  };
}

let cachedResolvedIp: { ip: string; expiresAt: number } | null = null;

/**
 * Resolves the platform DNS configuration including automatic lookup of the server's
 * IPv4 address (A record) from VPS_IP env var or live DNS of MAIN_DOMAIN / STOREFRONT_DOMAIN.
 */
export async function resolveStorefrontDnsConfig() {
  const base = getStorefrontDnsConfig();
  if (base.vpsIp) {
    return { ...base, vpsIp: base.vpsIp };
  }

  const now = Date.now();
  if (cachedResolvedIp && cachedResolvedIp.expiresAt > now) {
    return { ...base, vpsIp: cachedResolvedIp.ip };
  }

  try {
    const dns = await import("dns/promises");
    for (const host of [base.mainDomain, base.storefrontDomain]) {
      try {
        const ips = await dns.resolve4(host);
        if (ips && ips.length > 0) {
          cachedResolvedIp = { ip: ips[0], expiresAt: now + 10 * 60_000 };
          return { ...base, vpsIp: ips[0] };
        }
      } catch {
        // continue
      }
    }
  } catch {
    // ignore
  }

  return base;
}

/**
 * Resolves the primary and fallback public URLs for a storefront based on its
 * `customDomain`, `customDomainStatus`, and `preferredDomainMode`.
 */
export function getStorefrontUrls(storefront: {
  slug: string;
  baseDomain?: string | null;
  customDomain?: string | null;
  customDomainStatus?: string | null;
  preferredDomainMode?: string | null;
  isCustomDomain?: boolean;
}) {
  const storefrontDomain = (storefront.baseDomain || getCurrentStorefrontDomain())
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");

  const defaultUrl = `https://${storefrontDomain}/${storefront.slug}`;
  const defaultDisplay = `${storefrontDomain}/${storefront.slug}`;

  const hasActiveCustomDomain = Boolean(
    storefront.customDomain &&
      (storefront.customDomainStatus === "ACTIVE" || storefront.isCustomDomain)
  );
  const customUrl = storefront.customDomain ? `https://${storefront.customDomain}` : null;
  const useCustomAsPrimary =
    hasActiveCustomDomain &&
    (storefront.preferredDomainMode === "CUSTOM" || storefront.isCustomDomain);

  return {
    primaryUrl: useCustomAsPrimary && customUrl ? customUrl : defaultUrl,
    primaryDisplay:
      useCustomAsPrimary && storefront.customDomain
        ? storefront.customDomain
        : defaultDisplay,
    defaultUrl,
    defaultDisplay,
    customUrl,
    customDisplay: storefront.customDomain || null,
    hasActiveCustomDomain,
    useCustomAsPrimary,
  };
}

// ---------------------------------------------------------------------------
// Access gating (§1/§2) — enforced server-side, never just a hidden nav item
// ---------------------------------------------------------------------------

export async function getStorefrontForUser(userId: string) {
  return prisma.storefront.findFirst({
    where: { userId, isCustomDomain: false },
    orderBy: { createdAt: "asc" },
  });
}

export async function getPrimaryStorefront(userId: string) {
  return getStorefrontForUser(userId);
}

export async function getEnabledStorefrontBySlug(slug: string) {
  return prisma.storefront.findUnique({ where: { slug } });
}

/**
 * Requires the signed-in user to have a storefront. Throws AuthError 404 for
 * users that never had one. SUSPENDED storefronts still get read access to
 * their orders/wallet (§6); write surfaces must check `status === "ENABLED"`.
 */
export async function requireStorefront(userId: string) {
  const storefront = await prisma.storefront.findFirst({
    where: { userId, isCustomDomain: false },
    orderBy: { createdAt: "asc" },
  });
  if (!storefront || !isOwnedStorefrontStatus(storefront.status)) {
    throw new AuthError("You do not have storefront access", 404);
  }
  return storefront;
}

/**
 * Server-component gate for owner pages. Redirects to the apply page when the
 * user has no (or a revoked) storefront, and to the status page while an
 * application is pending or was rejected.
 */
export async function requireActiveStorefront(userId: string): Promise<
  NonNullable<Awaited<ReturnType<typeof getStorefrontForUser>>>
> {
  const storefront = await getStorefrontForUser(userId);
  if (!storefront || storefront.status === "NOT_ENABLED") {
    redirect("/dashboard/storefront/apply");
  }
  if (!isOwnedStorefrontStatus(storefront.status)) {
    redirect("/dashboard/storefront/pending");
  }
  return storefront;
}

/**
 * Ensures the dedicated admin custom-domain storefront exists for 'data-deals.com'.
 * Finds the primary admin user and provisions/seeds the storefront and products if missing.
 */
export async function ensureAdminCustomStorefront(domain = process.env.ADMIN_CUSTOM_DOMAIN || "data-deals.com") {
  const customDomain = domain.toLowerCase().trim();
  const slug = "data-deals";

  // Find admin user
  const admin = await prisma.user.findFirst({
    where: { role: "ADMIN", status: "ACTIVE" },
    orderBy: { createdAt: "asc" },
  });

  if (!admin) {
    throw new Error("No active ADMIN user found to assign custom-domain storefront");
  }

  // Find or create the Storefront record
  let storefront = await prisma.storefront.findFirst({
    where: {
      OR: [
        { customDomain },
        { slug },
      ],
    },
  });

  if (!storefront) {
    storefront = await prisma.storefront.create({
      data: {
        userId: admin.id,
        slug,
        customDomain,
        isCustomDomain: true,
        name: "Data Deals",
        description: "Best data deals and instant bundle delivery across all networks in Ghana.",
        status: "ENABLED",
        isActive: true,
        contactText: "Chat with us for instant support",
        whatsappLabel: "Need help?",
        notice: "⚡ Welcome to Data Deals! Fast and reliable bundle delivery 24/7.",
      },
    });
  } else {
    // Ensure flags and domain match
    if (storefront.customDomain !== customDomain || !storefront.isCustomDomain || storefront.userId !== admin.id) {
      storefront = await prisma.storefront.update({
        where: { id: storefront.id },
        data: {
          customDomain,
          isCustomDomain: true,
          userId: admin.id,
        },
      });
    }
  }

  // Ensure owner has a wallet
  await ensureWallet(admin.id);

  // Check if active packages exist and seed products if storefront has none
  const existingProductCount = await prisma.storefrontProduct.count({
    where: { storefrontId: storefront.id },
  });

  if (existingProductCount === 0) {
    const activePackages = await prisma.dataPackage.findMany({
      where: { active: true },
    });

    if (activePackages.length > 0) {
      const { resolveUserWholesalePrice } = await import("@/lib/orders");
      const seededData = await Promise.all(
        activePackages.map(async (pkg) => {
          const cost = await resolveUserWholesalePrice(admin, pkg);
          const sellingPrice = Math.max(100, Math.round((cost > 0 ? cost + 2 : (pkg.retailPriceGHS ?? 5)) * 100));
          return {
            storefrontId: storefront.id,
            packageId: pkg.id,
            sellingPrice,
            isActive: true,
          };
        })
      );

      await prisma.storefrontProduct.createMany({
        data: seededData,
        skipDuplicates: true,
      });
    }
  }

  return storefront;
}

/** Admin-configured global markup bounds (§10/§34), from SystemSetting. */
export async function getMarkupBounds(): Promise<{ minMarkupP: number; maxMarkupP: number }> {
  const [min, max] = await Promise.all([
    prisma.systemSetting.findUnique({ where: { key: "storefront_min_markup" } }),
    prisma.systemSetting.findUnique({ where: { key: "storefront_max_markup" } }),
  ]);
  const minMarkupP = min ? Math.max(0, Math.round(Number(min.value) * 100)) : 0;
  const maxMarkupP = max ? Math.max(0, Math.round(Number(max.value) * 100)) : Number.MAX_SAFE_INTEGER;
  return { minMarkupP, maxMarkupP };
}

export async function nextStorefrontSeq(
  tx: PrismaTransactionClient,
  model: "storefrontOrder" | "storefrontWithdrawal"
): Promise<number> {
  if (model === "storefrontOrder") {
    const agg = await tx.storefrontOrder.aggregate({ _max: { seq: true } });
    return (agg._max.seq ?? 0) + 1;
  }
  const agg = await tx.storefrontWithdrawal.aggregate({ _max: { seq: true } });
  return (agg._max.seq ?? 0) + 1;
}

// ---------------------------------------------------------------------------
// Wallet — every balance movement goes through a ledger row (§23/§24).
// `applyLedgerEntry` runs inside a caller transaction; it uses row-level locking
// (SELECT ... FOR UPDATE) to serialize concurrent updates to the same wallet,
// preventing race conditions, lost updates, and P2025 concurrency errors.
// ---------------------------------------------------------------------------

export type LedgerType =
  | "COMMISSION"
  | "COMMISSION_RELEASE"
  | "COMMISSION_REVERSAL"
  | "WITHDRAWAL"
  | "WITHDRAWAL_REVERSAL"
  | "ADJUSTMENT";

export interface LedgerEntry {
  type: LedgerType;
  /** pesewas — positive credits, negative debits */
  amount: number;
  reference?: string;
  description?: string;
  /**
   * For COMMISSION_REVERSAL:
   * - "BALANCE": Deduct commission from main available balance (used for completed/released orders or refunds)
   * - "PENDING": Deduct commission from pending balance (used when order was still pending in flight)
   */
  reversalSource?: "BALANCE" | "PENDING";
  /** Optional target for ADJUSTMENT: "BALANCE" | "PENDING" */
  targetBalance?: "BALANCE" | "PENDING";
}

export async function applyLedgerEntry(
  tx: PrismaTransactionClient,
  walletId: string,
  entry: LedgerEntry
): Promise<void> {
  // Acquire an exclusive row-level lock on the storefront wallet to serialize concurrent ledger
  // writes for this wallet. This prevents race conditions and eliminates Prisma P2025 "record not found"
  // optimistic concurrency errors when concurrent webhook requests arrive.
  let wallet: { id: string; balance: number; pendingBalance: number };
  try {
    const lockedRows = await tx.$queryRaw<
      Array<{ id: string; balance: number; pendingBalance: number }>
    >`SELECT "id", "balance", "pendingBalance" FROM "StorefrontWallet" WHERE "id" = ${walletId} FOR UPDATE`;
    if (lockedRows && lockedRows.length > 0) {
      wallet = lockedRows[0];
    } else {
      wallet = await tx.storefrontWallet.findUniqueOrThrow({ where: { id: walletId } });
    }
  } catch {
    wallet = await tx.storefrontWallet.findUniqueOrThrow({ where: { id: walletId } });
  }

  const balanceBefore = wallet.balance;
  const pendingBefore = Math.max(0, wallet.pendingBalance);
  let balanceAfter = balanceBefore;
  let pendingAfter = pendingBefore;

  switch (entry.type) {
    case "COMMISSION":
      // Payment confirmed, underlying order still in flight (§25)
      pendingAfter += entry.amount;
      break;
    case "COMMISSION_RELEASE":
      // Order completed -> pending becomes withdrawable (§25)
      // Clamped to 0 so pendingBalance can never become negative
      pendingAfter = Math.max(0, pendingBefore - entry.amount);
      balanceAfter += entry.amount;
      break;
    case "COMMISSION_REVERSAL": {
      // Reversal of commission (refund, cancellation, provider failure):
      // - If reversalSource is "PENDING", the order was still in flight/processing, so commission
      //   is deducted from pendingBalance without touching main balance.
      // - If reversalSource is "BALANCE", the commission was already completed/released, so it
      //   is deducted from the main withdrawable balance (which can go negative if already withdrawn).
      if (entry.reversalSource === "PENDING") {
        pendingAfter = Math.max(0, pendingBefore - entry.amount);
      } else {
        balanceAfter = balanceBefore - entry.amount;
        pendingAfter = pendingBefore;
      }
      break;
    }
    case "WITHDRAWAL":
      balanceAfter += entry.amount; // negative
      break;
    case "WITHDRAWAL_REVERSAL":
      balanceAfter += Math.abs(entry.amount); // positive (money comes back)
      break;
    case "ADJUSTMENT":
      if (entry.targetBalance === "PENDING") {
        pendingAfter = Math.max(0, pendingBefore + entry.amount);
      } else {
        balanceAfter += entry.amount;
      }
      break;
  }

  await tx.storefrontWallet.update({
    where: { id: walletId },
    data: { balance: balanceAfter, pendingBalance: pendingAfter },
  });

  await tx.storefrontWalletTransaction.create({
    data: {
      walletId,
      type: entry.type,
      amount: entry.amount,
      balanceBefore,
      balanceAfter,
      pendingBefore,
      pendingAfter,
      reference: entry.reference,
      description: entry.description,
    },
  });
}

/**
 * Ensures a wallet exists for the user (created lazily on first use) and
 * returns it. Self-heals negative pending balances if any exist.
 */
export async function ensureWallet(userId: string) {
  const wallet = await prisma.storefrontWallet.upsert({
    where: { userId },
    update: {},
    create: { userId },
  });
  if (wallet.pendingBalance < 0) {
    try {
      return await prisma.storefrontWallet.update({
        where: { id: wallet.id },
        data: { pendingBalance: 0 },
      });
    } catch {
      return wallet;
    }
  }
  return wallet;
}

// ---------------------------------------------------------------------------
// Commission lifecycle (§25/§37/§38) — driven from changeOrderStatus
// ---------------------------------------------------------------------------

/**
 * Applies the commission transition for a storefront order whose underlying
 * order changed status:
 *  - SUCCESS      -> PENDING becomes AVAILABLE (money moves to balance)
 *  - FAILED/REFUNDED/CANCELLED after payment -> commission REVERSED
 * Runs in a single transaction with the StorefrontOrder row update so the
 * ledger can never drift from the order state.
 */
export async function syncCommissionForOrder(
  orderId: number,
  status: string
): Promise<void> {
  const storeOrder = await prisma.storefrontOrder.findUnique({
    where: { underlyingOrderId: orderId },
  });
  if (!storeOrder) return; // ordinary Tskconnect order — nothing to do

  const releasing = status === "SUCCESS";
  const reversing = ["FAILED", "REFUNDED", "CANCELLED"].includes(status);

  // storefrontOrder.storefrontId -> storefront -> owner's wallet
  const storefront = await prisma.storefront.findUnique({
    where: { id: storeOrder.storefrontId },
    select: { userId: true },
  });
  if (!storefront) return;
  const walletRow = await ensureWallet(storefront.userId);

  await prisma.$transaction(
    async (tx) => {
      // Re-fetch storefrontOrder inside the transaction to ensure current state and avoid duplicate transitions
      const currentOrder = await tx.storefrontOrder.findUnique({
        where: { id: storeOrder.id },
      });
      if (!currentOrder) return;

      if (releasing) {
        if (currentOrder.commissionState === "PENDING") {
          await applyLedgerEntry(tx, walletRow.id, {
            type: "COMMISSION_RELEASE",
            amount: currentOrder.commission,
            reference: storefrontOrderCode(currentOrder.seq),
            description: `Order completed — commission released`,
          });
        }
        await tx.storefrontOrder.update({
          where: { id: currentOrder.id },
          data: { commissionState: "AVAILABLE", status: "COMPLETED", completedAt: new Date() },
        });
      } else if (reversing) {
        if (currentOrder.commissionState !== "REVERSED") {
          // If commission is still PENDING (in flight / processing), it has not been
          // credited to the withdrawable balance yet. The reversal must deduct from pendingBalance.
          // Only if it was already released (AVAILABLE or WITHDRAWN) must the reversal deduct from main balance.
          const reversalSource: "BALANCE" | "PENDING" =
            currentOrder.commissionState === "PENDING" ? "PENDING" : "BALANCE";

          await applyLedgerEntry(tx, walletRow.id, {
            type: "COMMISSION_REVERSAL",
            amount: currentOrder.commission,
            reference: storefrontOrderCode(currentOrder.seq),
            description: `Order ${status.toLowerCase()} — commission reversed from ${reversalSource === "BALANCE" ? "main balance" : "pending balance"}`,
            reversalSource,
          });
        }
        await tx.storefrontOrder.update({
          where: { id: currentOrder.id },
          data: { commissionState: "REVERSED", status },
        });
      } else {
        // Status is PENDING or PROCESSING
        const nextStatus = status === "PROCESSING" ? "PROCESSING" : "PENDING";
        await tx.storefrontOrder.update({
          where: { id: currentOrder.id },
          data: { status: nextStatus },
        });
      }
    },
    { maxWait: 15000, timeout: 30000 }
  );
}

export interface StorefrontPaystackRefundResult {
  attempted: boolean;
  refunded: boolean;
  alreadyRefunded?: boolean;
  disabled?: boolean;
  refundId?: string | null;
  status?: string | null;
  amountPesewas?: number | null;
  error?: string;
}

/**
 * Executes a Paystack refund for a specific StorefrontOrder (minus the 2% Paystack fee).
 * Idempotent: skips if already refunded on Paystack.
 */
export async function executeStorefrontPaystackRefund(
  storeOrder: {
    id: string;
    seq: number;
    underlyingOrderId: number | null;
    sellingPrice: number;
    paymentReference: string;
    paystackRefundId: string | null;
    paystackRefundStatus: string | null;
    paystackRefundAmount: number | null;
  },
  reason?: string | null
): Promise<StorefrontPaystackRefundResult> {
  if (!(await isPaystackConfigured())) {
    return {
      attempted: false,
      refunded: false,
      error: "Paystack is not configured",
    };
  }

  if (!storeOrder.paymentReference) {
    return {
      attempted: false,
      refunded: false,
      error: "No storefront payment reference found",
    };
  }

  // Idempotency: do not send duplicate refund requests to Paystack
  const existingStatus = (storeOrder.paystackRefundStatus || "").toUpperCase();
  if (
    storeOrder.paystackRefundId ||
    existingStatus === "PENDING" ||
    existingStatus === "PROCESSING" ||
    existingStatus === "PROCESSED"
  ) {
    return {
      attempted: false,
      refunded: true,
      alreadyRefunded: true,
      refundId: storeOrder.paystackRefundId,
      status: storeOrder.paystackRefundStatus,
      amountPesewas: storeOrder.paystackRefundAmount,
    };
  }

  const orderId = storeOrder.underlyingOrderId ?? 0;

  try {
    const verification = await verifyTransaction(storeOrder.paymentReference);
    if (verification.status !== "success") {
      const msg = `Paystack transaction is not settled (status: ${verification.status})`;
      await prisma.storefrontOrder.update({
        where: { id: storeOrder.id },
        data: {
          paystackRefundStatus: "FAILED",
          paystackRefundError: msg,
        },
      });
      return { attempted: true, refunded: false, error: msg };
    }

    // Storefront checkout adds a 2% Paystack fee on top of sellingPrice
    // (totalPesewas = sellingPrice + Math.round(sellingPrice * 0.02)).
    // Refunding sellingPrice returns the payment minus the 2% Paystack fee.
    // If the transaction was charged without the 2% fee on top, deduct 2% from the paid amount.
    const refundAmountPesewas =
      verification.amount > storeOrder.sellingPrice
        ? storeOrder.sellingPrice
        : Math.round(verification.amount * (1 - PAYSTACK_FEE_PERCENT));

    if (refundAmountPesewas <= 0) {
      const msg = "Calculated refund amount is zero or negative";
      await prisma.storefrontOrder.update({
        where: { id: storeOrder.id },
        data: {
          paystackRefundStatus: "FAILED",
          paystackRefundError: msg,
        },
      });
      return { attempted: true, refunded: false, error: msg };
    }

    const orderCode = storefrontOrderCode(storeOrder.seq);
    const refundRes = await createPaystackRefund({
      transaction: storeOrder.paymentReference,
      amountPesewas: refundAmountPesewas,
      customerNote: `Refund for storefront order ${orderCode} (minus 2% Paystack fee)`,
      merchantNote: reason
        ? `Auto-refund for Order #${orderId} (${orderCode}): ${reason}`
        : `Auto-refund for Order #${orderId} (${orderCode})`,
    });

    const normalizedStatus = (refundRes.status || "PENDING").toUpperCase();
    await prisma.storefrontOrder.update({
      where: { id: storeOrder.id },
      data: {
        paystackRefundId: String(refundRes.id),
        paystackRefundStatus: normalizedStatus,
        paystackRefundAmount: refundAmountPesewas,
        paystackRefundedAt: new Date(),
        paystackRefundError: null,
      },
    });

    await recordAudit({
      actorLabel: "paystack-auto-refund",
      action: "storefront.paystack_auto_refund",
      target: `storefront-order:${storeOrder.paymentReference}`,
      newValue: JSON.stringify({
        orderId,
        storefrontOrderId: storeOrder.id,
        orderCode,
        paystackRefundId: refundRes.id,
        status: normalizedStatus,
        refundAmountPesewas,
        paidAmountPesewas: verification.amount,
      }),
    });

    return {
      attempted: true,
      refunded: true,
      refundId: String(refundRes.id),
      status: normalizedStatus,
      amountPesewas: refundAmountPesewas,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Paystack refund request failed";
    await prisma.storefrontOrder
      .update({
        where: { id: storeOrder.id },
        data: {
          paystackRefundStatus: "FAILED",
          paystackRefundError: errMsg.slice(0, 500),
        },
      })
      .catch(() => {});

    return {
      attempted: true,
      refunded: false,
      error: errMsg,
    };
  }
}

/**
 * Automatically initiates a Paystack refund for a storefront order when
 * `paystack_auto_refund_enabled` is turned on in Admin Settings.
 * Refunds the customer's payment minus the 2% Paystack gateway fee.
 */
export async function processStorefrontPaystackRefund(
  orderId: number,
  reason?: string | null
): Promise<StorefrontPaystackRefundResult> {
  if (!(await isPaystackAutoRefundEnabled())) {
    return { attempted: false, refunded: false, disabled: true };
  }

  const storeOrder = await prisma.storefrontOrder.findUnique({
    where: { underlyingOrderId: orderId },
  });

  if (!storeOrder) {
    return {
      attempted: false,
      refunded: false,
      error: "No storefront order found",
    };
  }

  return executeStorefrontPaystackRefund(storeOrder, reason);
}

// ---------------------------------------------------------------------------
// Storefront checkout settlement (§29-§31) — idempotent Paystack settlement.
// References use the STF- prefix and are routed here from the webhook and the
// callback. Creating the underlying Order + StorefrontOrder is atomic, and the
// unique paymentReference makes double-settlement impossible.
// ---------------------------------------------------------------------------

export function isStorefrontReference(reference: string): boolean {
  return reference.startsWith("STF-") || reference.startsWith("GH-");
}

/** 10-digit local Ghanaian mobile number starting with 0 (§14). */
export function isValidBeneficiaryPhone(phone: string): boolean {
  return /^0\d{9}$/.test(phone);
}

export interface SettleStorefrontPaymentInput {
  reference: string; // STF-<storefrontOrderRowId>
  paystackAmount: number; // pesewas as reported by Paystack
  paidAt?: Date;
}

export async function settleStorefrontPayment(
  input: SettleStorefrontPaymentInput
): Promise<{ settled: boolean; reason?: string }> {
  const row = await prisma.storefrontOrder.findUnique({
    where: { paymentReference: input.reference },
    include: { product: { include: { dataPackage: true } } },
  });
  if (!row) return { settled: false, reason: "unknown reference" };
  if (row.underlyingOrderId) return { settled: true }; // already settled — idempotent

  if (!row.sellingPrice || row.sellingPrice <= 0) {
    return { settled: false, reason: "Invalid product price" };
  }

  const expectedWithFee = row.sellingPrice + Math.round(row.sellingPrice * 0.02);
  const isAmountValid =
    Boolean(input.paystackAmount) &&
    input.paystackAmount > 0 &&
    (Math.abs(input.paystackAmount - expectedWithFee) <= 2 ||
     Math.abs(input.paystackAmount - row.sellingPrice) <= 2);

  if (!isAmountValid) {
    return { settled: false, reason: "Invalid payment amount or amount mismatch" };
  }

  const storefront = await prisma.storefront.findUnique({
    where: { id: row.storefrontId },
    select: { id: true, userId: true, slug: true, customDomain: true },
  });
  if (!storefront) return { settled: false, reason: "storefront missing" };

  const wallet = await ensureWallet(storefront.userId);

  // Central MTN Number Verification Check (§16, §17)
  // Check verification but never block a paid order from being created for admin fulfillment
  let mtnNote: string | undefined;
  let isUnverifiedMtn = false;
  try {
    const mtnCheck = await validateMtnOrderRecipient(
      row.customerPhone,
      row.product.dataPackage.network,
      storefront.userId,
      { recordUnverified: true }
    );
    if (!mtnCheck.allowed) {
      mtnNote = mtnCheck.reason ?? "MTN recipient phone number verification required";
    }
    if (mtnCheck.isUnverified) {
      isUnverifiedMtn = true;
      if (!mtnNote) {
        mtnNote = "Unverified MTN recipient held for manual fulfillment";
      }
    }
  } catch (err) {
    console.warn("MTN check warning during storefront settlement:", err);
  }

  await prisma.$transaction(
    async (tx) => {
      // 1. Underlying Tskconnect order so the order lifecycle stays uniform.
      const order = await tx.order.create({
        data: {
          userId: storefront.userId,
          packageId: row.product.packageId,
          phoneNumber: row.customerPhone,
          network: row.product.dataPackage.network,
          gbAmount: row.product.dataPackage.gbAmount,
          amount: fromPesewas(row.sellingPrice),
          status: "PENDING",
          source: "STOREFRONT",
          externalReference: row.paymentReference,
          isUnverified: isUnverifiedMtn,
          providerReference: isUnverifiedMtn ? "UNVERIFIED_HOLD" : null,
          failureReason: mtnNote ?? null,
        },
      });

      // 2. Link + mark the storefront order paid (now in fulfillment) with organic attribution
      await tx.storefrontOrder.update({
        where: { id: row.id },
        data: {
          status: "PENDING",
          underlyingOrderId: order.id,
          paidAt: input.paidAt ?? new Date(),
        },
      });

      // 3. Commission enters the wallet as pending (§25).
      await applyLedgerEntry(tx, wallet.id, {
        type: "COMMISSION",
        amount: row.commission,
        reference: storefrontOrderCode(row.seq),
        description: `Storefront sale ${storefrontOrderCode(row.seq)}`,
      });
    },
    { maxWait: 15000, timeout: 30000 }
  );

  return { settled: true };
}

/**
 * Verifies a storefront payment directly with Paystack and settles the order if successful.
 * This is idempotent and self-healing: safe to call from webhooks, callbacks, order pages,
 * tracking lookups, or cron jobs.
 */
export async function verifyAndSettleStorefrontOrder(reference: string): Promise<{
  settled: boolean;
  alreadySettled: boolean;
  orderId?: number;
  reason?: string;
}> {
  try {
    const row = await prisma.storefrontOrder.findUnique({
      where: { paymentReference: reference },
    });
    if (!row) {
      return { settled: false, alreadySettled: false, reason: "Storefront order not found" };
    }
    if (row.underlyingOrderId) {
      // Self-healing: Ensure the underlying order is actually dispatched if it was left in PENDING without a providerReference
      const underlying = await prisma.order.findUnique({
        where: { id: row.underlyingOrderId },
        select: { id: true, status: true, providerReference: true },
      });
      if (underlying && underlying.status === "PENDING" && !underlying.providerReference) {
        try {
          const { getProviderRoutingConfig, dispatchOrder, shouldAutoDispatch } = await import("./provider-apis/router");
          const config = await getProviderRoutingConfig();
          if (shouldAutoDispatch(config)) {
            dispatchOrder(underlying.id).catch((err) => {
              console.error(`Auto-dispatch failed for existing storefront order #${underlying.id}:`, err);
            });
          }
        } catch (err) {
          console.error("Storefront auto-dispatch check failed for existing order:", err);
        }
      }
      return { settled: true, alreadySettled: true, orderId: row.underlyingOrderId };
    }

    // Strict Paystack verification: status must be success, currency GHS, amount match (tolerance of 2 pesewas for fee rounding)
    const verification = await verifyTransaction(reference);
    const expectedWithFee = row.sellingPrice + Math.round(row.sellingPrice * 0.02);
    const isAmountMatch =
      typeof verification.amount === "number" &&
      verification.amount > 0 &&
      (Math.abs(verification.amount - expectedWithFee) <= 2 ||
       Math.abs(verification.amount - row.sellingPrice) <= 2);

    if (
      verification.status !== "success" ||
      verification.currency !== PAYSTACK_CURRENCY ||
      !isAmountMatch
    ) {
      return {
        settled: false,
        alreadySettled: false,
        reason: `Payment unverified or invalid amount (status: ${verification.status}, amount: ${verification.amount ?? 0}, expected: ${expectedWithFee} or ${row.sellingPrice})`,
      };
    }

    const result = await settleStorefrontPayment({
      reference,
      paystackAmount: verification.amount,
      paidAt: verification.paidAt ? new Date(verification.paidAt) : new Date(),
    });

    if (result.settled) {
      const updated = await prisma.storefrontOrder.findUnique({
        where: { id: row.id },
        select: { underlyingOrderId: true },
      });
      if (updated?.underlyingOrderId) {
        // Automatically dispatch storefront order to assigned API provider (Clickyfied / Bigwindata / GHConnect)
        try {
          const { getProviderRoutingConfig, dispatchOrder, shouldAutoDispatch } = await import("./provider-apis/router");
          const config = await getProviderRoutingConfig();
          if (shouldAutoDispatch(config)) {
            dispatchOrder(updated.underlyingOrderId).catch((err) => {
              console.error(`Auto-dispatch failed for storefront order #${updated.underlyingOrderId}:`, err);
            });
          }
        } catch (err) {
          console.error("Storefront auto-dispatch check failed:", err);
        }
      }
      return {
        settled: true,
        alreadySettled: false,
        orderId: updated?.underlyingOrderId ?? undefined,
      };
    }

    return { settled: false, alreadySettled: false, reason: result.reason };
  } catch (err) {
    console.error(`Error verifying/settling storefront order ${reference}:`, err);
    return {
      settled: false,
      alreadySettled: false,
      reason: err instanceof Error ? err.message : "Verification error",
    };
  }
}

/**
 * Reconciles any unsettled storefront orders from the last `hoursBack` hours.
 * For each order without an underlying Tskconnect order, it queries Paystack.
 * If the user paid, it settles the order and dispatches it for processing!
 * Also verifies and triggers auto-dispatch for any storefront orders whose
 * underlying order was created but remained undispatched in PENDING status.
 */
export async function reconcileUnsettledStorefrontOrders(hoursBack = 48): Promise<{
  checked: number;
  settledCount: number;
  results: Array<{ reference: string; settled: boolean; reason?: string }>;
}> {
  const cutoff = new Date(Date.now() - hoursBack * 60 * 60 * 1000);
  const unsettled = await prisma.storefrontOrder.findMany({
    where: {
      underlyingOrderId: null,
      createdAt: { gte: cutoff },
    },
    select: { paymentReference: true },
    take: 50,
    orderBy: { createdAt: "desc" },
  });

  let settledCount = 0;
  const results: Array<{ reference: string; settled: boolean; reason?: string }> = [];
  const checkedRefs = new Set<string>();

  // 1. Fast sweep: list last 100 successful Paystack transactions and settle any matching unsettled StorefrontOrders
  try {
    const recentPaid = await listRecentSuccessfulTransactions(100);
    const paidSfRefs = recentPaid
      .map((t) => t.reference)
      .filter((r) => Boolean(r) && isStorefrontReference(r));

    if (paidSfRefs.length > 0) {
      const missedOrders = await prisma.storefrontOrder.findMany({
        where: {
          paymentReference: { in: paidSfRefs },
          underlyingOrderId: null,
        },
        select: { paymentReference: true },
      });

      for (const item of missedOrders) {
        checkedRefs.add(item.paymentReference);
        const res = await verifyAndSettleStorefrontOrder(item.paymentReference);
        if (res.settled && !res.alreadySettled) settledCount++;
        results.push({
          reference: item.paymentReference,
          settled: res.settled,
          reason: res.reason,
        });
      }
    }
  } catch {
    // Non-fatal; fallback loop below still runs
  }

  for (const item of unsettled) {
    if (checkedRefs.has(item.paymentReference)) continue;
    const res = await verifyAndSettleStorefrontOrder(item.paymentReference);
    if (res.settled && !res.alreadySettled) {
      settledCount++;
    }
    results.push({
      reference: item.paymentReference,
      settled: res.settled,
      reason: res.reason,
    });
  }

  // Also check recently settled storefront orders whose underlying order is still PENDING with no providerReference
  try {
    const undispatched = await prisma.storefrontOrder.findMany({
      where: {
        underlyingOrderId: { not: null },
        underlyingOrder: {
          status: "PENDING",
          providerReference: null,
        },
        createdAt: { gte: cutoff },
      },
      select: { underlyingOrderId: true },
      take: 50,
      orderBy: { createdAt: "desc" },
    });

    for (const item of undispatched) {
      if (item.underlyingOrderId) {
        try {
          const { getProviderRoutingConfig, dispatchOrder, shouldAutoDispatch } = await import("./provider-apis/router");
          const config = await getProviderRoutingConfig();
          if (shouldAutoDispatch(config)) {
            await dispatchOrder(item.underlyingOrderId);
          }
        } catch (err: any) {
          console.error(`Auto-dispatch failed during reconciliation for order #${item.underlyingOrderId}:`, err?.message || err);
        }
      }
    }
  } catch (err: any) {
    console.error("Error during undispatched storefront orders check:", err?.message || err);
  }

  return { checked: unsettled.length, settledCount, results };
}

/**
 * Approves a withdrawal:
 * - If the withdrawal was not yet debited from the wallet (legacy or pending from before request-time deduction),
 *   debits the wallet balance now, allowing the balance to go negative so future commissions can recover it.
 * - If it was already debited at request time, simply transitions the status to APPROVED.
 */
export async function approveWithdrawal(withdrawalId: string, adminNote?: string, processedBy?: string) {
  return prisma.$transaction(
    async (tx) => {
      const wd = await tx.storefrontWithdrawal.findUnique({ where: { id: withdrawalId } });
      if (!wd) throw new Error("Withdrawal not found");
      if (wd.status !== "PENDING") throw new Error("Withdrawal is not pending review");

      const wallet = await tx.storefrontWallet.findUnique({ where: { userId: wd.userId } });
      if (!wallet) throw new Error("Storefront wallet not found");

      const ref = wd.reference || withdrawalCode(wd.seq);
      const legacyRef = `CF-WD-${String(wd.seq).padStart(5, "0")}`;
      const tskRef = `TSK-WD-${String(wd.seq).padStart(5, "0")}`;

      // Check if this withdrawal has already been debited from the wallet (e.g. at request time)
      const alreadyDebited = await tx.storefrontWalletTransaction.findFirst({
        where: {
          walletId: wallet.id,
          reference: { in: [ref, legacyRef, tskRef] },
          type: "WITHDRAWAL",
        },
      });

      if (!alreadyDebited) {
        // Legacy or un-debited withdrawal: debit now, allowing the balance to go into negative if needed
        await applyLedgerEntry(tx, wallet.id, {
          type: "WITHDRAWAL",
          amount: -wd.amount,
          reference: ref,
          description: wd.network ? `MoMo payout via ${wd.network}` : "MoMo payout",
        });
      }

      return tx.storefrontWithdrawal.update({
        where: { id: withdrawalId },
        data: {
          status: "APPROVED",
          adminNote: adminNote ?? wd.adminNote,
          processedBy,
          processedAt: new Date(),
        },
      });
    },
    { maxWait: 15000, timeout: 30000 }
  );
}

/**
 * Rejects a pending withdrawal:
 * - If the withdrawal was debited at request time, refunds the amount back to the wallet balance.
 * - Flips the withdrawal state to REJECTED.
 */
export async function rejectWithdrawal(withdrawalId: string, adminNote?: string, processedBy?: string) {
  return prisma.$transaction(
    async (tx) => {
      const wd = await tx.storefrontWithdrawal.findUnique({ where: { id: withdrawalId } });
      if (!wd) throw new Error("Withdrawal not found");
      if (wd.status !== "PENDING") throw new Error("Withdrawal is not pending review");

      const wallet = await tx.storefrontWallet.findUnique({ where: { userId: wd.userId } });

      if (wallet) {
        const ref = wd.reference || withdrawalCode(wd.seq);
        const legacyRef = `CF-WD-${String(wd.seq).padStart(5, "0")}`;
        const tskRef = `TSK-WD-${String(wd.seq).padStart(5, "0")}`;

        const wasDebited = await tx.storefrontWalletTransaction.findFirst({
          where: {
            walletId: wallet.id,
            reference: { in: [ref, legacyRef, tskRef] },
            type: "WITHDRAWAL",
          },
        });

        if (wasDebited) {
          // Refund the deducted amount back to the user's wallet
          await applyLedgerEntry(tx, wallet.id, {
            type: "WITHDRAWAL_REVERSAL",
            amount: Math.abs(wd.amount),
            reference: ref,
            description: `Withdrawal request rejected — funds returned to wallet`,
          });
        }
      }

      return tx.storefrontWithdrawal.update({
        where: { id: withdrawalId },
        data: {
          status: "REJECTED",
          adminNote: adminNote ?? wd.adminNote,
          processedBy,
          processedAt: new Date(),
        },
      });
    },
    { maxWait: 15000, timeout: 30000 }
  );
}


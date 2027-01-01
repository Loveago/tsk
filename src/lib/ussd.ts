import crypto from "crypto";
import { prisma } from "./prisma";
import { chargeMobileMoney, verifyTransaction, PAYSTACK_CURRENCY } from "./paystack";
import { AIRTELTIGO_PREFIXES, TELECEL_PREFIXES } from "./phone-utils";
import {
  isMtnNumberAccepted,
  isMtnVerificationEnabled,
  recordUnverifiedMtnNumber,
} from "./mtn-verification";

export type UssdNetworkCode = "MTN" | "TELECEL" | "AIRTELTIGO";
export type UssdColorLabel = "Yellow" | "Red" | "Blue";

export const USSD_NETWORK_META: Record<
  UssdNetworkCode,
  { color: UssdColorLabel; prefix: string }
> = {
  MTN: { color: "Yellow", prefix: "Y" },
  TELECEL: { color: "Red", prefix: "R" },
  AIRTELTIGO: { color: "Blue", prefix: "B" },
};

const SETTING_KEYS = {
  enabled: "ussd_enabled",
  naloUserId: "ussd_nalo_user_id",
  feePercent: "ussd_paystack_fee_percent",
  welcomeText: "ussd_welcome_text",
  ownerUserId: "ussd_owner_user_id",
};

const SESSION_TTL_MS = 10 * 60 * 1000; // 10 minutes
const PAGE_SIZE = 5;

export interface UssdSettings {
  enabled: boolean;
  naloUserId: string;
  feePercent: number;
  welcomeText: string;
  ownerUserId: string;
}

export async function getUssdSettings(): Promise<UssdSettings> {
  const rows = await prisma.systemSetting.findMany({
    where: { key: { in: Object.values(SETTING_KEYS) } },
  });
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const rawFee = Number(map.get(SETTING_KEYS.feePercent));
  return {
    enabled: map.get(SETTING_KEYS.enabled) === "true",
    naloUserId: (map.get(SETTING_KEYS.naloUserId) || "").trim(),
    feePercent: Number.isFinite(rawFee) && rawFee >= 0 ? rawFee : 1.95,
    welcomeText: (map.get(SETTING_KEYS.welcomeText) || "Welcome").trim() || "Welcome",
    ownerUserId: (map.get(SETTING_KEYS.ownerUserId) || "").trim(),
  };
}

export async function saveUssdSettings(input: Partial<UssdSettings>): Promise<UssdSettings> {
  const updates: Array<{ key: string; value: string }> = [];
  if (input.enabled !== undefined) {
    updates.push({ key: SETTING_KEYS.enabled, value: input.enabled ? "true" : "false" });
  }
  if (input.naloUserId !== undefined) {
    updates.push({ key: SETTING_KEYS.naloUserId, value: input.naloUserId.trim() });
  }
  if (input.feePercent !== undefined) {
    const clean = Math.max(0, Math.min(25, Number(input.feePercent) || 0));
    updates.push({ key: SETTING_KEYS.feePercent, value: String(clean) });
  }
  if (input.welcomeText !== undefined) {
    updates.push({ key: SETTING_KEYS.welcomeText, value: input.welcomeText.trim() || "Welcome" });
  }
  if (input.ownerUserId !== undefined) {
    updates.push({ key: SETTING_KEYS.ownerUserId, value: input.ownerUserId.trim() });
  }

  for (const u of updates) {
    await prisma.systemSetting.upsert({
      where: { key: u.key },
      create: u,
      update: { value: u.value },
    });
  }
  return getUssdSettings();
}

export function defaultUssdDisplayLabel(network: string, gbAmount: number): string {
  const meta =
    USSD_NETWORK_META[network.toUpperCase() as UssdNetworkCode] || {
      color: "Yellow" as UssdColorLabel,
      prefix: "P",
    };
  const gbStr = Number.isInteger(gbAmount)
    ? String(gbAmount).padStart(2, "0")
    : String(gbAmount).replace(".", "");
  return `${meta.prefix}${gbStr}`;
}

/**
 * Calculates total charge including silent Paystack fee, rounded up to nearest 0.05 GHS
 * (e.g., 4.00 at 1.95% -> 4.078 -> 4.10).
 */
export function calculateUssdTotal(
  baseAmountGHS: number,
  feePercent: number
): { amountGHS: number; feeGHS: number; totalGHS: number; totalPesewas: number } {
  const amountGHS = Math.round(baseAmountGHS * 100) / 100;
  if (feePercent <= 0) {
    return {
      amountGHS,
      feeGHS: 0,
      totalGHS: amountGHS,
      totalPesewas: Math.round(amountGHS * 100),
    };
  }
  const rawTotal = amountGHS * (1 + feePercent / 100);
  const totalGHS = Math.ceil(rawTotal * 20 - 1e-9) / 20;
  const feeGHS = Math.round((totalGHS - amountGHS) * 100) / 100;
  return {
    amountGHS,
    feeGHS,
    totalGHS,
    totalPesewas: Math.round(totalGHS * 100),
  };
}

export function normalizeGhanaMsisdn(raw: string): string {
  const digits = (raw || "").replace(/\D/g, "");
  if (digits.startsWith("233") && digits.length === 12) {
    return `0${digits.slice(3)}`;
  }
  if (digits.length === 9 && /^[25]/.test(digits)) {
    return `0${digits}`;
  }
  return digits;
}

export function isValidGhanaPhone(phone: string): boolean {
  return /^0[25]\d{8}$/.test(phone);
}

export function detectPaystackMomoProvider(phone: string): "mtn" | "vod" | "atl" {
  const normalized = normalizeGhanaMsisdn(phone);
  const prefix = normalized.slice(0, 3);
  if (TELECEL_PREFIXES.includes(prefix)) return "vod";
  if (AIRTELTIGO_PREFIXES.includes(prefix)) return "atl";
  return "mtn";
}

export function generateUssdReference(): string {
  const hex = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `USSD-${hex}`;
}

export function isUssdReference(ref: string | null | undefined): boolean {
  return typeof ref === "string" && ref.toUpperCase().startsWith("USSD-");
}

interface SessionData {
  network?: UssdNetworkCode;
  page?: number;
  packageId?: string;
  displayLabel?: string;
  amountGHS?: number;
  gbAmount?: number;
  recipientPhone?: string;
  categories?: UssdNetworkCode[];
}

export interface NaloWebhookInput {
  USERID?: string;
  MSISDN?: string;
  USERDATA?: string;
  MSGTYPE?: boolean | number | string;
  SESSIONID?: string;
}

export interface NaloWebhookOutput {
  USERID: string;
  MSISDN: string;
  MSGTYPE: boolean;
  MSG: string;
}

function reply(input: NaloWebhookInput, msg: string, continueSession: boolean): NaloWebhookOutput {
  return {
    USERID: String(input.USERID ?? ""),
    MSISDN: String(input.MSISDN ?? ""),
    MSGTYPE: continueSession,
    MSG: msg,
  };
}

async function getEnabledUssdPackagesByNetwork(network: UssdNetworkCode) {
  const rows = await prisma.ussdPackagePrice.findMany({
    where: {
      enabled: true,
      priceGHS: { gt: 0 },
      package: { active: true, network },
    },
    include: { package: true },
    orderBy: [{ sortOrder: "asc" }, { package: { gbAmount: "asc" } }],
  });
  return rows;
}

async function getAvailableCategories(): Promise<UssdNetworkCode[]> {
  const rows = await prisma.ussdPackagePrice.findMany({
    where: {
      enabled: true,
      priceGHS: { gt: 0 },
      package: { active: true, network: { in: ["MTN", "TELECEL", "AIRTELTIGO"] } },
    },
    select: { package: { select: { network: true } } },
  });
  const set = new Set(rows.map((r) => r.package.network.toUpperCase()));
  const order: UssdNetworkCode[] = ["MTN", "TELECEL", "AIRTELTIGO"];
  return order.filter((n) => set.has(n));
}

function buildMainMenu(welcomeText: string): string {
  return `${welcomeText}\n1. Packages\n0. Exit`;
}

function buildCategoryMenu(categories: UssdNetworkCode[]): string {
  const lines = ["Select Option"];
  categories.forEach((cat, idx) => {
    lines.push(`${idx + 1}. ${USSD_NETWORK_META[cat].color}`);
  });
  lines.push("0. Back");
  return lines.join("\n");
}

function buildPackageMenu(
  items: Array<{ displayLabel: string; priceGHS: number }>,
  page: number
): string {
  const start = page * PAGE_SIZE;
  const slice = items.slice(start, start + PAGE_SIZE);
  const lines: string[] = [];
  slice.forEach((item, idx) => {
    lines.push(`${idx + 1}. ${item.displayLabel} - GHS ${item.priceGHS.toFixed(2)}`);
  });
  if (start + PAGE_SIZE < items.length) {
    lines.push("9. More");
  }
  lines.push("0. Back");
  return lines.join("\n");
}

/**
 * Fires Paystack POST /charge asynchronously so Nalo USSD webhook responds immediately.
 */
async function launchPaystackMomoPrompt(ussdOrderId: string) {
  try {
    const order = await prisma.ussdOrder.findUnique({ where: { id: ussdOrderId } });
    if (!order || order.paymentStatus !== "PENDING") return;

    const totalPesewas = Math.round(order.totalGHS * 100);
    const res = await chargeMobileMoney({
      email: `ussd.${order.payerPhone}@receipt.datadgh.com`,
      amountPesewas: totalPesewas,
      reference: order.reference,
      phone: order.payerPhone,
      provider: order.payerProvider as "mtn" | "vod" | "atl",
      metadata: {
        source: "USSD",
        ussdOrderId: order.id,
        displayLabel: order.displayLabel,
        recipientPhone: order.recipientPhone,
        amountGHS: order.amountGHS,
        feeGHS: order.feeGHS,
        totalGHS: order.totalGHS,
      },
    });

    await prisma.ussdOrder.update({
      where: { id: order.id },
      data: {
        paystackResponse: res as any,
      },
    });

    // Follow-up verification checks in case Paystack webhook proxy doesn't forward USSD-* events
    if (res.status === "pay_offline" || res.status === "pending") {
      scheduleUssdSettlementChecks(order.reference);
    } else if (res.status === "success") {
      void verifyAndSettleUssdOrder(order.reference).catch(() => undefined);
    }
  } catch (err: any) {
    console.error("[USSD Paystack Charge Error]", ussdOrderId, err?.message || err);
    await prisma.ussdOrder
      .update({
        where: { id: ussdOrderId },
        data: {
          paymentStatus: "FAILED",
          paystackResponse: { error: err?.message || "Paystack charge failed" } as any,
        },
      })
      .catch(() => undefined);
  }
}

/**
 * Main Nalo Solutions USSD state machine handler.
 */
export async function handleNaloUssdRequest(
  input: NaloWebhookInput,
  options?: { skipUserIdCheck?: boolean }
): Promise<NaloWebhookOutput> {
  const settings = await getUssdSettings();

  if (!settings.enabled) {
    return reply(input, "Service temporarily unavailable. Please try again later.", false);
  }

  if (
    !options?.skipUserIdCheck &&
    settings.naloUserId &&
    String(input.USERID || "").trim() !== settings.naloUserId
  ) {
    return reply(input, "Unauthorized request.", false);
  }

  const sessionId = String(input.SESSIONID || "").trim();
  const msisdn = normalizeGhanaMsisdn(String(input.MSISDN || ""));
  const userData = String(input.USERDATA || "").trim();
  const isNewSession =
    input.MSGTYPE === true || input.MSGTYPE === 1 || String(input.MSGTYPE).toLowerCase() === "true";

  if (!sessionId) {
    return reply(input, "Session error. Please dial again.", false);
  }

  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  // Clean up start / new session
  if (isNewSession) {
    await prisma.ussdSession.upsert({
      where: { sessionId },
      create: { sessionId, msisdn, step: "MAIN", data: {}, expiresAt },
      update: { msisdn, step: "MAIN", data: {}, expiresAt },
    });
    return reply(input, buildMainMenu(settings.welcomeText), true);
  }

  const session = await prisma.ussdSession.findUnique({ where: { sessionId } });
  if (!session || session.expiresAt < new Date()) {
    await prisma.ussdSession.upsert({
      where: { sessionId },
      create: { sessionId, msisdn, step: "MAIN", data: {}, expiresAt },
      update: { msisdn, step: "MAIN", data: {}, expiresAt },
    });
    return reply(input, buildMainMenu(settings.welcomeText), true);
  }

  const data: SessionData = (session.data as SessionData) || {};

  // Step: MAIN
  if (session.step === "MAIN") {
    if (userData === "0") {
      await prisma.ussdSession.delete({ where: { sessionId } }).catch(() => undefined);
      return reply(input, "Thank you. Goodbye!", false);
    }
    if (userData === "1") {
      const categories = await getAvailableCategories();
      if (categories.length === 0) {
        return reply(input, "No items available right now. Please try again later.", false);
      }
      await prisma.ussdSession.update({
        where: { sessionId },
        data: { step: "CATEGORY", data: { categories } as any, expiresAt },
      });
      return reply(input, buildCategoryMenu(categories), true);
    }
    return reply(input, `Invalid choice.\n${buildMainMenu(settings.welcomeText)}`, true);
  }

  // Step: CATEGORY (Yellow / Red / Blue)
  if (session.step === "CATEGORY") {
    if (userData === "0") {
      await prisma.ussdSession.update({
        where: { sessionId },
        data: { step: "MAIN", data: {} as any, expiresAt },
      });
      return reply(input, buildMainMenu(settings.welcomeText), true);
    }

    const categories = data.categories || (await getAvailableCategories());
    const idx = parseInt(userData, 10) - 1;
    const chosenNetwork = idx >= 0 && idx < categories.length ? categories[idx] : null;
    if (!chosenNetwork) {
      return reply(input, `Invalid choice.\n${buildCategoryMenu(categories)}`, true);
    }

    const items = await getEnabledUssdPackagesByNetwork(chosenNetwork);
    if (items.length === 0) {
      return reply(input, "No items available in this option. Please try again later.", false);
    }

    await prisma.ussdSession.update({
      where: { sessionId },
      data: {
        step: "PACKAGE",
        data: { categories, network: chosenNetwork, page: 0 } as any,
        expiresAt,
      },
    });
    return reply(input, buildPackageMenu(items, 0), true);
  }

  // Step: PACKAGE (no heading — only Y01 - GHS 4.00, etc.)
  if (session.step === "PACKAGE") {
    const network = data.network;
    const page = data.page ?? 0;
    const categories = data.categories || (await getAvailableCategories());

    if (!network) {
      await prisma.ussdSession.update({
        where: { sessionId },
        data: { step: "CATEGORY", data: { categories } as any, expiresAt },
      });
      return reply(input, buildCategoryMenu(categories), true);
    }

    const items = await getEnabledUssdPackagesByNetwork(network);

    if (userData === "0") {
      if (page > 0) {
        await prisma.ussdSession.update({
          where: { sessionId },
          data: { step: "PACKAGE", data: { ...data, page: page - 1 } as any, expiresAt },
        });
        return reply(input, buildPackageMenu(items, page - 1), true);
      }
      await prisma.ussdSession.update({
        where: { sessionId },
        data: { step: "CATEGORY", data: { categories } as any, expiresAt },
      });
      return reply(input, buildCategoryMenu(categories), true);
    }

    if (userData === "9" && (page + 1) * PAGE_SIZE < items.length) {
      await prisma.ussdSession.update({
        where: { sessionId },
        data: { step: "PACKAGE", data: { ...data, page: page + 1 } as any, expiresAt },
      });
      return reply(input, buildPackageMenu(items, page + 1), true);
    }

    const slice = items.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE);
    const pickIdx = parseInt(userData, 10) - 1;
    const picked = pickIdx >= 0 && pickIdx < slice.length ? slice[pickIdx] : null;
    if (!picked) {
      return reply(input, `Invalid choice.\n${buildPackageMenu(items, page)}`, true);
    }

    await prisma.ussdSession.update({
      where: { sessionId },
      data: {
        step: "RECIPIENT",
        data: {
          ...data,
          packageId: picked.packageId,
          displayLabel: picked.displayLabel,
          amountGHS: picked.priceGHS,
          gbAmount: picked.package.gbAmount,
        } as any,
        expiresAt,
      },
    });
    return reply(
      input,
      `Enter recipient number\n(or 1 for ${msisdn})\n0. Back`,
      true
    );
  }

  // Step: RECIPIENT (valid 10-digit Ghanaian numbers; checks MTN verification DB when platform toggle is ON)
  if (session.step === "RECIPIENT") {
    if (userData === "0") {
      const network = data.network!;
      const items = await getEnabledUssdPackagesByNetwork(network);
      await prisma.ussdSession.update({
        where: { sessionId },
        data: { step: "PACKAGE", data: { ...data, packageId: undefined } as any, expiresAt },
      });
      return reply(input, buildPackageMenu(items, data.page ?? 0), true);
    }

    const recipientPhone =
      userData === "1" ? msisdn : normalizeGhanaMsisdn(userData);

    if (!isValidGhanaPhone(recipientPhone)) {
      return reply(
        input,
        `Invalid number. Enter a 10-digit number\n(or 1 for ${msisdn})\n0. Back`,
        true
      );
    }

    if (data.network === "MTN") {
      const [verificationEnabled, accepted] = await Promise.all([
        isMtnVerificationEnabled(),
        isMtnNumberAccepted(recipientPhone),
      ]);

      if (!accepted) {
        await recordUnverifiedMtnNumber({
          number: recipientPhone,
          userId: settings.ownerUserId || null,
        }).catch((err) => {
          console.error("[USSD] Failed to record unverified MTN number:", err);
        });

        if (verificationEnabled) {
          await prisma.ussdSession.delete({ where: { sessionId } }).catch(() => undefined);
          return reply(input, "This number is unverified.", false);
        }
      }
    }

    const amountGHS = data.amountGHS ?? 0;
    await prisma.ussdSession.update({
      where: { sessionId },
      data: {
        step: "CONFIRM_MOMO",
        data: { ...data, recipientPhone } as any,
        expiresAt,
      },
    });

    return reply(
      input,
      `Pay GHS ${amountGHS.toFixed(2)}\n1. Pay with MoMo\n0. Cancel`,
      true
    );
  }

  // Step: CONFIRM_MOMO (MoMo only on dialing MSISDN — no different number option)
  if (session.step === "CONFIRM_MOMO") {
    if (userData === "0") {
      await prisma.ussdSession.delete({ where: { sessionId } }).catch(() => undefined);
      return reply(input, "Cancelled. Goodbye!", false);
    }

    if (userData !== "1") {
      const amountGHS = data.amountGHS ?? 0;
      return reply(
        input,
        `Invalid choice.\nPay GHS ${amountGHS.toFixed(2)}\n1. Pay with MoMo\n0. Cancel`,
        true
      );
    }

    if (!data.packageId || !data.network || !data.recipientPhone) {
      await prisma.ussdSession.delete({ where: { sessionId } }).catch(() => undefined);
      return reply(input, "Session expired. Please dial again.", false);
    }

    // Always read authoritative price from DB on the server
    const pkgPrice = await prisma.ussdPackagePrice.findUnique({
      where: { packageId: data.packageId },
      include: { package: true },
    });
    if (!pkgPrice || !pkgPrice.enabled || !pkgPrice.package.active || pkgPrice.priceGHS <= 0) {
      await prisma.ussdSession.delete({ where: { sessionId } }).catch(() => undefined);
      return reply(input, "This item is no longer available.", false);
    }

    // Check blocked numbers
    const { isPhoneNumberBlocked } = await import("./blocked-numbers");
    if (await isPhoneNumberBlocked(data.recipientPhone)) {
      await prisma.ussdSession.delete({ where: { sessionId } }).catch(() => undefined);
      return reply(input, "This number cannot receive orders right now.", false);
    }

    const { amountGHS, feeGHS, totalGHS } = calculateUssdTotal(
      pkgPrice.priceGHS,
      settings.feePercent
    );
    const payerPhone = msisdn;
    const payerProvider = detectPaystackMomoProvider(payerPhone);
    const reference = generateUssdReference();

    const ussdOrder = await prisma.ussdOrder.create({
      data: {
        reference,
        msisdn,
        payerPhone,
        payerProvider,
        recipientPhone: data.recipientPhone,
        network: pkgPrice.package.network,
        packageId: pkgPrice.packageId,
        displayLabel: pkgPrice.displayLabel,
        gbAmount: pkgPrice.package.gbAmount,
        amountGHS,
        feeGHS,
        totalGHS,
        paymentStatus: "PENDING",
      },
    });

    await prisma.ussdSession.delete({ where: { sessionId } }).catch(() => undefined);

    // Kick off Paystack MoMo PIN prompt immediately without blocking Nalo's response
    void launchPaystackMomoPrompt(ussdOrder.id);

    return reply(
      input,
      `Request received!\nRef: ${reference}\nApprove the MoMo prompt on ${payerPhone} to complete.`,
      false
    );
  }

  // Fallback
  await prisma.ussdSession.upsert({
    where: { sessionId },
    create: { sessionId, msisdn, step: "MAIN", data: {}, expiresAt },
    update: { msisdn, step: "MAIN", data: {}, expiresAt },
  });
  return reply(input, buildMainMenu(settings.welcomeText), true);
}

/**
 * Idempotently verifies and settles a paid USSD order from Paystack webhook.
 * Creates a real Order record (source: "USSD") and auto-dispatches to provider.
 */
export async function verifyAndSettleUssdOrder(
  reference: string
): Promise<{ settled: boolean; reason?: string; orderId?: number }> {
  const ussdOrder = await prisma.ussdOrder.findUnique({ where: { reference } });
  if (!ussdOrder) return { settled: false, reason: "ussd_order_not_found" };
  if (ussdOrder.paymentStatus === "PAID" && ussdOrder.orderId) {
    return { settled: false, reason: "already_settled", orderId: ussdOrder.orderId };
  }

  const verification = await verifyTransaction(reference);
  if (verification.status !== "success" || verification.currency !== PAYSTACK_CURRENCY) {
    return { settled: false, reason: `paystack_status_${verification.status}` };
  }

  const expectedPesewas = Math.round(ussdOrder.totalGHS * 100);
  if (verification.amount < expectedPesewas - 1) {
    return { settled: false, reason: "amount_mismatch" };
  }

  const settings = await getUssdSettings();
  let ownerUserId = settings.ownerUserId;
  if (ownerUserId) {
    const exists = await prisma.user.findUnique({
      where: { id: ownerUserId },
      select: { id: true },
    });
    if (!exists) ownerUserId = "";
  }
  if (!ownerUserId) {
    const admin = await prisma.user.findFirst({
      where: { role: "ADMIN", status: "ACTIVE" },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    ownerUserId = admin?.id || "";
  }
  if (!ownerUserId) {
    return { settled: false, reason: "no_owner_account" };
  }

  const createdOrder = await prisma.$transaction(async (tx) => {
    const claimed = await tx.ussdOrder.updateMany({
      where: { id: ussdOrder.id, paymentStatus: { not: "PAID" } },
      data: { paymentStatus: "PAID" },
    });
    if (claimed.count === 0) {
      return null;
    }

    const order = await tx.order.create({
      data: {
        userId: ownerUserId,
        phoneNumber: ussdOrder.recipientPhone,
        network: ussdOrder.network,
        packageId: ussdOrder.packageId,
        gbAmount: ussdOrder.gbAmount,
        amount: ussdOrder.amountGHS,
        status: "PENDING",
        source: "USSD",
        externalReference: ussdOrder.reference,
        isSandbox: false,
      },
    });

    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id,
        status: "PENDING",
        note: `Paid via USSD MoMo (${ussdOrder.reference}, charged GHS ${ussdOrder.totalGHS.toFixed(2)})`,
        changedBy: "USSD_PAYSTACK",
      },
    });

    await tx.ussdOrder.update({
      where: { id: ussdOrder.id },
      data: { orderId: order.id },
    });

    return order;
  });

  if (!createdOrder) {
    return { settled: false, reason: "concurrent_already_settled" };
  }

  // Trigger automatic provider dispatch asynchronously (same as storefront/API)
  try {
    const { dispatchOrder } = await import("./provider-apis/router");
    void dispatchOrder(createdOrder.id).catch((err: unknown) => {
      console.error(`[USSD Auto-Dispatch] Error dispatching order #${createdOrder.id}:`, err);
    });
  } catch (err) {
    console.error(`[USSD Auto-Dispatch] Failed to load router for order #${createdOrder.id}:`, err);
  }

  return { settled: true, orderId: createdOrder.id };
}

function scheduleUssdSettlementChecks(reference: string) {
  const delaysMs = [15_000, 35_000, 65_000, 120_000];
  let stopped = false;

  for (const delay of delaysMs) {
    const timer = setTimeout(async () => {
      if (stopped) return;
      try {
        const result = await verifyAndSettleUssdOrder(reference);
        if (result.settled || result.reason === "already_settled") {
          stopped = true;
        }
      } catch {
        // cron reconciliation will retry
      }
    }, delay);
    if (typeof (timer as any).unref === "function") {
      (timer as any).unref();
    }
  }
}

/**
 * Reconciles any PENDING USSD orders from the last `hours` against Paystack.
 * Ensures paid USSD orders are always settled into Orders even if the webhook
 * proxy does not forward USSD-* references.
 */
export async function reconcilePendingUssdOrders(hours = 24): Promise<{
  checked: number;
  settled: number;
  failed: number;
  errors: number;
}> {
  const since = new Date(Date.now() - hours * 60 * 60 * 1000);
  const staleCutoff = new Date(Date.now() - 10 * 60 * 1000);

  const pending = await prisma.ussdOrder.findMany({
    where: {
      paymentStatus: "PENDING",
      createdAt: { gte: since },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  let settled = 0;
  let failed = 0;
  let errors = 0;

  for (const row of pending) {
    try {
      const res = await verifyAndSettleUssdOrder(row.reference);
      if (res.settled) {
        settled++;
      } else if (
        (res.reason === "paystack_status_failed" || res.reason === "paystack_status_abandoned") &&
        row.createdAt < staleCutoff
      ) {
        await prisma.ussdOrder.update({
          where: { id: row.id },
          data: { paymentStatus: "FAILED" },
        });
        failed++;
      }
    } catch {
      errors++;
    }
  }

  return { checked: pending.length, settled, failed, errors };
}

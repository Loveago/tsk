import { createHmac, timingSafeEqual } from "crypto";
import { prisma } from "@/lib/prisma";
import { getSetting } from "@/lib/orders";

/**
 * Paystack payment gateway client (Ghana: GHS, pesewas).
 * Used for instant wallet top-ups — see /api/billing/paystack/*.
 * Docs: https://paystack.com/docs/api/
 */

const PAYSTACK_BASE = "https://api.paystack.co";
export const PAYSTACK_CURRENCY = "GHS";
export const PAYSTACK_MIN_AMOUNT = 1; // GHS
export const PAYSTACK_MAX_AMOUNT = 5000; // GHS
export const PAYSTACK_FEE_PERCENT = 0.02; // 2% gateway processing fee

/**
 * Calculates the 2% Paystack processing fee and total payable.
 */
export function calculatePaystackFee(amountGhs: number): {
  feeGhs: number;
  totalGhs: number;
  feePesewas: number;
  totalPesewas: number;
  basePesewas: number;
} {
  const basePesewas = Math.round(amountGhs * 100);
  const feePesewas = Math.round(basePesewas * PAYSTACK_FEE_PERCENT);
  const totalPesewas = basePesewas + feePesewas;
  return {
    feeGhs: feePesewas / 100,
    totalGhs: totalPesewas / 100,
    feePesewas,
    totalPesewas,
    basePesewas,
  };
}

export async function getPaystackSecretKey(): Promise<string | null> {
  const dbKey = (await getSetting("paystack_secret_key")).trim();
  if (dbKey) return dbKey;
  const key = process.env.PAYSTACK_SECRET_KEY?.trim();
  return key ? key : null;
}

export async function isPaystackConfigured(): Promise<boolean> {
  return (await getPaystackSecretKey()) !== null;
}

export async function isPaystackAutoRefundEnabled(): Promise<boolean> {
  const row = await prisma.systemSetting.findUnique({
    where: { key: "paystack_auto_refund_enabled" },
    select: { value: true },
  });
  return row?.value?.trim().toLowerCase() === "true";
}

async function paystackRequest<T>(
  method: "GET" | "POST",
  path: string,
  body?: unknown
): Promise<T> {
  const secret = await getPaystackSecretKey();
  if (!secret) throw new Error("Paystack is not configured (missing PAYSTACK_SECRET_KEY)");

  const res = await fetch(`${PAYSTACK_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });

  const json = (await res.json().catch(() => null)) as
    | { status: boolean; message?: string; data?: T }
    | null;

  if (!res.ok || !json?.status || json.data === undefined) {
    throw new Error(json?.message ?? `Paystack request failed (${res.status})`);
  }
  return json.data;
}

export interface PaystackAuthorization {
  authorization_url: string;
  access_code: string;
  reference: string;
}

export async function initializeTransaction(input: {
  email: string;
  amountPesewas: number;
  reference: string;
  callbackUrl: string;
  metadata?: Record<string, unknown>;
}): Promise<PaystackAuthorization> {
  return paystackRequest<PaystackAuthorization>("POST", "/transaction/initialize", {
    email: input.email,
    amount: input.amountPesewas,
    currency: PAYSTACK_CURRENCY,
    reference: input.reference,
    callback_url: input.callbackUrl,
    metadata: input.metadata,
  });
}

export interface PaystackMomoChargeResult {
  status: string; // send_otp | pay_offline | pending | success | failed ...
  reference: string;
  display_text?: string;
  message?: string;
}

/**
 * Initiates a direct Mobile Money prompt via Paystack's POST /charge API.
 * Used for USSD checkout so the customer receives a MoMo PIN prompt on their phone.
 */
export async function chargeMobileMoney(input: {
  email: string;
  amountPesewas: number;
  reference: string;
  phone: string; // 10-digit Ghanaian format 0XXXXXXXXX
  provider: "mtn" | "vod" | "atl";
  metadata?: Record<string, unknown>;
}): Promise<PaystackMomoChargeResult> {
  return paystackRequest<PaystackMomoChargeResult>("POST", "/charge", {
    email: input.email,
    amount: input.amountPesewas,
    currency: PAYSTACK_CURRENCY,
    reference: input.reference,
    mobile_money: {
      phone: input.phone,
      provider: input.provider,
    },
    metadata: input.metadata,
  });
}

export interface PaystackVerification {
  status: string; // success | failed | abandoned | ongoing ...
  reference: string;
  amount: number; // pesewas
  currency: string;
  channel?: string;
  paidAt?: string;
  gateway_response?: string;
}

export async function verifyTransaction(reference: string): Promise<PaystackVerification> {
  return paystackRequest<PaystackVerification>(
    "GET",
    `/transaction/verify/${encodeURIComponent(reference)}`
  );
}

export async function listRecentSuccessfulTransactions(
  perPage = 100
): Promise<PaystackVerification[]> {
  return paystackRequest<PaystackVerification[]>(
    "GET",
    `/transaction?status=success&perPage=${Math.min(100, Math.max(1, perPage))}`
  );
}

/**
 * Webhook authenticity: HMAC SHA512 of the raw request body with the secret
 * key, compared (timing-safe) against the x-paystack-signature header.
 */
export async function verifyWebhookSignature(rawBody: string, signature: string | null): Promise<boolean> {
  const secret = await getPaystackSecretKey();
  if (!secret || !signature) return false;
  const expected = createHmac("sha512", secret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Atomically settle a Paystack top-up: PENDING -> APPROVED + balance credit.
 * The status guard inside the transaction makes this idempotent — the webhook
 * and the redirect callback may both fire, or either may fire twice.
 */
export async function settlePaystackTopup(
  walletTransactionId: string,
  providerReference?: string,
  channel?: string
): Promise<{ ok: boolean; alreadySettled: boolean }> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.walletTransaction.findUnique({
      where: { id: walletTransactionId },
    });
    if (!existing) return { ok: false, alreadySettled: false };
    if (existing.status === "APPROVED") return { ok: true, alreadySettled: true };
    if (existing.status !== "PENDING") return { ok: false, alreadySettled: false };

    const updateData: { status: string; note: string; reference?: string } = {
      status: "APPROVED",
      note: `Paystack instant top-up${channel ? ` (${channel})` : ""}`,
    };
    if (providerReference) {
      updateData.reference = providerReference;
    }

    const result = await tx.walletTransaction.updateMany({
      where: { id: walletTransactionId, status: "PENDING" },
      data: updateData,
    });
    if (result.count === 0) return { ok: true, alreadySettled: true };

    await tx.user.update({
      where: { id: existing.userId },
      data: { balance: { increment: existing.amount } },
    });
    return { ok: true, alreadySettled: false };
  });
}

export interface VerifyAndSettleResult {
  settled: boolean;
  alreadySettled: boolean;
  status?: string;
  channel?: string;
  reason?: string;
  transactionId?: string;
  amount?: number;
}

/**
 * Verifies with Paystack API and automatically settles a pending top-up.
 * Idempotent, safe to call from webhooks, callbacks, pollers, or user endpoints.
 */
export async function verifyAndSettlePaystackTopup(
  identifier: { id?: string; reference?: string } | string
): Promise<VerifyAndSettleResult> {
  const refOrId = typeof identifier === "string" ? identifier.trim() : "";
  const id = typeof identifier === "object" ? identifier.id?.trim() : undefined;
  const reference = typeof identifier === "object" ? identifier.reference?.trim() : undefined;

  const orConditions: Array<{ id?: string; reference?: string }> = [];
  if (id) orConditions.push({ id });
  if (reference) orConditions.push({ reference });
  if (refOrId) {
    orConditions.push({ id: refOrId }, { reference: refOrId });
  }

  if (orConditions.length === 0) {
    return { settled: false, alreadySettled: false, reason: "No identifier provided" };
  }

  const tx = await prisma.walletTransaction.findFirst({
    where: { OR: orConditions },
  });

  if (!tx) {
    return { settled: false, alreadySettled: false, reason: "Transaction not found" };
  }

  if (tx.type !== "TOPUP") {
    return { settled: false, alreadySettled: false, reason: "Not a top-up transaction", transactionId: tx.id };
  }

  if (tx.status === "APPROVED") {
    return { settled: true, alreadySettled: true, transactionId: tx.id, amount: tx.amount };
  }

  if (tx.status !== "PENDING") {
    return { settled: false, alreadySettled: false, reason: `Transaction is ${tx.status}`, transactionId: tx.id };
  }

  const lookupRef = tx.reference || reference || (refOrId.startsWith("PSK-") ? refOrId : null);
  if (!lookupRef) {
    return { settled: false, alreadySettled: false, reason: "Missing Paystack reference", transactionId: tx.id };
  }

  let verification: PaystackVerification;
  try {
    verification = await verifyTransaction(lookupRef);
  } catch (err) {
    return {
      settled: false,
      alreadySettled: false,
      reason: err instanceof Error ? err.message : "Paystack verification failed",
      transactionId: tx.id,
    };
  }

  const depositPesewas = Math.round(tx.amount * 100);
  const feePesewas = Math.round(depositPesewas * PAYSTACK_FEE_PERCENT);
  const chargedWithFeePesewas = depositPesewas + feePesewas;

  const isAmountValid =
    verification.amount === chargedWithFeePesewas ||
    verification.amount === depositPesewas;

  if (
    verification.status === "success" &&
    verification.currency === PAYSTACK_CURRENCY &&
    isAmountValid
  ) {
    const result = await settlePaystackTopup(tx.id, lookupRef, verification.channel);
    return {
      settled: result.ok,
      alreadySettled: result.alreadySettled,
      status: verification.status,
      channel: verification.channel,
      transactionId: tx.id,
      amount: tx.amount,
    };
  }

  return {
    settled: false,
    alreadySettled: false,
    status: verification.status,
    reason: `Verification mismatch: status=${verification.status}, amount=${verification.amount} (expected ${chargedWithFeePesewas} or ${depositPesewas})`,
    transactionId: tx.id,
  };
}

/**
 * Automatically reconcile recent pending Paystack top-ups.
 * Safe to call from background pollers, cron jobs, or API endpoints.
 */
export async function reconcilePendingPaystackTopups(limit = 10): Promise<{
  checked: number;
  settled: number;
}> {
  if (!(await isPaystackConfigured())) {
    return { checked: 0, settled: 0 };
  }

  // Look for pending Paystack top-ups created in the last 24 hours
  const pendingTxs = await prisma.walletTransaction.findMany({
    where: {
      type: "TOPUP",
      status: "PENDING",
      reference: { startsWith: "PSK-" },
      createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
    },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  let settledCount = 0;
  for (const tx of pendingTxs) {
    try {
      const res = await verifyAndSettlePaystackTopup(tx.id);
      if (res.settled && !res.alreadySettled) {
        settledCount++;
      }
    } catch (err) {
      console.error(`Paystack auto-reconcile error for tx ${tx.id}:`, err);
    }
  }

  return { checked: pendingTxs.length, settled: settledCount };
}

// ---------------------------------------------------------------------------
// Paystack Mobile Money Payouts / Transfers (Ghana GHS)
// ---------------------------------------------------------------------------

/**
 * Returns the Paystack bank code for Ghana mobile money networks:
 * - MTN Mobile Money: "MTN"
 * - Telecel Cash (Vodafone): "VOD"
 * - AirtelTigo Money: "ATL"
 */
export function getPaystackMomoBankCode(network: string): string {
  const norm = network.toUpperCase().trim();
  if (norm === "MTN") return "MTN";
  if (norm === "TELECEL" || norm === "VODAFONE") return "VOD";
  if (norm === "AIRTELTIGO" || norm === "AT") return "ATL";
  throw new Error(`Unsupported network for Paystack mobile money: ${network}`);
}

export interface PaystackResolvedAccount {
  account_number: string;
  account_name: string;
  bank_id?: number;
}

/**
 * Resolves a Ghanaian Mobile Money number against the telco via Paystack
 * to obtain the registered legal account name.
 */
export async function resolveMobileMoneyAccount(
  accountNumber: string,
  network: string
): Promise<PaystackResolvedAccount> {
  const bankCode = getPaystackMomoBankCode(network);
  const cleanNumber = accountNumber.replace(/\D/g, "");
  const normalized =
    cleanNumber.startsWith("233") && cleanNumber.length === 12
      ? "0" + cleanNumber.slice(3)
      : cleanNumber;

  if (normalized.length !== 10 || !normalized.startsWith("0")) {
    throw new Error("Invalid mobile money number: must be a 10-digit number starting with 0");
  }

  return paystackRequest<PaystackResolvedAccount>(
    "GET",
    `/bank/resolve?account_number=${encodeURIComponent(normalized)}&bank_code=${encodeURIComponent(bankCode)}`
  );
}

export interface PaystackTransferRecipient {
  active: boolean;
  recipient_code: string;
  name: string;
  type: string;
  details?: {
    account_number: string;
    account_name: string;
    bank_code: string;
    bank_name: string;
  };
}

/**
 * Creates a Paystack Transfer Recipient for Mobile Money.
 */
export async function createTransferRecipient(input: {
  name: string;
  accountNumber: string;
  network: string;
  description?: string;
}): Promise<PaystackTransferRecipient> {
  const bankCode = getPaystackMomoBankCode(input.network);
  const cleanNumber = input.accountNumber.replace(/\D/g, "");
  const normalized =
    cleanNumber.startsWith("233") && cleanNumber.length === 12
      ? "0" + cleanNumber.slice(3)
      : cleanNumber;

  return paystackRequest<PaystackTransferRecipient>("POST", "/transferrecipient", {
    type: "mobile_money",
    name: input.name,
    account_number: normalized,
    bank_code: bankCode,
    currency: PAYSTACK_CURRENCY,
    description: input.description || "Storefront withdrawal",
  });
}

export interface PaystackTransferResult {
  reference: string;
  amount: number;
  currency: string;
  source: string;
  status: string; // "success" | "pending" | "failed" | "otp"
  transfer_code: string;
  id: number;
  reason?: string;
}

/**
 * Initiates a Paystack transfer from available GHS balance to a Mobile Money recipient.
 */
export async function initiateTransfer(input: {
  amountPesewas: number;
  recipientCode: string;
  reference: string;
  reason?: string;
}): Promise<PaystackTransferResult> {
  return paystackRequest<PaystackTransferResult>("POST", "/transfer", {
    source: "balance",
    amount: input.amountPesewas,
    recipient: input.recipientCode,
    reference: input.reference,
    reason: input.reason || "Storefront withdrawal",
    currency: PAYSTACK_CURRENCY,
  });
}

export interface PaystackBalanceItem {
  currency: string;
  balance: number; // pesewas
}

/**
 * Fetches available Paystack balances (including transfers balance).
 */
export async function fetchPaystackBalance(): Promise<PaystackBalanceItem[]> {
  return paystackRequest<PaystackBalanceItem[]>("GET", "/balance");
}

/**
 * Dispatches a complete Mobile Money payout through Paystack:
 * 1. Creates a transfer recipient
 * 2. Initiates transfer from balance
 */
export async function executePaystackWithdrawalPayout(input: {
  amountPesewas: number;
  momoNumber: string;
  accountName: string;
  network: string;
  reference: string;
  reason?: string;
}): Promise<{
  success: boolean;
  status: string;
  transferCode?: string;
  recipientCode?: string;
  error?: string;
}> {
  try {
    const recipient = await createTransferRecipient({
      name: input.accountName,
      accountNumber: input.momoNumber,
      network: input.network,
      description: `Storefront payout ${input.reference}`,
    });

    const transfer = await initiateTransfer({
      amountPesewas: input.amountPesewas,
      recipientCode: recipient.recipient_code,
      reference: input.reference,
      reason: input.reason || `Storefront withdrawal ${input.reference}`,
    });

    return {
      success: transfer.status === "success" || transfer.status === "pending",
      status: transfer.status,
      transferCode: transfer.transfer_code,
      recipientCode: recipient.recipient_code,
    };
  } catch (err: any) {
    return {
      success: false,
      status: "failed",
      error: err?.message || "Paystack transfer failed",
    };
  }
}

// ---------------------------------------------------------------------------
// Paystack Refunds (Storefront Customer Refunds)
// ---------------------------------------------------------------------------

export interface PaystackRefundResult {
  id: number;
  status: string; // "pending" | "processing" | "processed" | "failed" | "needs-attention"
  amount: number; // pesewas
  currency: string;
  transaction?: number | { id: number; reference: string; amount: number };
  customer_note?: string;
  merchant_note?: string;
}

/**
 * Initiates a Paystack refund for a settled transaction.
 * amountPesewas is optional; when provided, Paystack refunds that exact amount in pesewas.
 */
export async function createPaystackRefund(input: {
  transaction: string;
  amountPesewas?: number;
  customerNote?: string;
  merchantNote?: string;
}): Promise<PaystackRefundResult> {
  const body: Record<string, unknown> = {
    transaction: input.transaction,
    currency: PAYSTACK_CURRENCY,
  };
  if (input.amountPesewas !== undefined && input.amountPesewas > 0) {
    body.amount = Math.round(input.amountPesewas);
  }
  if (input.customerNote) {
    body.customer_note = input.customerNote;
  }
  if (input.merchantNote) {
    body.merchant_note = input.merchantNote;
  }
  return paystackRequest<PaystackRefundResult>("POST", "/refund", body);
}

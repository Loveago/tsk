import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { verifyTransaction, PAYSTACK_CURRENCY } from "@/lib/paystack";

export type ResultsCheckerPackageKey = "BECE" | "WASSCE" | "BOTH";

export interface ResultsCheckerPackage {
  key: ResultsCheckerPackageKey;
  title: string;
  subtitle: string;
  priceGhs: number;
  items: string[];
  badge?: string;
}

export const RESULTS_CHECKER_PACKAGES: ResultsCheckerPackage[] = [
  {
    key: "BECE",
    title: "BECE Results Checker",
    subtitle: "Basic Education Certificate Examination",
    priceGhs: 10,
    items: ["1 BECE checker order", "Instant payment receipt"],
  },
  {
    key: "WASSCE",
    title: "WASSCE Results Checker",
    subtitle: "West African Senior School Certificate Examination",
    priceGhs: 20,
    items: ["1 WASSCE checker order", "Instant payment receipt"],
  },
  {
    key: "BOTH",
    title: "BECE + WASSCE Bundle",
    subtitle: "Both examination checkers in one checkout",
    priceGhs: 30,
    items: ["1 BECE checker order", "1 WASSCE checker order", "Single combined receipt"],
    badge: "Both exams",
  },
];

export const RESULTS_CHECKER_MAP: Record<ResultsCheckerPackageKey, ResultsCheckerPackage> = {
  BECE: RESULTS_CHECKER_PACKAGES[0],
  WASSCE: RESULTS_CHECKER_PACKAGES[1],
  BOTH: RESULTS_CHECKER_PACKAGES[2],
};

export function isResultsCheckerReference(ref: string): boolean {
  return ref.startsWith("RES-");
}

export function generateResultsReference(): string {
  const token = randomBytes(4).toString("hex").toUpperCase();
  const ts = Date.now().toString(36).toUpperCase().slice(-4);
  return `RES-${ts}-${token}`;
}

export function normalizeGhanaPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (/^0[235][0-9]{8}$/.test(digits)) {
    return digits;
  }
  if (/^233[235][0-9]{8}$/.test(digits)) {
    return `0${digits.slice(3)}`;
  }
  if (/^[235][0-9]{8}$/.test(digits)) {
    return `0${digits}`;
  }
  return null;
}

export function formatResultsReceipt(order: {
  id: string;
  reference: string;
  packageType: string;
  packageLabel: string;
  phoneNumber: string;
  amount: number;
  status: string;
  paymentChannel: string | null;
  gatewayResponse: string | null;
  paidAt: Date | null;
  createdAt: Date;
}) {
  return {
    id: order.id,
    reference: order.reference,
    packageType: order.packageType,
    packageLabel: order.packageLabel,
    phoneNumber: order.phoneNumber,
    amount: order.amount,
    status: order.status,
    paymentChannel: order.paymentChannel,
    gatewayResponse: order.gatewayResponse,
    paidAt: order.paidAt ? order.paidAt.toISOString() : null,
    createdAt: order.createdAt.toISOString(),
  };
}

/**
 * Idempotently verifies a Paystack transaction for a results checker order
 * and marks the order PAID or FAILED.
 */
export async function verifyAndSettleResultsOrder(reference: string): Promise<{
  order: ReturnType<typeof formatResultsReceipt> | null;
  settled: boolean;
  reason?: string;
}> {
  const existing = await prisma.resultsCheckerOrder.findUnique({
    where: { reference },
  });

  if (!existing) {
    return { order: null, settled: false, reason: "order_not_found" };
  }

  if (existing.status === "PAID") {
    return { order: formatResultsReceipt(existing), settled: true, reason: "already_paid" };
  }

  try {
    const verification = await verifyTransaction(reference);
    const expectedPesewas = Math.round(existing.amount * 100);

    if (
      verification.status === "success" &&
      verification.currency === PAYSTACK_CURRENCY &&
      verification.amount >= expectedPesewas
    ) {
      const updated = await prisma.resultsCheckerOrder.update({
        where: { id: existing.id },
        data: {
          status: "PAID",
          paymentChannel: verification.channel || null,
          gatewayResponse: verification.gateway_response || "Approved",
          paidAt: verification.paidAt ? new Date(verification.paidAt) : new Date(),
        },
      });
      return { order: formatResultsReceipt(updated), settled: true };
    }

    if (verification.status === "failed" || verification.status === "abandoned") {
      const updated = await prisma.resultsCheckerOrder.update({
        where: { id: existing.id },
        data: {
          status: "FAILED",
          gatewayResponse: verification.gateway_response || verification.status,
        },
      });
      return { order: formatResultsReceipt(updated), settled: false, reason: verification.status };
    }

    return { order: formatResultsReceipt(existing), settled: false, reason: verification.status };
  } catch (err) {
    console.error("[verifyAndSettleResultsOrder]", reference, err);
    return { order: formatResultsReceipt(existing), settled: false, reason: "verification_error" };
  }
}

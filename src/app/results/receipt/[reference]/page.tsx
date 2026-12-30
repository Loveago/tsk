"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  CheckCircle2,
  Clock,
  XCircle,
  Printer,
  Copy,
  Check,
  ShieldCheck,
  ArrowLeft,
  RefreshCw,
} from "lucide-react";

interface ReceiptOrder {
  id: string;
  reference: string;
  packageType: string;
  packageLabel: string;
  phoneNumber: string;
  amount: number;
  status: "PENDING" | "PAID" | "FAILED" | string;
  paymentChannel: string | null;
  gatewayResponse: string | null;
  paidAt: string | null;
  createdAt: string;
}

function formatGhs(amount: number) {
  return `GHS ${amount.toFixed(2)}`;
}

function formatDate(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-GH", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatChannel(channel: string | null) {
  if (!channel) return "Paystack";
  if (channel === "mobile_money") return "Mobile Money";
  if (channel === "card") return "Debit / Credit Card";
  return channel.replace(/_/g, " ");
}

export default function ResultsReceiptPage() {
  const params = useParams<{ reference: string }>();
  const reference = String(params?.reference || "").toUpperCase();

  const [order, setOrder] = React.useState<ReceiptOrder | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [isResultsHost, setIsResultsHost] = React.useState(false);

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      setIsResultsHost(window.location.hostname.toLowerCase().includes("results."));
    }
  }, []);

  const homeHref = isResultsHost ? "/" : "/results";

  const fetchReceipt = React.useCallback(async (showSpinner = false) => {
    if (!reference) return;
    if (showSpinner) setLoading(true);
    try {
      const res = await fetch(
        `/api/results/verify?reference=${encodeURIComponent(reference)}`,
        { cache: "no-store" }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Receipt could not be found.");
        setOrder(null);
        return;
      }
      setError(null);
      setOrder(json.order);
    } catch {
      setError("Unable to verify payment status right now.");
    } finally {
      setLoading(false);
    }
  }, [reference]);

  React.useEffect(() => {
    fetchReceipt(true);
  }, [fetchReceipt]);

  // Poll gently while payment is still pending
  React.useEffect(() => {
    if (!order || order.status !== "PENDING") return;
    const timer = setInterval(() => {
      fetchReceipt(false);
    }, 4000);
    return () => clearInterval(timer);
  }, [order, fetchReceipt]);

  async function handleCopyRef() {
    if (!order) return;
    try {
      await navigator.clipboard.writeText(order.reference);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header (hidden on print) */}
      <header className="border-b border-[#E5E7EB] bg-white print:hidden">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-4 sm:px-6">
          <Link
            href={homeHref}
            className="inline-flex items-center gap-2 text-sm font-medium text-[#0F2942] hover:text-[#0B6B53]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to checkout</span>
          </Link>
          <div className="flex items-center gap-2 text-xs font-medium text-[#4B5563]">
            <ShieldCheck className="h-4 w-4 text-[#0B6B53]" aria-hidden="true" />
            <span>Results Checker</span>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-10 sm:px-6 print:max-w-none print:py-0">
        {loading ? (
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-10 text-center">
            <RefreshCw className="mx-auto h-6 w-6 animate-spin text-[#0F2942]" aria-hidden="true" />
            <p className="mt-3 text-sm font-medium text-[#0F2942]">
              Confirming payment receipt
            </p>
            <p className="mt-1 text-xs text-[#6B7280]">{reference}</p>
          </div>
        ) : error || !order ? (
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-10 text-center">
            <XCircle className="mx-auto h-8 w-8 text-red-600" aria-hidden="true" />
            <h1 className="mt-3 text-lg font-semibold text-[#0F2942]">Receipt not found</h1>
            <p className="mt-1.5 text-sm text-[#4B5563]">
              {error || "We could not locate a payment for this reference."}
            </p>
            <Link
              href={homeHref}
              className="mt-6 inline-flex h-11 items-center justify-center rounded-lg bg-[#0F2942] px-5 text-sm font-semibold text-white hover:bg-[#0B6B53]"
            >
              Return to checkout
            </Link>
          </div>
        ) : (
          <article className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-[0_8px_28px_rgba(15,41,66,0.06)] print:rounded-none print:border-0 print:shadow-none">
            {/* Top navy bar */}
            <div className="bg-[#0F2942] px-6 py-6 text-white sm:px-8">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-white/75">Payment Receipt</p>
                  <h1 className="mt-1 text-xl font-bold tracking-tight">
                    Results Checker
                  </h1>
                </div>

                {order.status === "PAID" ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0B6B53] px-3 py-1 text-xs font-semibold text-white">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Paid
                  </span>
                ) : order.status === "FAILED" ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-3 py-1 text-xs font-semibold text-white">
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    Failed
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#B45309] px-3 py-1 text-xs font-semibold text-white">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    Pending confirmation
                  </span>
                )}
              </div>

              <div className="mt-6 flex items-baseline justify-between border-t border-white/15 pt-4">
                <span className="text-sm text-white/80">Amount</span>
                <span className="text-3xl font-bold tabular-nums">
                  {formatGhs(order.amount)}
                </span>
              </div>
            </div>

            {/* Receipt details */}
            <div className="px-6 py-6 sm:px-8">
              {order.status === "PENDING" && (
                <div className="mb-5 flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-[#92400E] print:hidden">
                  <span>
                    Waiting for Paystack confirmation. This page updates automatically.
                  </span>
                  <button
                    type="button"
                    onClick={() => fetchReceipt(false)}
                    className="shrink-0 font-semibold underline hover:no-underline"
                  >
                    Refresh
                  </button>
                </div>
              )}

              <dl className="divide-y divide-[#E5E7EB] text-sm">
                <div className="flex items-center justify-between gap-4 py-3.5">
                  <dt className="text-[#6B7280]">Receipt reference</dt>
                  <dd className="flex items-center gap-2 font-semibold tabular-nums text-[#0F2942]">
                    <span>{order.reference}</span>
                    <button
                      type="button"
                      onClick={handleCopyRef}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#E5E7EB] text-[#4B5563] hover:bg-[#F7F8FA] print:hidden"
                      aria-label="Copy receipt reference"
                    >
                      {copied ? (
                        <Check className="h-3.5 w-3.5 text-[#0B6B53]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </dd>
                </div>

                <div className="flex items-center justify-between gap-4 py-3.5">
                  <dt className="text-[#6B7280]">Item</dt>
                  <dd className="text-right font-medium text-[#0F2942]">
                    {order.packageLabel}
                  </dd>
                </div>

                <div className="flex items-center justify-between gap-4 py-3.5">
                  <dt className="text-[#6B7280]">Phone number</dt>
                  <dd className="font-medium tabular-nums text-[#0F2942]">
                    {order.phoneNumber}
                  </dd>
                </div>

                <div className="flex items-center justify-between gap-4 py-3.5">
                  <dt className="text-[#6B7280]">Payment method</dt>
                  <dd className="font-medium capitalize text-[#0F2942]">
                    {formatChannel(order.paymentChannel)}
                  </dd>
                </div>

                <div className="flex items-center justify-between gap-4 py-3.5">
                  <dt className="text-[#6B7280]">Date</dt>
                  <dd className="font-medium tabular-nums text-[#0F2942]">
                    {formatDate(order.paidAt || order.createdAt)}
                  </dd>
                </div>

                <div className="flex items-center justify-between gap-4 py-3.5">
                  <dt className="text-[#6B7280]">Status</dt>
                  <dd
                    className={`font-semibold ${
                      order.status === "PAID"
                        ? "text-[#0B6B53]"
                        : order.status === "FAILED"
                        ? "text-red-600"
                        : "text-[#B45309]"
                    }`}
                  >
                    {order.status === "PAID"
                      ? "Payment confirmed"
                      : order.status === "FAILED"
                      ? "Payment not completed"
                      : "Pending"}
                  </dd>
                </div>
              </dl>

              {order.status === "PAID" && (
                <div className="mt-6 rounded-lg border border-[#D1FAE5] bg-[#ECFDF5] px-4 py-3.5 text-sm text-[#065F46]">
                  Your order has been received for{" "}
                  <strong className="tabular-nums">{order.phoneNumber}</strong>. Keep
                  this receipt reference (<strong>{order.reference}</strong>) for your
                  records.
                </div>
              )}

              {/* Actions (hidden on print) */}
              <div className="mt-6 flex flex-col gap-2.5 sm:flex-row print:hidden">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-[#0F2942] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#0B6B53] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F2942] focus-visible:ring-offset-2"
                >
                  <Printer className="h-4 w-4" aria-hidden="true" />
                  <span>Print or save receipt</span>
                </button>
                <Link
                  href={homeHref}
                  className="inline-flex h-11 flex-1 items-center justify-center rounded-lg border border-[#D1D5DB] bg-white px-4 text-sm font-semibold text-[#0F2942] transition-colors hover:bg-[#F7F8FA]"
                >
                  Buy another checker
                </Link>
              </div>
            </div>
          </article>
        )}
      </main>
    </div>
  );
}

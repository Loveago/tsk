"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShieldCheck,
  Check,
  Lock,
  Loader2,
  FileText,
  Phone,
  Search,
  AlertCircle,
} from "lucide-react";

type PackageKey = "BECE" | "WASSCE" | "BOTH";

interface PackageOption {
  key: PackageKey;
  title: string;
  subtitle: string;
  priceGhs: number;
  detail: string;
  tag?: string;
}

const PACKAGES: PackageOption[] = [
  {
    key: "BECE",
    title: "BECE Results Checker",
    subtitle: "Basic Education Certificate Examination",
    priceGhs: 10,
    detail: "Single BECE checker order with instant payment receipt.",
  },
  {
    key: "WASSCE",
    title: "WASSCE Results Checker",
    subtitle: "West African Senior School Certificate Examination",
    priceGhs: 20,
    detail: "Single WASSCE checker order with instant payment receipt.",
  },
  {
    key: "BOTH",
    title: "BECE + WASSCE Bundle",
    subtitle: "Both exam checkers in one payment",
    priceGhs: 30,
    detail: "One BECE and one WASSCE checker on a single receipt.",
    tag: "Combined",
  },
];

function formatGhs(amount: number) {
  return `GHS ${amount.toFixed(2)}`;
}

export default function ResultsCheckerPage() {
  const router = useRouter();
  const [selectedKey, setSelectedKey] = React.useState<PackageKey>("WASSCE");
  const [phoneNumber, setPhoneNumber] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [lookupQuery, setLookupQuery] = React.useState("");
  const [lookupLoading, setLookupLoading] = React.useState(false);
  const [lookupError, setLookupError] = React.useState<string | null>(null);
  const [lookupResults, setLookupResults] = React.useState<
    Array<{
      reference: string;
      packageLabel: string;
      amount: number;
      status: string;
      createdAt: string;
    }>
  >([]);

  const [isResultsHost, setIsResultsHost] = React.useState(false);
  React.useEffect(() => {
    if (typeof window !== "undefined") {
      setIsResultsHost(window.location.hostname.toLowerCase().includes("results."));
    }
  }, []);

  const selectedPkg = PACKAGES.find((p) => p.key === selectedKey) || PACKAGES[1];
  const receiptHref = (ref: string) =>
    isResultsHost ? `/receipt/${ref}` : `/results/receipt/${ref}`;

  async function handlePay(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const digits = phoneNumber.replace(/\D/g, "");
    if (!/^(0[235][0-9]{8}|233[235][0-9]{8}|[235][0-9]{8})$/.test(digits)) {
      setError("Enter a valid 10-digit Ghana phone number, for example 0241234567.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/results/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          packageType: selectedKey,
          phoneNumber: phoneNumber.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.authorizationUrl) {
        setError(json.error || "Unable to start payment. Please try again.");
        setSubmitting(false);
        return;
      }

      window.location.href = json.authorizationUrl;
    } catch {
      setError("Network error while connecting to payment gateway. Please try again.");
      setSubmitting(false);
    }
  }

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    setLookupError(null);
    setLookupResults([]);
    const q = lookupQuery.trim();
    if (!q) {
      setLookupError("Enter your receipt reference or phone number.");
      return;
    }

    setLookupLoading(true);
    try {
      const res = await fetch("/api/results/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLookupError(json.error || "No receipt found.");
        return;
      }
      const list = Array.isArray(json.orders) ? json.orders : [];
      if (list.length === 1 && q.toUpperCase().startsWith("RES-")) {
        router.push(receiptHref(list[0].reference));
        return;
      }
      setLookupResults(list);
    } catch {
      setLookupError("Unable to look up your receipt right now.");
    } finally {
      setLookupLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      {/* Minimal top header */}
      <header className="border-b border-[#E5E7EB] bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F2942] text-white">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="leading-tight">
              <span className="block text-[15px] font-semibold tracking-tight text-[#0F2942]">
                Results Checker
              </span>
              <span className="block text-xs text-[#4B5563]">
                BECE &amp; WASSCE Orders
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 rounded-full bg-[#ECFDF5] px-3 py-1.5 text-xs font-medium text-[#0B6B53]">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Secured by Paystack</span>
          </div>
        </div>
      </header>

      {/* Main checkout layout */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
        <div className="mb-8 max-w-2xl">
          <h1 className="text-[clamp(1.75rem,3.6vw,2.5rem)] font-bold leading-[1.15] tracking-tight text-[#0F2942]">
            Buy your exam results checker
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-[#4B5563] sm:text-base">
            Select BECE, WASSCE, or both together. Enter the phone number to receive
            your checker, complete payment, and keep your official receipt.
          </p>
        </div>

        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-10">
          {/* Left: Package selection */}
          <fieldset className="space-y-3.5 lg:col-span-7">
            <legend className="mb-3 text-sm font-semibold text-[#0F2942]">
              Choose checker type
            </legend>

            {PACKAGES.map((pkg) => {
              const isSelected = selectedKey === pkg.key;
              return (
                <label
                  key={pkg.key}
                  className={`flex min-h-[88px] cursor-pointer items-start justify-between gap-4 rounded-xl border bg-white p-5 transition-colors focus-within:ring-2 focus-within:ring-[#0F2942] focus-within:ring-offset-2 ${
                    isSelected
                      ? "border-[#0F2942] bg-[#F0F4F8]/60 shadow-[0_1px_2px_rgba(15,41,66,0.06)]"
                      : "border-[#E5E7EB] hover:border-[#9CA3AF]"
                  }`}
                >
                  <input
                    type="radio"
                    name="checkerPackage"
                    value={pkg.key}
                    checked={isSelected}
                    onChange={() => {
                      setSelectedKey(pkg.key);
                      if (error) setError(null);
                    }}
                    className="sr-only"
                  />

                  <div className="flex items-start gap-3.5">
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                        isSelected
                          ? "border-[#0F2942] bg-[#0F2942] text-white"
                          : "border-[#9CA3AF] bg-white"
                      }`}
                    >
                      {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                    </span>

                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[15px] font-semibold text-[#0F2942]">
                          {pkg.title}
                        </span>
                        {pkg.tag && (
                          <span className="rounded-md bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-semibold text-[#B45309]">
                            {pkg.tag}
                          </span>
                        )}
                      </div>
                      <p className="text-[13px] font-medium text-[#374151]">
                        {pkg.subtitle}
                      </p>
                      <p className="text-[13px] text-[#6B7280]">{pkg.detail}</p>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <span className="block text-lg font-bold tabular-nums text-[#0F2942]">
                      {formatGhs(pkg.priceGhs)}
                    </span>
                  </div>
                </label>
              );
            })}

            {/* Trust strip */}
            <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-[#E5E7EB] bg-white p-4 text-[13px] text-[#4B5563] sm:grid-cols-3">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 shrink-0 text-[#0B6B53]" aria-hidden="true" />
                <span>Mobile Money &amp; Card</span>
              </div>
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-[#0F2942]" aria-hidden="true" />
                <span>Printable receipt</span>
              </div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#0B6B53]" aria-hidden="true" />
                <span>Verified payment ref</span>
              </div>
            </div>
          </fieldset>

          {/* Right: Order summary + phone input */}
          <form
            onSubmit={handlePay}
            noValidate
            className="rounded-xl border border-[#E5E7EB] bg-white p-6 shadow-[0_4px_16px_rgba(15,41,66,0.05)] lg:sticky lg:top-8 lg:col-span-5"
          >
            <h2 className="text-base font-semibold text-[#0F2942]">Order summary</h2>

            <div className="mt-4 space-y-3 border-b border-[#E5E7EB] pb-4 text-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-medium text-[#0F2942]">{selectedPkg.title}</p>
                  <p className="text-xs text-[#6B7280]">{selectedPkg.subtitle}</p>
                </div>
                <span className="shrink-0 font-semibold tabular-nums text-[#0F2942]">
                  {formatGhs(selectedPkg.priceGhs)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-dashed border-[#E5E7EB] pt-3">
                <span className="font-semibold text-[#0F2942]">Total due</span>
                <span className="text-xl font-bold tabular-nums text-[#0F2942]">
                  {formatGhs(selectedPkg.priceGhs)}
                </span>
              </div>
            </div>

            <div className="mt-5 space-y-2">
              <label
                htmlFor="checker-phone"
                className="block text-sm font-medium text-[#0F2942]"
              >
                Phone number to receive checker
              </label>
              <div className="relative">
                <Phone
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]"
                  aria-hidden="true"
                />
                <input
                  id="checker-phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="024 123 4567"
                  value={phoneNumber}
                  onChange={(e) => {
                    setPhoneNumber(e.target.value);
                    if (error) setError(null);
                  }}
                  className="h-12 w-full rounded-lg border border-[#D1D5DB] bg-white pl-10 pr-4 text-base tabular-nums text-[#0F2942] placeholder:text-[#9CA3AF] focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                  required
                />
              </div>
              <p className="text-xs text-[#6B7280]">
                Accepts MTN, Telecel, and AirtelTigo numbers.
              </p>
            </div>

            {error && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#0F2942] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#0B6B53] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F2942] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-65"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Opening Paystack</span>
                </>
              ) : (
                <span>Pay {formatGhs(selectedPkg.priceGhs)}</span>
              )}
            </button>

            <p className="mt-3 text-center text-xs text-[#6B7280]">
              You will be redirected to your receipt immediately after payment.
            </p>
          </form>
        </div>

        {/* Receipt lookup section */}
        <section
          aria-labelledby="lookup-heading"
          className="mt-14 border-t border-[#E5E7EB] pt-10"
        >
          <div className="max-w-xl">
            <h2 id="lookup-heading" className="text-base font-semibold text-[#0F2942]">
              Already paid? Retrieve your receipt
            </h2>
            <p className="mt-1 text-sm text-[#4B5563]">
              Enter your receipt reference (starts with RES-) or the phone number used during payment.
            </p>

            <form onSubmit={handleLookup} className="mt-4 flex flex-col gap-2.5 sm:flex-row">
              <div className="relative flex-1">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280]"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  placeholder="RES-XXXX-XXXXXXXX or 0241234567"
                  value={lookupQuery}
                  onChange={(e) => {
                    setLookupQuery(e.target.value);
                    if (lookupError) setLookupError(null);
                  }}
                  className="h-11 w-full rounded-lg border border-[#D1D5DB] bg-white pl-10 pr-4 text-sm text-[#0F2942] placeholder:text-[#9CA3AF] focus:border-[#0F2942] focus:outline-none focus:ring-2 focus:ring-[#0F2942]/15"
                />
              </div>
              <button
                type="submit"
                disabled={lookupLoading}
                className="inline-flex h-11 items-center justify-center rounded-lg border border-[#0F2942] bg-white px-5 text-sm font-semibold text-[#0F2942] transition-colors hover:bg-[#0F2942] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F2942] focus-visible:ring-offset-2 disabled:opacity-60"
              >
                {lookupLoading ? "Searching" : "Find receipt"}
              </button>
            </form>

            {lookupError && (
              <p className="mt-2.5 text-sm text-red-700" role="alert">
                {lookupError}
              </p>
            )}

            {lookupResults.length > 0 && (
              <div className="mt-4 divide-y divide-[#E5E7EB] overflow-hidden rounded-xl border border-[#E5E7EB] bg-white">
                {lookupResults.map((item) => (
                  <Link
                    key={item.reference}
                    href={receiptHref(item.reference)}
                    className="flex items-center justify-between gap-4 px-4 py-3 text-sm transition-colors hover:bg-[#F7F8FA]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#0F2942]">
                        {item.packageLabel}
                      </p>
                      <p className="text-xs tabular-nums text-[#6B7280]">
                        {item.reference}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-semibold tabular-nums text-[#0F2942]">
                        {formatGhs(item.amount)}
                      </p>
                      <p
                        className={`text-xs font-medium ${
                          item.status === "PAID"
                            ? "text-[#0B6B53]"
                            : item.status === "FAILED"
                            ? "text-red-600"
                            : "text-[#B45309]"
                        }`}
                      >
                        {item.status === "PAID"
                          ? "Paid"
                          : item.status === "FAILED"
                          ? "Failed"
                          : "Pending"}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E5E7EB] bg-white py-6">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 px-4 text-xs text-[#6B7280] sm:flex-row sm:px-6">
          <p>&copy; {new Date().getFullYear()} Results Checker. All rights reserved.</p>
          <p>Payments processed securely by Paystack.</p>
        </div>
      </footer>
    </div>
  );
}

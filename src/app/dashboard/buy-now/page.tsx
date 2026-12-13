"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import {
  Phone,
  CheckCircle2,
  AlertCircle,
  WifiOff,
  CreditCard,
  Loader2,
  ArrowRight,
  ShieldCheck,
  X,
  Wallet,
  Layers,
} from "lucide-react";
import { useToast } from "@/components/toast";
import { useBrand } from "@/components/brand-context";
import { formatGHS } from "@/lib/types";

type Network = string;

interface DataPackage {
  id: string;
  network: string;
  name: string;
  gbAmount: number;
  description: string | null;
  price: number | null;
  retailPriceGHS: number | null;
}

const NETWORK_TABS: Array<{ id: Network; label: string; dot: string; pill: string }> = [
  {
    id: "MTN",
    label: "MTN",
    dot: "bg-[#FFCB05]",
    pill: "bg-[#FFCB05] text-slate-950",
  },
  {
    id: "TELECEL",
    label: "Telecel",
    dot: "bg-[#E4002B]",
    pill: "bg-[#E4002B] text-white",
  },
  {
    id: "AIRTELTIGO",
    label: "AirtelTigo",
    dot: "bg-[#0284C7]",
    pill: "bg-[#0284C7] text-white",
  },
];

function getCarrierMeta(network: string) {
  return (
    NETWORK_TABS.find((n) => n.id === network) ?? {
      id: network,
      label: network.replace(/_/g, " "),
      dot: "bg-emerald-500",
      pill: "bg-emerald-600 text-white",
    }
  );
}

function detectCarrier(phone: string): Network | null {
  const clean = phone.trim().replace(/\D/g, "");
  if (clean.length < 3) return null;
  let prefix = clean;
  if (prefix.startsWith("233")) prefix = "0" + prefix.slice(3);
  const sub = prefix.slice(0, 3);
  if (["024", "054", "055", "059", "053", "025", "023"].includes(sub)) return "MTN";
  if (["020", "050"].includes(sub)) return "TELECEL";
  if (["027", "057", "026", "056"].includes(sub)) return "AIRTELTIGO";
  return null;
}

export default function BuyNowPage() {
  const { toast } = useToast();
  const brand = useBrand();
  const [packages, setPackages] = useState<DataPackage[]>([]);
  const [balance, setBalance] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submissionEnabled, setSubmissionEnabled] = useState(true);

  const [selectedNetwork, setSelectedNetwork] = useState<Network>("MTN");
  const [sizeFilter, setSizeFilter] = useState<"ALL" | "MICRO" | "STANDARD" | "HEAVY">("ALL");

  const [modalPkg, setModalPkg] = useState<DataPackage | null>(null);
  const [phone, setPhone] = useState("");
  const [modalError, setModalError] = useState<string | null>(null);
  const [lastSuccess, setLastSuccess] = useState<{
    phone: string;
    gbAmount: number;
    network: string;
    price: number;
  } | null>(null);

  const loadPackages = async () => {
    try {
      const res = await fetch("/api/packages", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        const pkgs: DataPackage[] = data.packages || [];
        setPackages(pkgs);
        setBalance(typeof data.userBalance === "number" ? data.userBalance : 0);
        if (data.submissionEnabled === false) setSubmissionEnabled(false);
      }
    } catch {
      toast("Failed to load bundle catalog", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPackages();
  }, []);

  const networkTabs = useMemo(() => {
    const baseIds = new Set(NETWORK_TABS.map((t) => t.id));
    const extras = Array.from(
      new Set(packages.map((p) => p.network).filter((n) => !baseIds.has(n)))
    ).map((n) => ({
      id: n,
      label: n.replace(/_/g, " "),
      dot: n.toUpperCase().includes("MTN") ? "bg-[#FFCB05]" : "bg-emerald-500",
      pill: n.toUpperCase().includes("MTN")
        ? "bg-[#FFCB05] text-slate-950"
        : "bg-emerald-600 text-white",
    }));
    return [...NETWORK_TABS, ...extras];
  }, [packages]);

  const filteredPackages = useMemo(() => {
    return packages
      .filter((p) => p.network === selectedNetwork)
      .filter((p) => {
        if (sizeFilter === "MICRO") return p.gbAmount <= 2;
        if (sizeFilter === "STANDARD") return p.gbAmount > 2 && p.gbAmount <= 10;
        if (sizeFilter === "HEAVY") return p.gbAmount > 10;
        return true;
      })
      .sort((a, b) => a.gbAmount - b.gbAmount);
  }, [packages, selectedNetwork, sizeFilter]);

  const detectedCarrier = useMemo(() => detectCarrier(phone), [phone]);

  const handleOpenModal = (pkg: DataPackage) => {
    setModalPkg(pkg);
    setModalError(null);
    setLastSuccess(null);
  };

  const handleCloseModal = () => {
    if (submitting) return;
    setModalPkg(null);
    setModalError(null);
  };

  const handleBuyNow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalPkg) return;
    setModalError(null);

    const cleanPhone = phone.trim().replace(/\D/g, "").slice(0, 10);
    if (!cleanPhone || cleanPhone.length !== 10 || !cleanPhone.startsWith("0")) {
      setModalError("Enter a valid 10-digit Ghanaian phone number (e.g. 0241234567).");
      return;
    }

    const cost = modalPkg.price ?? modalPkg.retailPriceGHS ?? 0;
    if (balance < cost) {
      setModalError(
        `Insufficient wallet balance. Requires ${formatGHS(cost)}, available ${formatGHS(balance)}.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orders: [
            {
              phoneNumber: cleanPhone,
              network: modalPkg.network,
              gbAmount: modalPkg.gbAmount,
              packageId: modalPkg.id,
            },
          ],
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setModalError(data.error || "Order dispatch failed.");
        return;
      }

      toast(`Order placed for ${cleanPhone}`, "success");
      setLastSuccess({
        phone: cleanPhone,
        gbAmount: modalPkg.gbAmount,
        network: modalPkg.network,
        price: cost,
      });
      setPhone("");
      setModalPkg(null);
      await loadPackages();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("nav-counts-update"));
      }
    } catch {
      setModalError("Network error while placing order. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const accentBtn = brand.isAffiliatePortal
    ? "bg-emerald-600 hover:bg-emerald-700 text-white"
    : "bg-brand-600 hover:bg-brand-700 text-white";

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-0.5">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
            Buy Data Bundle
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 sm:text-sm">
            Select a network and data size for instant single-number fulfillment.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-xs dark:border-emerald-500/25 dark:bg-emerald-950/30">
            <Wallet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span className="text-slate-600 dark:text-slate-300">Balance:</span>
            <span className="font-bold text-emerald-700 dark:text-emerald-300">
              {formatGHS(balance)}
            </span>
          </div>

          <Link
            href="/dashboard/send"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Layers className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            Bulk Order
          </Link>
        </div>
      </div>

      {!submissionEnabled && (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs sm:text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200">
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>Order submissions are temporarily paused by the administrator.</span>
        </div>
      )}

      {lastSuccess && (
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2.5 text-xs sm:text-sm text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>
              Sent <strong>{lastSuccess.network} {lastSuccess.gbAmount} GB</strong> to{" "}
              <strong>{lastSuccess.phone}</strong> ({formatGHS(lastSuccess.price)}).
            </span>
          </div>
          <Link
            href="/dashboard/orders"
            className="text-xs font-semibold text-emerald-700 underline hover:text-emerald-800 dark:text-emerald-300"
          >
            View in Sent Orders
          </Link>
        </div>
      )}

      {/* Network tabs & size filter */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-slate-200 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-1.5">
          {networkTabs.map((tab) => {
            const active = selectedNetwork === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedNetwork(tab.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-slate-900 text-white dark:bg-emerald-600 dark:text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${tab.dot}`} />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: "ALL", label: "All" },
              { id: "MICRO", label: "1–2 GB" },
              { id: "STANDARD", label: "3–10 GB" },
              { id: "HEAVY", label: "10+ GB" },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setSizeFilter(f.id)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                sizeFilter === f.id
                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Bundle Grid */}
      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
        </div>
      ) : filteredPackages.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-400">
            No active bundles match this filter.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 lg:grid-cols-3">
          {filteredPackages.map((pkg) => {
            const cost = pkg.price ?? pkg.retailPriceGHS ?? 0;
            const meta = getCarrierMeta(pkg.network);
            const canAfford = balance >= cost;

            return (
              <div
                key={pkg.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3 sm:p-4 transition hover:border-emerald-400/70 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-emerald-500/40"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold ${meta.pill}`}
                    >
                      {meta.label}
                    </span>
                    <span className="truncate text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {pkg.name}
                    </span>
                  </div>

                  <div className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between pt-0.5">
                    <div className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
                      {pkg.gbAmount} GB
                    </div>
                    <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400 sm:text-base">
                      {formatGHS(cost)}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!submissionEnabled}
                  onClick={() => handleOpenModal(pkg)}
                  className={`mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 sm:py-2 text-xs font-semibold transition disabled:opacity-50 ${
                    canAfford
                      ? accentBtn
                      : "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  }`}
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  {canAfford ? "Buy now" : "Top up"}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Checkout Modal */}
      {modalPkg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  Confirm Data Purchase
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {getCarrierMeta(modalPkg.network).label} · {modalPkg.gbAmount} GB ·{" "}
                  {formatGHS(modalPkg.price ?? modalPkg.retailPriceGHS ?? 0)}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleBuyNow} className="mt-5 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Recipient Phone Number
                </label>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))}
                    placeholder="0241234567"
                    autoFocus
                    className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm font-medium outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                {detectedCarrier && detectedCarrier !== modalPkg.network && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    Note: Prefix looks like {detectedCarrier}, unless this number was ported to{" "}
                    {modalPkg.network}.
                  </p>
                )}
              </div>

              {modalError && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs dark:bg-slate-800/60">
                <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  Wallet debit
                </span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {formatGHS(modalPkg.price ?? modalPkg.retailPriceGHS ?? 0)}
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleCloseModal}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition disabled:opacity-50 ${accentBtn}`}
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Processing...
                    </>
                  ) : (
                    <>
                      Pay & Send
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

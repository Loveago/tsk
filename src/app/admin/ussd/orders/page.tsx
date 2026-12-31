"use client";

import * as React from "react";
import Link from "next/link";
import {
  Phone,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  ListOrdered,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { useToast } from "@/components/toast";
import { Spinner } from "@/components/shared";

interface UssdOrderRow {
  id: string;
  reference: string;
  msisdn: string;
  payerPhone: string;
  payerProvider: string;
  recipientPhone: string;
  network: string;
  colorLabel: string;
  displayLabel: string;
  gbAmount: number;
  amountGHS: number;
  feeGHS: number;
  totalGHS: number;
  paymentStatus: string;
  orderId: number | null;
  orderStatus: string | null;
  createdAt: string;
}

const STATUS_BADGE: Record<string, string> = {
  PAID: "bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:text-emerald-300",
  PENDING: "bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-300",
  FAILED: "bg-rose-500/15 text-rose-700 border-rose-500/30 dark:text-rose-300",
};

export default function AdminUssdOrdersPage() {
  const { toast } = useToast();
  const [orders, setOrders] = React.useState<UssdOrderRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [query, setQuery] = React.useState("");
  const [appliedQuery, setAppliedQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(20);
  const [total, setTotal] = React.useState(0);
  const [pages, setPages] = React.useState(1);

  const loadOrders = React.useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (appliedQuery) params.set("q", appliedQuery);
      if (statusFilter) params.set("status", statusFilter);

      const res = await fetch(`/api/admin/ussd/orders?${params.toString()}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        toast(json.error || "Failed to load USSD orders.", "error");
        return;
      }
      const json = await res.json();
      setOrders(json.orders || []);
      setTotal(json.total ?? 0);
      setPages(json.pages ?? 1);
    } catch {
      toast("Failed to load USSD orders.", "error");
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, appliedQuery, statusFilter, toast]);

  React.useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const handleSearch = (e?: React.FormEvent) => {
    e?.preventDefault();
    setPage(1);
    setAppliedQuery(query.trim());
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Phone className="h-6 w-6 text-emerald-500" />
            USSD Orders
          </h1>
          <p className="text-sm text-slate-500">
            {total} order{total === 1 ? "" : "s"} initiated via the USSD shortcode.
          </p>
        </div>

        <Button
          size="sm"
          variant="outline"
          onClick={loadOrders}
          disabled={loading}
          className="h-9 gap-1.5 text-xs self-start sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      {/* Top Navigation Tabs */}
      <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 text-xs font-semibold dark:border-white/10 dark:bg-white/5">
        <Link
          href="/admin/ussd"
          className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-slate-500 transition hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
        >
          <SettingsIcon className="h-3.5 w-3.5" />
          Settings &amp; Pricing
        </Link>
        <Link
          href="/admin/ussd/orders"
          className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-white shadow-sm"
        >
          <ListOrdered className="h-3.5 w-3.5" />
          USSD Orders
          <span className="ml-0.5 rounded-full bg-white/25 px-1.5 py-0.2 text-[10px] font-bold">
            {total}
          </span>
        </Link>
      </div>

      {/* Orders Card */}
      <Card className="rounded-2xl border border-slate-200 dark:border-slate-800">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <ListOrdered className="h-4 w-4 text-emerald-500" />
              All USSD Transactions
            </CardTitle>
            <CardDescription>
              Reference, dialer/payer, recipient, item, base &amp; charged amount, payment status, and linked order number.
            </CardDescription>
          </div>

          <form onSubmit={handleSearch} className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-white/10 dark:bg-[#0d1526] dark:text-slate-100"
            >
              <option value="">All Statuses</option>
              <option value="PAID">Paid</option>
              <option value="PENDING">Pending</option>
              <option value="FAILED">Failed</option>
            </select>
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search ref or phone..."
                className="h-9 pl-8 w-52 text-xs"
              />
            </div>
            <Button type="submit" size="sm" variant="outline" className="h-9 text-xs">
              Search
            </Button>
          </form>
        </CardHeader>

        <CardContent className="p-0">
          {loading ? (
            <div className="flex items-center justify-center py-14">
              <Spinner className="h-6 w-6 text-emerald-600" />
            </div>
          ) : orders.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              No USSD orders found.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-y border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider">
                  <tr>
                    <th className="py-2.5 px-3">Ref</th>
                    <th className="py-2.5 px-3">Dialer / Payer</th>
                    <th className="py-2.5 px-3">Recipient</th>
                    <th className="py-2.5 px-3">Item</th>
                    <th className="py-2.5 px-3">Base / Charged</th>
                    <th className="py-2.5 px-3">Payment</th>
                    <th className="py-2.5 px-3">Order</th>
                    <th className="py-2.5 px-3">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {orders.map((o) => (
                    <tr
                      key={o.id}
                      className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30"
                    >
                      <td className="py-3 px-3 font-mono font-bold text-slate-900 dark:text-white">
                        {o.reference}
                      </td>
                      <td className="py-3 px-3 font-mono">{o.payerPhone}</td>
                      <td className="py-3 px-3 font-mono">{o.recipientPhone}</td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <span className="font-medium">{o.colorLabel}</span> ·{" "}
                        <span className="font-mono font-semibold">{o.displayLabel}</span>
                        <span className="ml-1.5 text-[11px] text-slate-400">
                          ({o.gbAmount} GB)
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono whitespace-nowrap">
                        GHS {o.amountGHS.toFixed(2)} /{" "}
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          GHS {o.totalGHS.toFixed(2)}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                            STATUS_BADGE[o.paymentStatus] ||
                            "bg-slate-100 text-slate-600 border-slate-300"
                          }`}
                        >
                          {o.paymentStatus}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono whitespace-nowrap">
                        {o.orderId ? (
                          <Link
                            href={`/admin/orders`}
                            className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                          >
                            #{o.orderId} ({o.orderStatus})
                          </Link>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-500 whitespace-nowrap">
                        {new Date(o.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {total > 0 && (
            <div className="border-t border-slate-100 px-4 py-3 dark:border-slate-800">
              <Pagination
                page={page}
                pages={pages}
                total={total}
                pageSize={pageSize}
                onPage={(p) => setPage(p)}
                onPageSizeChange={(sz) => {
                  setPageSize(sz);
                  setPage(1);
                }}
              />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

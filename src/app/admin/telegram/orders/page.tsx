"use client";

import * as React from "react";
import Link from "next/link";
import {
  Send,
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

interface TelegramOrderRow {
  id: string;
  reference: string;
  chatId: string;
  telegramUsername: string | null;
  recipientPhone: string;
  network: string;
  displayLabel: string;
  gbAmount: number;
  amountGHS: number;
  feeGHS: number;
  totalGHS: number;
  paymentStatus: string;
  notifiedStatus: string | null;
  orderId: number | null;
  order: { id: number; status: string } | null;
  createdAt: string;
}

const BADGE: Record<string, string> = {
  PAID: "bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:text-emerald-300",
  PENDING: "bg-amber-500/15 text-amber-700 border-amber-500/30 dark:text-amber-300",
  FAILED: "bg-rose-500/15 text-rose-700 border-rose-500/30 dark:text-rose-300",
};

export default function AdminTelegramOrdersPage() {
  const { toast } = useToast();
  const [orders, setOrders] = React.useState<TelegramOrderRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState("");
  const [appliedSearch, setAppliedSearch] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(20);
  const [total, setTotal] = React.useState(0);

  const loadOrders = React.useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        ...(appliedSearch ? { search: appliedSearch } : {}),
      });
      const res = await fetch(`/api/admin/telegram/orders?${qs.toString()}`);
      if (!res.ok) throw new Error("Failed to load orders");
      const data = await res.json();
      setOrders(data.orders || []);
      setTotal(data.total || 0);
    } catch {
      toast("Failed to load Telegram orders", "error");
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, appliedSearch, toast]);

  React.useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Send className="h-6 w-6 text-sky-500" />
            Telegram Bot Orders
          </h1>
          <p className="text-sm text-muted-foreground">
            Track payments, delivery statuses, and automatic notifications for Telegram orders.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={loadOrders}>
          <RefreshCw className="mr-1.5 h-4 w-4" />
          Refresh
        </Button>
      </div>

      {/* Top Navigation Tabs */}
      <div className="flex items-center gap-2 border-b pb-2">
        <Link
          href="/admin/telegram"
          className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium text-muted-foreground hover:bg-muted"
        >
          <SettingsIcon className="h-4 w-4" />
          Settings & Pricing
        </Link>
        <Link
          href="/admin/telegram/orders"
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground"
        >
          <ListOrdered className="h-4 w-4" />
          Telegram Orders
        </Link>
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>Orders ({total})</CardTitle>
            <CardDescription>Search by reference, phone, Telegram user, or Order ID.</CardDescription>
          </div>
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setAppliedSearch(search.trim());
            }}
          >
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="TG-..., 024..., #1234"
                className="w-56 pl-8"
              />
            </div>
            <Button type="submit" size="sm">
              Search
            </Button>
          </form>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading ? (
            <div className="flex min-h-[200px] items-center justify-center">
              <Spinner />
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5 text-left">Ref</th>
                    <th className="px-3 py-2.5 text-left">Telegram User</th>
                    <th className="px-3 py-2.5 text-left">Recipient</th>
                    <th className="px-3 py-2.5 text-left">Item</th>
                    <th className="px-3 py-2.5 text-left">Base / Charged</th>
                    <th className="px-3 py-2.5 text-left">Payment</th>
                    <th className="px-3 py-2.5 text-left">Order</th>
                    <th className="px-3 py-2.5 text-left">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {orders.map((o) => (
                    <tr key={o.id} className="hover:bg-muted/30">
                      <td className="px-3 py-2 font-mono text-xs font-semibold">{o.reference}</td>
                      <td className="px-3 py-2 text-xs">
                        {o.telegramUsername ? `@${o.telegramUsername}` : o.chatId}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">{o.recipientPhone}</td>
                      <td className="px-3 py-2 text-xs">
                        {o.network} · {o.displayLabel}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">
                        {o.amountGHS.toFixed(2)} / <b>{o.totalGHS.toFixed(2)}</b>
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            BADGE[o.paymentStatus] || "bg-muted text-muted-foreground"
                          }`}
                        >
                          {o.paymentStatus}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">
                        {o.order ? `#${o.order.id} (${o.order.status})` : "—"}
                      </td>
                      <td className="px-3 py-2 text-xs text-muted-foreground">
                        {new Date(o.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                  {orders.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-muted-foreground">
                        No Telegram orders yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {total > 0 && (
            <Pagination
              page={page}
              pageSize={pageSize}
              total={total}
              pages={totalPages}
              onPage={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

"use client";

import * as React from "react";
import { PageHeader, Spinner, StatCard } from "@/components/shared";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  BarChart,
  Bar,
  Legend,
} from "recharts";
import { formatGHS } from "@/lib/types";
import {
  FileBarChart,
  TrendingUp,
  ClipboardList,
  Database,
  Search,
  Download,
  X,
  Eye,
  RotateCcw,
} from "lucide-react";
import {
  ReportDatePicker,
  ReportDateFilterValue,
  getDefaultReportRange,
  ReportGranularity,
} from "@/components/admin/report-date-picker";

interface NetworkBreakdown {
  network: string;
  totalOrders: number;
  successOrders: number;
  failedOrders: number;
  pendingOrders: number;
  totalGb: number;
  revenue: number;
  successRate: number;
}

interface SourceBreakdown {
  source: string;
  count: number;
  revenue: number;
  totalGb: number;
}

interface UserPerformanceRow {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  role: string;
  orders: number;
  successOrders: number;
  failedOrders: number;
  pendingOrders: number;
  totalGb: number;
  spend: number;
  avgOrderValue: number;
  successRate: number;
}

interface ReportData {
  statusCounts: Record<string, number>;
  totalAllOrders: number;
  totalOrders: number;
  totalRevenue: number;
  totalGb: number;
  activeBuyersCount: number;
  daily: { day: string; count: number; amount: number; gb?: number }[];
  byNetwork: NetworkBreakdown[];
  bySource: SourceBreakdown[];
  byPackage: { network: string; gbAmount: number; count: number; amount: number }[];
  userPerformance: UserPerformanceRow[];
  selectedUser?: { id: string; name: string; email: string; phone?: string | null; role: string } | null;
  granularity?: ReportGranularity;
}

const NETWORK_OPTIONS = [
  { id: "ALL", label: "All Networks", dot: "bg-slate-400" },
  { id: "MTN", label: "MTN", dot: "bg-[#FFCB05]" },
  { id: "TELECEL", label: "Telecel", dot: "bg-[#E4002B]" },
  { id: "AIRTELTIGO", label: "AirtelTigo", dot: "bg-[#0284C7]" },
  { id: "AIRTELTIGO_BIGTIME", label: "AT BigTime", dot: "bg-indigo-500" },
];

function formatDayAxis(dayStr: string): string {
  if (!dayStr) return "";
  if (/^\d{2}:\d{2}$/.test(dayStr)) return dayStr;
  if (/^\d{4}-\d{2}$/.test(dayStr)) {
    const [y, m] = dayStr.split("-").map(Number);
    const d = new Date(y, m - 1, 1);
    return d.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(dayStr)) {
    const [y, m, dNum] = dayStr.split("-").map(Number);
    const d = new Date(y, m - 1, dNum);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
  return dayStr;
}

export default function AdminReportsPage() {
  const [data, setData] = React.useState<ReportData | null>(null);
  const [filter, setFilter] = React.useState<ReportDateFilterValue>(getDefaultReportRange);
  const [network, setNetwork] = React.useState<string>("ALL");
  const [source, setSource] = React.useState<string>("ALL");
  const [status, setStatus] = React.useState<string>("ALL");
  const [userSearchInput, setUserSearchInput] = React.useState<string>("");
  const [debouncedUserSearch, setDebouncedUserSearch] = React.useState<string>("");
  const [selectedUserId, setSelectedUserId] = React.useState<string>("");
  const [granularity, setGranularity] = React.useState<ReportGranularity>("daily");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const t = setTimeout(() => setDebouncedUserSearch(userSearchInput.trim()), 350);
    return () => clearTimeout(t);
  }, [userSearchInput]);

  const fetchReports = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        from: filter.from.toISOString(),
        to: filter.to.toISOString(),
      });
      if (filter.granularity) params.set("granularity", filter.granularity);
      if (network !== "ALL") params.set("network", network);
      if (source !== "ALL") params.set("source", source);
      if (status !== "ALL") params.set("status", status);
      if (selectedUserId) params.set("userId", selectedUserId);
      else if (debouncedUserSearch) params.set("userSearch", debouncedUserSearch);

      const r = await fetch(`/api/admin/reports?${params.toString()}`);
      const json = await r.json();
      if (!r.ok) throw new Error(json.error || "Failed to load reports data");
      setData({
        statusCounts: json.statusCounts ?? {},
        totalAllOrders: json.totalAllOrders ?? 0,
        totalOrders: json.totalOrders ?? 0,
        totalRevenue: json.totalRevenue ?? 0,
        totalGb: json.totalGb ?? 0,
        activeBuyersCount: json.activeBuyersCount ?? 0,
        daily: json.daily ?? [],
        byNetwork: json.byNetwork ?? [],
        bySource: json.bySource ?? [],
        byPackage: json.byPackage ?? [],
        userPerformance: json.userPerformance ?? [],
        selectedUser: json.selectedUser ?? null,
        granularity: json.granularity,
      });
      if (json.granularity) setGranularity(json.granularity);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load reports data");
    } finally {
      setLoading(false);
    }
  }, [filter, network, source, status, selectedUserId, debouncedUserSearch]);

  React.useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  const exportUsersCsv = () => {
    const rows = data?.userPerformance ?? [];
    if (rows.length === 0) return;
    const header = [
      "Rank",
      "Name",
      "Email",
      "Phone",
      "Role",
      "Total Orders",
      "Success Orders",
      "Failed Orders",
      "Success Rate (%)",
      "Volume (GB)",
      "Spend (GHS)",
      "Avg Order (GHS)",
    ];
    const csvLines = [
      header.join(","),
      ...rows.map((u, idx) =>
        [
          idx + 1,
          `"${(u.name || "").replace(/"/g, '""')}"`,
          `"${(u.email || "").replace(/"/g, '""')}"`,
          `"${(u.phone || "").replace(/"/g, '""')}"`,
          u.role,
          u.orders,
          u.successOrders,
          u.failedOrders,
          u.successRate,
          u.totalGb,
          u.spend.toFixed(2),
          u.avgOrderValue.toFixed(2),
        ].join(",")
      ),
    ];
    const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tsk-user-performance-${network.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !data) {
    return (
      <div className="flex justify-center py-20">
        <Spinner className="h-6 w-6 text-brand-600" />
      </div>
    );
  }

  const safeData = data ?? {
    statusCounts: {},
    totalAllOrders: 0,
    totalOrders: 0,
    totalRevenue: 0,
    totalGb: 0,
    activeBuyersCount: 0,
    daily: [],
    byNetwork: [],
    bySource: [],
    byPackage: [],
    userPerformance: [],
    selectedUser: null,
  };

  const daily = (safeData.daily ?? []).map((d) => ({ ...d, amount: Number(d.amount) }));
  const totalForRate = safeData.totalAllOrders || safeData.totalOrders;
  const successRate =
    totalForRate > 0
      ? Math.round(((safeData.statusCounts?.SUCCESS ?? 0) / totalForRate) * 100)
      : 0;

  const hasActiveFilters =
    network !== "ALL" ||
    source !== "ALL" ||
    status !== "ALL" ||
    Boolean(selectedUserId) ||
    Boolean(debouncedUserSearch);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Analytics"
        description="Filter order volume, revenue, network performance, and individual user spend."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {loading && data && (
              <Spinner className="h-4 w-4 text-brand-600 animate-spin" />
            )}
            <ReportDatePicker value={filter} onChange={setFilter} />
          </div>
        }
      />

      {/* Multi-dimension Filter Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 dark:border-slate-800 dark:bg-slate-900">
        {/* Network Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {NETWORK_OPTIONS.map((opt) => {
            const active = network === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setNetwork(opt.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-slate-900 text-white dark:bg-brand-600"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${opt.dot}`} />
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* User search + Channel + Status + Reset */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[210px] max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={userSearchInput}
              onChange={(e) => {
                setUserSearchInput(e.target.value);
                if (selectedUserId) setSelectedUserId("");
              }}
              placeholder="Filter by user name, email, or phone..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-7 text-xs outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-950"
            />
            {userSearchInput && (
              <button
                type="button"
                onClick={() => setUserSearchInput("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="ALL">All Channels</option>
            <option value="WEB">Web Dashboard</option>
            <option value="API">Developer API</option>
            <option value="STOREFRONT">Storefront</option>
          </select>

          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="ALL">All Statuses</option>
            <option value="SUCCESS">Success</option>
            <option value="PROCESSING">Processing</option>
            <option value="PENDING">Pending</option>
            <option value="FAILED">Failed</option>
            <option value="REFUNDED">Refunded</option>
            <option value="CANCELLED">Cancelled</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setNetwork("ALL");
                setSource("ALL");
                setStatus("ALL");
                setSelectedUserId("");
                setUserSearchInput("");
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Filters
            </button>
          )}
        </div>

        {safeData.selectedUser && (
          <div className="flex items-center justify-between rounded-xl border border-brand-200 bg-brand-50/70 px-3 py-2 text-xs text-brand-800 dark:border-brand-500/30 dark:bg-brand-950/30 dark:text-brand-200">
            <span>
              Viewing performance for <strong>{safeData.selectedUser.name}</strong> ({safeData.selectedUser.email}
              {safeData.selectedUser.phone ? ` · ${safeData.selectedUser.phone}` : ""})
            </span>
            <button
              type="button"
              onClick={() => setSelectedUserId("")}
              className="inline-flex items-center gap-1 font-semibold underline hover:no-underline"
            >
              Clear user filter <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-600 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-400">
          <p className="font-semibold">{error}</p>
          <button
            onClick={fetchReports}
            className="mt-3 inline-flex items-center rounded-xl bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
          >
            Try Again
          </button>
        </div>
      ) : (
        <>
          {/* KPI Stat Cards */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              title="Orders"
              value={safeData.totalOrders.toLocaleString()}
              icon={ClipboardList}
              hint={`${safeData.statusCounts?.FAILED ?? 0} failed · ${safeData.statusCounts?.REFUNDED ?? 0} refunded`}
            />
            <StatCard title="Revenue" value={formatGHS(safeData.totalRevenue)} icon={TrendingUp} />
            <StatCard
              title="Volume Sold"
              value={`${safeData.totalGb.toLocaleString()} GB`}
              icon={Database}
              hint={`${safeData.activeBuyersCount} active buyer(s)`}
            />
            <StatCard
              title="Success Rate"
              value={`${successRate}%`}
              icon={FileBarChart}
              hint={`${safeData.statusCounts?.SUCCESS ?? 0} completed`}
            />
          </div>

          {/* Per-Network Performance Breakdown */}
          {safeData.byNetwork.length > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {safeData.byNetwork.map((net) => {
                const isSelected = network === net.network;
                return (
                  <button
                    key={net.network}
                    type="button"
                    onClick={() => setNetwork(isSelected ? "ALL" : net.network)}
                    className={`rounded-2xl border p-4 text-left transition ${
                      isSelected
                        ? "border-brand-500 bg-brand-50/40 dark:bg-brand-950/20"
                        : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
                        {net.network.replace(/_/g, " ")}
                      </span>
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                        {net.successRate}% ok
                      </span>
                    </div>
                    <div className="mt-2 text-lg font-extrabold text-slate-900 dark:text-white">
                      {formatGHS(net.revenue)}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-xs text-slate-500">
                      <span>{net.totalOrders.toLocaleString()} orders</span>
                      <span>{net.totalGb.toLocaleString()} GB</span>
                    </div>
                    <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{ width: `${net.successRate}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Channel Breakdown */}
          {safeData.bySource.length > 0 && (
            <div className="flex flex-wrap gap-2.5">
              {safeData.bySource.map((s) => (
                <button
                  key={s.source}
                  type="button"
                  onClick={() => setSource(source === s.source ? "ALL" : s.source)}
                  className={`flex items-center gap-3 rounded-xl border px-3.5 py-2 text-xs transition ${
                    source === s.source
                      ? "border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-950/30 dark:text-brand-200"
                      : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                  }`}
                >
                  <span className="font-bold">{s.source}</span>
                  <span className="text-slate-400">·</span>
                  <span>{s.count.toLocaleString()} orders</span>
                  <span className="text-slate-400">·</span>
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    {formatGHS(s.revenue)}
                  </span>
                  <span className="text-slate-400">({s.totalGb.toLocaleString()} GB)</span>
                </button>
              ))}
            </div>
          )}

          {/* Orders & Revenue Chart */}
          <div className="rounded-2xl border border-slate-100 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {granularity === "hourly"
                  ? "Hourly orders & revenue"
                  : granularity === "monthly"
                  ? "Monthly orders & revenue"
                  : "Daily orders & revenue"}
              </h3>
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {filter.label} {filter.subLabel ? `• ${filter.subLabel}` : ""}
              </span>
            </div>

            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={daily}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgb(148 163 184 / 0.2)" />
                  <XAxis
                    dataKey="day"
                    fontSize={11}
                    tickLine={false}
                    tickFormatter={formatDayAxis}
                  />
                  <YAxis yAxisId="left" fontSize={11} tickLine={false} />
                  <YAxis yAxisId="right" orientation="right" fontSize={11} tickLine={false} />
                  <Tooltip
                    labelFormatter={(lbl) => formatDayAxis(String(lbl))}
                    formatter={(val, name) => [
                      name === "Revenue (GHS)" ? formatGHS(Number(val)) : val,
                      name,
                    ]}
                  />
                  <Legend />
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="count"
                    name="Orders"
                    stroke="#2563EB"
                    strokeWidth={2}
                    dot={daily.length <= 31}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="amount"
                    name="Revenue (GHS)"
                    stroke="#10B981"
                    strokeWidth={2}
                    dot={daily.length <= 31}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Orders by Package Chart */}
          <div className="rounded-2xl border border-slate-100 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="mb-4 text-sm font-semibold">Orders by package</h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={safeData.byPackage.slice(0, 12).map((b) => ({
                    name: `${b.network} ${b.gbAmount}GB`,
                    count: b.count,
                  }))}
                  layout="vertical"
                >
                  <XAxis type="number" fontSize={11} tickLine={false} />
                  <YAxis type="category" dataKey="name" width={110} fontSize={10} tickLine={false} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#2563EB" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* User Performance Table */}
          <div className="rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  User Performance ({safeData.userPerformance.length}
                  {safeData.activeBuyersCount > 50 ? ` of ${safeData.activeBuyersCount}` : ""})
                </h3>
                <p className="text-xs text-slate-500">
                  Ranked by spend in the selected date range &amp; filters. Click Inspect to isolate a user.
                </p>
              </div>
              <button
                type="button"
                disabled={safeData.userPerformance.length === 0}
                onClick={exportUsersCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            </div>

            {safeData.userPerformance.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No user orders match the current filters.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-slate-950">
                    <tr>
                      <th className="px-4 py-3">#</th>
                      <th className="px-4 py-3">User</th>
                      <th className="px-4 py-3 text-right">Orders</th>
                      <th className="px-4 py-3 text-right">Success Rate</th>
                      <th className="px-4 py-3 text-right">Volume</th>
                      <th className="px-4 py-3 text-right">Avg Order</th>
                      <th className="px-4 py-3 text-right">Total Spend</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {safeData.userPerformance.map((u, idx) => {
                      const isInspected = selectedUserId === u.id;
                      return (
                        <tr
                          key={u.id}
                          className={`hover:bg-slate-50/70 dark:hover:bg-slate-800/40 ${
                            isInspected ? "bg-brand-50/40 dark:bg-brand-950/20" : ""
                          }`}
                        >
                          <td className="px-4 py-3 font-semibold text-slate-400">{idx + 1}</td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {u.name}
                            </div>
                            <div className="text-xs text-slate-500">
                              {u.email}
                              {u.phone ? ` · ${u.phone}` : ""}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="font-semibold">{u.orders.toLocaleString()}</div>
                            <div className="text-[11px] text-slate-400">
                              {u.successOrders} ok · {u.failedOrders} fail
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                u.successRate >= 90
                                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                                  : u.successRate >= 70
                                  ? "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                                  : "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                              }`}
                            >
                              {u.successRate}%
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-medium">
                            {u.totalGb.toLocaleString()} GB
                          </td>
                          <td className="px-4 py-3 text-right text-slate-500">
                            {formatGHS(u.avgOrderValue)}
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-emerald-600 dark:text-emerald-400">
                            {formatGHS(u.spend)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => setSelectedUserId(isInspected ? "" : u.id)}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                                isInspected
                                  ? "border-brand-500 bg-brand-600 text-white"
                                  : "border-slate-200 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                              }`}
                            >
                              <Eye className="h-3.5 w-3.5" />
                              {isInspected ? "Clear" : "Inspect"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

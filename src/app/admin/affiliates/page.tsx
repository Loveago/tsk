"use client";

import * as React from "react";
import {
  Share2,
  Users,
  Wallet,
  Search,
  CheckCircle2,
  XCircle,
  Clock,
  Banknote,
  RefreshCw,
  Eye,
  X,
  Globe,
  Save,
} from "lucide-react";
import { useToast } from "@/components/toast";
import { Spinner } from "@/components/shared";

interface AdminAffiliateSummary {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  affiliateCode: string | null;
  affiliateBalance: number;
  directSubAgentsCount: number;
  commissionsCount: number;
  totalEarned: number;
  createdAt: string;
}

interface AdminWithdrawal {
  id: string;
  agentId: string;
  agentName: string;
  agentEmail: string;
  agentPhone?: string | null;
  affiliateCode?: string | null;
  amount: number;
  fee: number;
  netAmount: number;
  payoutMethod: string;
  network: string | null;
  momoNumber: string | null;
  accountName: string | null;
  status: string;
  reference: string | null;
  note: string | null;
  adminNote: string | null;
  createdAt: string;
  processedAt: string | null;
}

export default function AdminAffiliatesPage() {
  const { toast } = useToast();
  const [tab, setTab] = React.useState<"agents" | "withdrawals" | "settings">("agents");
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("PENDING");
  const [loading, setLoading] = React.useState(true);
  const [agents, setAgents] = React.useState<AdminAffiliateSummary[]>([]);
  const [withdrawals, setWithdrawals] = React.useState<AdminWithdrawal[]>([]);
  const [processingId, setProcessingId] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<any | null>(null);
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [wlSettings, setWlSettings] = React.useState({
    portalDomain: "",
    brandName: "PartnerConnect",
    brandTagline: "data solutions",
    supportEmail: "",
    brevoSenderName: "",
    brevoSenderEmail: "",
  });
  const [savingWl, setSavingWl] = React.useState(false);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    try {
      const [aRes, wRes, sRes] = await Promise.all([
        fetch(`/api/admin/affiliates?search=${encodeURIComponent(search)}`),
        fetch(`/api/admin/affiliate-withdrawals?status=${encodeURIComponent(statusFilter)}`),
        fetch("/api/admin/affiliate-settings"),
      ]);
      if (aRes.ok) {
        const aJson = await aRes.json();
        setAgents(aJson.affiliates || []);
      }
      if (wRes.ok) {
        const wJson = await wRes.json();
        setWithdrawals(wJson.withdrawals || []);
      }
      if (sRes.ok) {
        const sJson = await sRes.json();
        if (sJson.settings) setWlSettings(sJson.settings);
      }
    } catch {
      toast("Failed to load affiliate data", "error");
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, toast]);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  const openAgentDetail = async (id: string) => {
    setDetailLoading(true);
    setDetail(null);
    try {
      const res = await fetch(`/api/admin/affiliates/${id}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load detail");
      setDetail(json);
    } catch (err: any) {
      toast(err.message || "Failed to load detail", "error");
    } finally {
      setDetailLoading(false);
    }
  };

  const handleWithdrawalAction = async (
    withdrawalId: string,
    action: "APPROVE" | "REJECT"
  ) => {
    setProcessingId(withdrawalId);
    try {
      const res = await fetch("/api/admin/affiliate-withdrawals", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ withdrawalId, action }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Action failed");
      toast(
        action === "APPROVE"
          ? "Affiliate withdrawal approved"
          : "Affiliate withdrawal rejected and refunded",
        "success"
      );
      await loadData();
    } catch (err: any) {
      toast(err.message || "Failed to process withdrawal", "error");
    } finally {
      setProcessingId(null);
    }
  };

  const totalPendingWithdrawals = withdrawals.filter((w) => w.status === "PENDING").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Share2 className="h-6 w-6 text-brand-600" />
            Affiliate Network & Payouts
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Monitor multi-tier agent networks, commissions earned, and affiliate MoMo payout requests.
          </p>
        </div>
        <button
          onClick={loadData}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
        >
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
        <button
          onClick={() => setTab("agents")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
            tab === "agents"
              ? "bg-brand-600 text-white"
              : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
          }`}
        >
          <Users className="h-4 w-4" />
          Affiliate Agents ({agents.length})
        </button>
        <button
          onClick={() => setTab("withdrawals")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
            tab === "withdrawals"
              ? "bg-brand-600 text-white"
              : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
          }`}
        >
          <Banknote className="h-4 w-4" />
          Withdrawals
          {totalPendingWithdrawals > 0 && (
            <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-bold text-white">
              {totalPendingWithdrawals}
            </span>
          )}
        </button>
        <button
          onClick={() => setTab("settings")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
            tab === "settings"
              ? "bg-brand-600 text-white"
              : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
          }`}
        >
          <Globe className="h-4 w-4" />
          White-Label Domain
        </button>
      </div>

      {tab === "settings" && (
        <div className="max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 space-y-4 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h2 className="text-lg font-bold">White-Label Affiliate Portal</h2>
            <p className="text-xs text-slate-500">
              Affiliates visiting this domain see neutral branding with zero TSK references and are routed here by referral links.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1 sm:col-span-2">
              <label className="text-xs font-semibold">Affiliate Portal Domain</label>
              <input
                type="text"
                value={wlSettings.portalDomain}
                onChange={(e) => setWlSettings({ ...wlSettings, portalDomain: e.target.value })}
                placeholder="e.g. partnerconnect-gh.vercel.app"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Brand Name (2 words recommended)</label>
              <input
                type="text"
                value={wlSettings.brandName}
                onChange={(e) => setWlSettings({ ...wlSettings, brandName: e.target.value })}
                placeholder="PartnerConnect"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Brand Tagline</label>
              <input
                type="text"
                value={wlSettings.brandTagline}
                onChange={(e) => setWlSettings({ ...wlSettings, brandTagline: e.target.value })}
                placeholder="data solutions"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <label className="text-xs font-semibold">Support Email</label>
              <input
                type="email"
                value={wlSettings.supportEmail}
                onChange={(e) => setWlSettings({ ...wlSettings, supportEmail: e.target.value })}
                placeholder="support@yourdomain.com"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Brevo Sender Name (Affiliate Domain)</label>
              <input
                type="text"
                value={wlSettings.brevoSenderName}
                onChange={(e) => setWlSettings({ ...wlSettings, brevoSenderName: e.target.value })}
                placeholder="PartnerConnect"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Brevo Sender Email (Affiliate Domain)</label>
              <input
                type="email"
                value={wlSettings.brevoSenderEmail}
                onChange={(e) => setWlSettings({ ...wlSettings, brevoSenderEmail: e.target.value })}
                placeholder="noreply@yourdomain.com"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm dark:border-slate-800 dark:bg-slate-950"
              />
            </div>
          </div>
          <button
            disabled={savingWl}
            onClick={async () => {
              setSavingWl(true);
              try {
                const res = await fetch("/api/admin/affiliate-settings", {
                  method: "PUT",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(wlSettings),
                });
                const json = await res.json();
                if (!res.ok) throw new Error(json.error || "Failed to save settings");
                setWlSettings(json.settings);
                toast("White-label portal settings saved", "success");
              } catch (err: any) {
                toast(err.message || "Failed to save settings", "error");
              } finally {
                setSavingWl(false);
              }
            }}
            className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {savingWl ? "Saving..." : "Save White-Label Settings"}
          </button>
        </div>
      )}

      {tab === "agents" && (
        <div className="space-y-4">
          <div className="relative max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search agent name, email, or code..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-brand-500 dark:border-slate-800 dark:bg-slate-900"
            />
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            {loading ? (
              <div className="flex justify-center p-10">
                <Spinner />
              </div>
            ) : agents.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No affiliate agents found yet.
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                  <tr>
                    <th className="px-4 py-3">Agent</th>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Direct Sub-Agents</th>
                    <th className="px-4 py-3">Total Earned</th>
                    <th className="px-4 py-3">Affiliate Wallet</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {agents.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3">
                        <div className="font-semibold">{a.name}</div>
                        <div className="text-xs text-slate-500">{a.email}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-semibold">
                        {a.affiliateCode || "—"}
                      </td>
                      <td className="px-4 py-3">{a.directSubAgentsCount}</td>
                      <td className="px-4 py-3 font-semibold text-emerald-600">
                        GHS {a.totalEarned.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 font-semibold">
                        GHS {a.affiliateBalance.toFixed(2)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => openAgentDetail(a.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {tab === "withdrawals" && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {["PENDING", "APPROVED", "REJECTED", "ALL"].map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                  statusFilter === st
                    ? "bg-brand-600 text-white"
                    : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            {loading ? (
              <div className="flex justify-center p-10">
                <Spinner />
              </div>
            ) : withdrawals.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No affiliate withdrawals found.
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-950">
                  <tr>
                    <th className="px-4 py-3">Agent</th>
                    <th className="px-4 py-3">Method</th>
                    <th className="px-4 py-3">Recipient</th>
                    <th className="px-4 py-3">Amount</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {withdrawals.map((w) => (
                    <tr key={w.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3">
                        <div className="font-semibold">{w.agentName}</div>
                        <div className="text-xs text-slate-500">{w.agentEmail}</div>
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold">{w.payoutMethod}</td>
                      <td className="px-4 py-3 text-xs">
                        {w.payoutMethod === "MOMO" ? (
                          <div>
                            <div className="font-medium">
                              {w.network} • {w.momoNumber}
                            </div>
                            <div className="text-slate-500">{w.accountName}</div>
                          </div>
                        ) : (
                          <span className="text-slate-500">Main Wallet Transfer</span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-semibold">GHS {w.amount.toFixed(2)}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            w.status === "APPROVED"
                              ? "bg-emerald-100 text-emerald-700"
                              : w.status === "REJECTED"
                              ? "bg-red-100 text-red-700"
                              : "bg-amber-100 text-amber-700"
                          }`}
                        >
                          {w.status === "APPROVED" && <CheckCircle2 className="h-3 w-3" />}
                          {w.status === "REJECTED" && <XCircle className="h-3 w-3" />}
                          {w.status === "PENDING" && <Clock className="h-3 w-3" />}
                          {w.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {new Date(w.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {w.status === "PENDING" ? (
                          <div className="inline-flex gap-2">
                            <button
                              disabled={processingId === w.id}
                              onClick={() => handleWithdrawalAction(w.id, "APPROVE")}
                              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              Approve
                            </button>
                            <button
                              disabled={processingId === w.id}
                              onClick={() => handleWithdrawalAction(w.id, "REJECT")}
                              className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">Processed</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {(detailLoading || detail) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold">
                {detail ? `${detail.agent.name} — Affiliate Details` : "Loading..."}
              </h2>
              <button
                onClick={() => setDetail(null)}
                className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {detailLoading ? (
              <div className="flex justify-center p-8">
                <Spinner />
              </div>
            ) : (
              detail && (
                <div className="space-y-4 text-sm">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
                      <div className="text-xs text-slate-500">Code</div>
                      <div className="font-mono font-bold">
                        {detail.overview.affiliateCode}
                      </div>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
                      <div className="text-xs text-slate-500">Balance</div>
                      <div className="font-bold">
                        GHS {detail.overview.affiliateBalance.toFixed(2)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
                      <div className="text-xs text-slate-500">24h Held</div>
                      <div className="font-bold text-amber-600">
                        GHS {detail.overview.heldAffiliateBalance.toFixed(2)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800">
                      <div className="text-xs text-slate-500">Downline</div>
                      <div className="font-bold">{detail.overview.downlineCount}</div>
                    </div>
                  </div>

                  <div>
                    <h3 className="mb-2 font-semibold">Downline Sub-Agents</h3>
                    {detail.overview.downline.length === 0 ? (
                      <p className="text-xs text-slate-500">No sub-agents yet.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {detail.overview.downline.map((d: any) => (
                          <div
                            key={d.id}
                            className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
                          >
                            <div>
                              <span className="font-semibold">{d.name}</span>{" "}
                              <span className="text-slate-500">({d.email})</span>
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="rounded bg-brand-50 px-2 py-0.5 font-semibold text-brand-700">
                                Tier {d.tierLevel}
                              </span>
                              <span>{d.orderCount} orders</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}

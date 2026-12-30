"use client";

import { useEffect, useState, useMemo } from "react";
import {
  Phone,
  Copy,
  Check,
  Save,
  Power,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  Tag,
  ListOrdered,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/toast";
import { Spinner } from "@/components/shared";

interface UssdSettings {
  enabled: boolean;
  naloUserId: string;
  feePercent: number;
  welcomeText: string;
  ownerUserId: string;
}

interface UssdPricingRow {
  packageId: string;
  network: "MTN" | "TELECEL" | "AIRTELTIGO";
  colorLabel: string;
  gbAmount: number;
  name: string;
  retailPriceGHS: number | null;
  priceGHS: number;
  displayLabel: string;
  enabled: boolean;
  sortOrder: number;
}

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

type NetTab = "MTN" | "TELECEL" | "AIRTELTIGO";

function previewTotal(base: number, feePercent: number): number {
  if (feePercent <= 0) return Math.round(base * 100) / 100;
  return Math.ceil(base * (1 + feePercent / 100) * 20 - 1e-9) / 20;
}

export default function AdminUssdPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [webhookUrl, setWebhookUrl] = useState("https://tsk05.net/api/ussd/nalo");
  const [moolreWebhookUrl, setMoolreWebhookUrl] = useState("https://tsk05.net/api/ussd/moolre");
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedMoolreUrl, setCopiedMoolreUrl] = useState(false);

  const [settings, setSettings] = useState<UssdSettings>({
    enabled: false,
    naloUserId: "",
    feePercent: 1.95,
    welcomeText: "Welcome",
    ownerUserId: "",
  });
  const [savingSettings, setSavingSettings] = useState(false);

  const [rows, setRows] = useState<UssdPricingRow[]>([]);
  const [activeNet, setActiveNet] = useState<NetTab>("MTN");
  const [savingPrices, setSavingPrices] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [orders, setOrders] = useState<UssdOrderRow[]>([]);
  const [orderQuery, setOrderQuery] = useState("");
  const [loadingOrders, setLoadingOrders] = useState(false);

  const loadAll = async () => {
    try {
      const [sRes, pRes, oRes] = await Promise.all([
        fetch("/api/admin/ussd/settings"),
        fetch("/api/admin/ussd/pricing"),
        fetch("/api/admin/ussd/orders"),
      ]);
      if (sRes.ok) {
        const sJson = await sRes.json();
        setSettings(sJson.settings);
        if (sJson.webhookUrl) setWebhookUrl(sJson.webhookUrl);
        if (sJson.moolreWebhookUrl) setMoolreWebhookUrl(sJson.moolreWebhookUrl);
      }
      if (pRes.ok) {
        const pJson = await pRes.json();
        setRows(pJson.rows || []);
      }
      if (oRes.ok) {
        const oJson = await oRes.json();
        setOrders(oJson.orders || []);
      }
    } catch {
      toast("Failed to load USSD configuration.", "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadOrders = async (q = orderQuery) => {
    setLoadingOrders(true);
    try {
      const url = q.trim()
        ? `/api/admin/ussd/orders?q=${encodeURIComponent(q.trim())}`
        : "/api/admin/ussd/orders";
      const res = await fetch(url);
      if (res.ok) {
        const json = await res.json();
        setOrders(json.orders || []);
      }
    } finally {
      setLoadingOrders(false);
    }
  };

  const handleToggleMaster = async () => {
    const next = !settings.enabled;
    setSavingSettings(true);
    try {
      const res = await fetch("/api/admin/ussd/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: next }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast(json.error || "Failed to update USSD status.", "error");
        return;
      }
      setSettings(json.settings);
      toast(next ? "USSD service & payments turned ON." : "USSD service & payments turned OFF.", "success");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const res = await fetch("/api/admin/ussd/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const json = await res.json();
      if (!res.ok) {
        toast(json.error || "Failed to save settings.", "error");
        return;
      }
      setSettings(json.settings);
      toast("USSD settings saved.", "success");
    } finally {
      setSavingSettings(false);
    }
  };

  const updateRow = (packageId: string, patch: Partial<UssdPricingRow>) => {
    setRows((prev) =>
      prev.map((r) => (r.packageId === packageId ? { ...r, ...patch } : r))
    );
  };

  const handleSavePricing = async () => {
    const targetRows = rows.filter((r) => r.network === activeNet);
    setSavingPrices(true);
    try {
      const res = await fetch("/api/admin/ussd/pricing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: targetRows }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast(json.error || "Failed to save USSD pricing.", "error");
        return;
      }
      setRows(json.rows || []);
      toast(`Saved ${json.updated} USSD package price(s).`, "success");
    } finally {
      setSavingPrices(false);
    }
  };

  const handleCopyUrl = () => {
    navigator.clipboard.writeText(webhookUrl);
    setCopiedUrl(true);
    toast("Nalo webhook URL copied!", "success");
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  const handleCopyMoolreUrl = () => {
    navigator.clipboard.writeText(moolreWebhookUrl);
    setCopiedMoolreUrl(true);
    toast("Moolre webhook URL copied!", "success");
    setTimeout(() => setCopiedMoolreUrl(false), 2000);
  };

  const filteredRows = useMemo(
    () => rows.filter((r) => r.network === activeNet),
    [rows, activeNet]
  );

  const allSelected =
    filteredRows.length > 0 && filteredRows.every((r) => selectedIds.has(r.packageId));

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredRows.map((r) => r.packageId)));
    }
  };

  const toggleSelectRow = (packageId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(packageId)) next.delete(packageId);
      else next.add(packageId);
      return next;
    });
  };

  const applyBulkEnabled = (ids: Set<string>, enabled: boolean) => {
    if (ids.size === 0) return;
    setRows((prev) =>
      prev.map((r) => (ids.has(r.packageId) ? { ...r, enabled } : r))
    );
    toast(
      `${enabled ? "Enabled" : "Disabled"} ${ids.size} package(s). Click "Save Prices" to apply.`,
      "info"
    );
  };

  if (loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <Spinner className="h-8 w-8 text-blue-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Master ON/OFF Toggle */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <Phone className="h-6 w-6 text-emerald-500" />
            USSD Service (Nalo Solutions)
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage the Nalo webhook endpoint, Yellow / Red / Blue SKU pricing, Paystack MoMo fee, and live USSD orders.
          </p>
        </div>

        <Button
          onClick={handleToggleMaster}
          disabled={savingSettings}
          className={`rounded-xl gap-2 font-bold ${
            settings.enabled
              ? "bg-emerald-600 hover:bg-emerald-700 text-white"
              : "bg-rose-600 hover:bg-rose-700 text-white"
          }`}
        >
          <Power className="h-4 w-4" />
          {settings.enabled ? "USSD ON — Click to Disable" : "USSD OFF — Click to Enable"}
        </Button>
      </div>

      {/* Endpoint & Settings Card */}
      <Card className="rounded-2xl border border-slate-200 dark:border-slate-800">
        <CardHeader>
          <CardTitle className="text-base font-bold flex items-center gap-2">
            <SettingsIcon className="h-4 w-4 text-slate-500" />
            Nalo Webhook Endpoint &amp; Settings
          </CardTitle>
          <CardDescription>
            Provide this POST endpoint URL to Nalo Solutions. The Paystack fee is added silently to the MoMo charge.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Nalo Solutions Webhook URL (POST)
              </label>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Input
                  readOnly
                  value={webhookUrl}
                  className="font-mono text-xs bg-slate-50 dark:bg-slate-900"
                />
                <Button variant="outline" onClick={handleCopyUrl} className="gap-1.5 shrink-0">
                  {copiedUrl ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                  {copiedUrl ? "Copied" : "Copy URL"}
                </Button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Moolre Webhook URL (POST)
              </label>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Input
                  readOnly
                  value={moolreWebhookUrl}
                  className="font-mono text-xs bg-slate-50 dark:bg-slate-900"
                />
                <Button variant="outline" onClick={handleCopyMoolreUrl} className="gap-1.5 shrink-0">
                  {copiedMoolreUrl ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                  {copiedMoolreUrl ? "Copied" : "Copy URL"}
                </Button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Welcome Text (Line 1)
              </label>
              <Input
                value={settings.welcomeText}
                onChange={(e) => setSettings({ ...settings, welcomeText: e.target.value })}
                placeholder="Welcome"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Paystack MoMo Fee (%) — Hidden
              </label>
              <Input
                type="number"
                step="0.01"
                min="0"
                max="25"
                value={settings.feePercent}
                onChange={(e) =>
                  setSettings({ ...settings, feePercent: parseFloat(e.target.value) || 0 })
                }
              />
              <p className="text-[11px] text-slate-400">
                Example: GHS 4.00 → charges GHS {previewTotal(4, settings.feePercent).toFixed(2)} on MoMo
              </p>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Nalo USERID (Optional check)
              </label>
              <Input
                value={settings.naloUserId}
                onChange={(e) => setSettings({ ...settings, naloUserId: e.target.value })}
                placeholder="Leave blank to accept any"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button onClick={handleSaveSettings} disabled={savingSettings} className="gap-1.5 rounded-xl">
              <Save className="h-4 w-4" />
              {savingSettings ? "Saving..." : "Save Settings"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* USSD Pricing Manager */}
      <Card className="rounded-2xl border border-slate-200 dark:border-slate-800">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <Tag className="h-4 w-4 text-emerald-500" />
              USSD Package Pricing &amp; SKU Labels
            </CardTitle>
            <CardDescription>
              Users only see the color option (Yellow / Red / Blue), the SKU label (e.g. Y01), and the base price.
            </CardDescription>
          </div>
          <Button
            onClick={handleSavePricing}
            disabled={savingPrices}
            className="gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            <Save className="h-4 w-4" />
            {savingPrices ? "Saving..." : "Save Prices"}
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 overflow-x-auto">
              {(
                [
                  { id: "MTN", label: "Yellow (MTN)" },
                  { id: "TELECEL", label: "Red (Telecel)" },
                  { id: "AIRTELTIGO", label: "Blue (AirtelTigo)" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => {
                    setActiveNet(tab.id);
                    setSelectedIds(new Set());
                  }}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border transition ${
                    activeNet === tab.id
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 border-transparent"
                      : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Bulk Enable / Disable Controls */}
            <div className="flex flex-wrap items-center gap-2">
              {selectedIds.size > 0 ? (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => applyBulkEnabled(selectedIds, true)}
                    className="h-8 rounded-lg text-xs text-emerald-700 border-emerald-300 hover:bg-emerald-50 dark:text-emerald-400 dark:border-emerald-800 dark:hover:bg-emerald-950/30"
                  >
                    Enable Selected ({selectedIds.size})
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => applyBulkEnabled(selectedIds, false)}
                    className="h-8 rounded-lg text-xs text-rose-700 border-rose-300 hover:bg-rose-50 dark:text-rose-400 dark:border-rose-800 dark:hover:bg-rose-950/30"
                  >
                    Disable Selected ({selectedIds.size})
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelectedIds(new Set())}
                    className="h-8 rounded-lg text-xs"
                  >
                    Clear
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      applyBulkEnabled(
                        new Set(filteredRows.map((r) => r.packageId)),
                        true
                      )
                    }
                    className="h-8 rounded-lg text-xs text-emerald-700 border-emerald-300 hover:bg-emerald-50 dark:text-emerald-400 dark:border-emerald-800 dark:hover:bg-emerald-950/30"
                  >
                    Enable All
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      applyBulkEnabled(
                        new Set(filteredRows.map((r) => r.packageId)),
                        false
                      )
                    }
                    className="h-8 rounded-lg text-xs text-rose-700 border-rose-300 hover:bg-rose-50 dark:text-rose-400 dark:border-rose-800 dark:hover:bg-rose-950/30"
                  >
                    Disable All
                  </Button>
                </>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-y border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider">
                <tr>
                  <th className="py-2.5 px-3 w-10">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      title="Select all"
                      className="h-4 w-4 rounded cursor-pointer"
                    />
                  </th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Internal Bundle</th>
                  <th className="py-2.5 px-3">USSD Label</th>
                  <th className="py-2.5 px-3">Display Price (GHS)</th>
                  <th className="py-2.5 px-3">MoMo Charge (w/ fee)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRows.map((row) => {
                  const isSelected = selectedIds.has(row.packageId);
                  return (
                    <tr
                      key={row.packageId}
                      className={`hover:bg-slate-50/50 dark:hover:bg-slate-800/30 ${
                        isSelected ? "bg-blue-50/40 dark:bg-blue-950/20" : ""
                      }`}
                    >
                      <td className="py-2.5 px-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectRow(row.packageId)}
                          className="h-4 w-4 rounded cursor-pointer"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => updateRow(row.packageId, { enabled: !row.enabled })}
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                            row.enabled
                              ? "bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:text-emerald-300"
                              : "bg-slate-100 text-slate-500 border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700"
                          }`}
                        >
                          {row.enabled ? "Enabled" : "Disabled"}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                        {row.gbAmount} GB
                        {row.retailPriceGHS != null && (
                          <span className="ml-2 text-[11px] font-normal text-slate-400">
                            (Retail: GHS {row.retailPriceGHS.toFixed(2)})
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <Input
                          value={row.displayLabel}
                          onChange={(e) => updateRow(row.packageId, { displayLabel: e.target.value })}
                          className="h-8 w-28 text-xs font-mono"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          value={row.priceGHS}
                          onChange={(e) =>
                            updateRow(row.packageId, {
                              priceGHS: parseFloat(e.target.value) || 0,
                            })
                          }
                          className="h-8 w-28 text-xs font-mono"
                        />
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-emerald-600 dark:text-emerald-400">
                        GHS {previewTotal(row.priceGHS, settings.feePercent).toFixed(2)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Recent USSD Orders */}
      <Card className="rounded-2xl border border-slate-200 dark:border-slate-800">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <ListOrdered className="h-4 w-4 text-blue-500" />
              USSD Orders
            </CardTitle>
            <CardDescription>Recent orders initiated via the Nalo USSD shortcode.</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <Input
                value={orderQuery}
                onChange={(e) => setOrderQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && loadOrders(orderQuery)}
                placeholder="Search ref or phone..."
                className="h-8 pl-8 w-48 text-xs"
              />
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => loadOrders(orderQuery)}
              disabled={loadingOrders}
              className="h-8 gap-1 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingOrders ? "animate-spin" : ""}`} />
              Refresh
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {orders.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">No USSD orders yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-y border-slate-200 dark:border-slate-800 text-[11px] uppercase">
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
                    <tr key={o.id}>
                      <td className="py-2.5 px-3 font-mono font-bold">{o.reference}</td>
                      <td className="py-2.5 px-3 font-mono">{o.payerPhone}</td>
                      <td className="py-2.5 px-3 font-mono">{o.recipientPhone}</td>
                      <td className="py-2.5 px-3">
                        {o.colorLabel} · {o.displayLabel}
                      </td>
                      <td className="py-2.5 px-3 font-mono">
                        {o.amountGHS.toFixed(2)} /{" "}
                        <span className="font-bold">{o.totalGHS.toFixed(2)}</span>
                      </td>
                      <td className="py-2.5 px-3 font-bold">{o.paymentStatus}</td>
                      <td className="py-2.5 px-3 font-mono">
                        {o.orderId ? `#${o.orderId} (${o.orderStatus})` : "—"}
                      </td>
                      <td className="py-2.5 px-3 text-slate-500">
                        {new Date(o.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

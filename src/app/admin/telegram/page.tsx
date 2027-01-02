"use client";

import * as React from "react";
import Link from "next/link";
import {
  Send,
  Save,
  Webhook,
  RefreshCw,
  Settings as SettingsIcon,
  ListOrdered,
  Copy,
  Check,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { useToast } from "@/components/toast";
import { Spinner } from "@/components/shared";

interface TelegramSettings {
  enabled: boolean;
  botToken: string;
  hasBotToken?: boolean;
  botUsername: string;
  webhookSecret: string;
  feePercent: number;
  welcomeText: string;
  ownerUserId: string;
  showMtn: boolean;
  showTelecel: boolean;
  showAirteltigo: boolean;
  showAirteltigoBigtime: boolean;
}

interface PricingItem {
  packageId: string;
  network: string;
  name: string;
  gbAmount: number;
  retailPriceGHS: number;
  priceGHS: number;
  displayLabel: string;
  enabled: boolean;
  sortOrder: number;
}

const NETWORK_TABS = [
  { key: "MTN", label: "MTN" },
  { key: "TELECEL", label: "Telecel (Vodafone)" },
  { key: "AIRTELTIGO", label: "AirtelTigo" },
  { key: "AIRTELTIGO_BIGTIME", label: "AT Big Time" },
] as const;

function calcTotalWithFee(base: number, feePct: number): number {
  if (!Number.isFinite(base) || base <= 0) return 0;
  if (!Number.isFinite(feePct) || feePct <= 0) return base;
  return Math.ceil(base * (1 + feePct / 100) * 20 - 1e-9) / 20;
}

export default function AdminTelegramPage() {
  const { toast } = useToast();
  const [loading, setLoading] = React.useState(true);
  const [savingSettings, setSavingSettings] = React.useState(false);
  const [savingPrices, setSavingPrices] = React.useState(false);
  const [registering, setRegistering] = React.useState(false);
  const [copiedUrl, setCopiedUrl] = React.useState(false);
  const [webhookUrl, setWebhookUrl] = React.useState("https://tsk05.net/api/telegram/webhook");
  const [activeNetwork, setActiveNetwork] = React.useState<string>("MTN");
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());

  const [settings, setSettings] = React.useState<TelegramSettings>({
    enabled: false,
    botToken: "",
    hasBotToken: false,
    botUsername: "",
    webhookSecret: "",
    feePercent: 1.95,
    welcomeText:
      "Welcome to Tskconnect! Choose a network below to buy a data bundle, or track an existing order.",
    ownerUserId: "",
    showMtn: true,
    showTelecel: true,
    showAirteltigo: true,
    showAirteltigoBigtime: true,
  });
  const [items, setItems] = React.useState<PricingItem[]>([]);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, pRes] = await Promise.all([
        fetch("/api/admin/telegram/settings"),
        fetch("/api/admin/telegram/pricing"),
      ]);
      if (sRes.ok) {
        const sData = await sRes.json();
        setSettings(sData.settings);
        if (sData.webhookUrl) setWebhookUrl(sData.webhookUrl);
      }
      if (pRes.ok) {
        const pData = await pRes.json();
        setItems(pData.items || []);
      }
    } catch {
      toast("Failed to load Telegram settings", "error");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const res = await fetch("/api/admin/telegram/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");
      setSettings(data.settings);
      toast("Telegram settings saved", "success");
    } catch (err: any) {
      toast(err?.message || "Failed to save settings", "error");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleRegisterWebhook = async () => {
    setRegistering(true);
    try {
      const res = await fetch("/api/admin/telegram/webhook", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Webhook registration failed");
      }
      if (data.botUsername) {
        setSettings((prev) => ({ ...prev, botUsername: data.botUsername }));
      }
      toast(
        `Webhook registered${data.botUsername ? ` for @${data.botUsername}` : ""}`,
        "success"
      );
    } catch (err: any) {
      toast(err?.message || "Failed to register webhook", "error");
    } finally {
      setRegistering(false);
    }
  };

  const handleSavePrices = async () => {
    setSavingPrices(true);
    try {
      const res = await fetch("/api/admin/telegram/pricing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save prices");
      toast(`Saved ${data.count} Telegram package prices`, "success");
    } catch (err: any) {
      toast(err?.message || "Failed to save prices", "error");
    } finally {
      setSavingPrices(false);
    }
  };

  const filteredItems = items.filter((i) => i.network === activeNetwork);
  const allSelected =
    filteredItems.length > 0 && filteredItems.every((i) => selectedIds.has(i.packageId));

  const toggleSelectAll = () => {
    const next = new Set(selectedIds);
    if (allSelected) {
      filteredItems.forEach((i) => next.delete(i.packageId));
    } else {
      filteredItems.forEach((i) => next.add(i.packageId));
    }
    setSelectedIds(next);
  };

  const bulkSetEnabled = (enabled: boolean) => {
    const targetIds = new Set(
      selectedIds.size > 0
        ? Array.from(selectedIds)
        : filteredItems.map((i) => i.packageId)
    );
    setItems((prev) =>
      prev.map((item) =>
        item.network === activeNetwork && targetIds.has(item.packageId)
          ? { ...item, enabled }
          : item
      )
    );
    setSelectedIds(new Set());
  };

  const updateItem = (packageId: string, patch: Partial<PricingItem>) => {
    setItems((prev) =>
      prev.map((item) => (item.packageId === packageId ? { ...item, ...patch } : item))
    );
  };

  const copyWebhook = () => {
    navigator.clipboard.writeText(webhookUrl);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1800);
  };

  if (loading) {
    return (
      <div className="flex min-h-[300px] items-center justify-center">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <Send className="h-6 w-6 text-sky-500" />
            Telegram Bot
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage bot connection, visible networks, Paystack fee, pricing, and Telegram orders.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadData}>
            <RefreshCw className="mr-1.5 h-4 w-4" />
            Refresh
          </Button>
          <Button
            variant={settings.enabled ? "default" : "outline"}
            size="sm"
            className={settings.enabled ? "bg-emerald-600 hover:bg-emerald-700" : ""}
            onClick={() => setSettings((s) => ({ ...s, enabled: !s.enabled }))}
          >
            {settings.enabled ? "Bot ON" : "Bot OFF"}
          </Button>
        </div>
      </div>

      {/* Top Navigation Tabs */}
      <div className="flex items-center gap-2 border-b pb-2">
        <Link
          href="/admin/telegram"
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground"
        >
          <SettingsIcon className="h-4 w-4" />
          Settings & Pricing
        </Link>
        <Link
          href="/admin/telegram/orders"
          className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium text-muted-foreground hover:bg-muted"
        >
          <ListOrdered className="h-4 w-4" />
          Telegram Orders
        </Link>
      </div>

      {/* Bot Settings */}
      <Card>
        <CardHeader>
          <CardTitle>Bot Configuration & Network Visibility</CardTitle>
          <CardDescription>
            Paste your token from <code>@BotFather</code>, save settings, then click Register Webhook.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Bot Token (from @BotFather)</Label>
              <Input
                value={settings.botToken}
                onChange={(e) => setSettings((s) => ({ ...s, botToken: e.target.value }))}
                placeholder="123456789:AAH..."
              />
            </div>
            <div className="space-y-1.5">
              <Label>Bot Username (without @)</Label>
              <Input
                value={settings.botUsername}
                onChange={(e) => setSettings((s) => ({ ...s, botUsername: e.target.value }))}
                placeholder="tskconnect_bot"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Paystack Fee % (paid by customer)</Label>
              <Input
                type="number"
                step="0.05"
                min="0"
                max="25"
                value={settings.feePercent}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, feePercent: Number(e.target.value) || 0 }))
                }
              />
              <p className="text-xs text-muted-foreground">
                Example: GHS 4.00 → charges GHS{" "}
                {calcTotalWithFee(4, settings.feePercent).toFixed(2)} at checkout.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label>Owner User ID (optional)</Label>
              <Input
                value={settings.ownerUserId}
                onChange={(e) => setSettings((s) => ({ ...s, ownerUserId: e.target.value }))}
                placeholder="Defaults to first active admin"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Welcome Message</Label>
            <Input
              value={settings.welcomeText}
              onChange={(e) => setSettings((s) => ({ ...s, welcomeText: e.target.value }))}
            />
          </div>

          {/* Per-Network Visibility Toggles */}
          <div className="space-y-2 rounded-lg border p-4">
            <Label className="text-sm font-semibold">Visible Networks on Bot</Label>
            <p className="text-xs text-muted-foreground">
              Choose which networks appear when users open the bot. Turn all off to hide ordering while keeping Track Order active.
            </p>
            <div className="grid gap-3 pt-2 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  ["showMtn", "MTN"],
                  ["showTelecel", "Telecel (Vodafone)"],
                  ["showAirteltigo", "AirtelTigo"],
                  ["showAirteltigoBigtime", "AT Big Time"],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2.5 text-sm font-medium hover:bg-muted/50"
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-primary"
                    checked={Boolean(settings[key])}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, [key]: e.target.checked }))
                    }
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>

          {/* Webhook URL & Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/50 p-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-muted-foreground">Webhook URL</div>
              <div className="flex items-center gap-2">
                <code className="truncate text-xs">{webhookUrl}</code>
                <button
                  type="button"
                  onClick={copyWebhook}
                  className="text-muted-foreground hover:text-foreground"
                >
                  {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={handleRegisterWebhook} disabled={registering}>
                <Webhook className="mr-1.5 h-4 w-4" />
                {registering ? "Registering..." : "Register Webhook"}
              </Button>
              <Button onClick={handleSaveSettings} disabled={savingSettings}>
                <Save className="mr-1.5 h-4 w-4" />
                {savingSettings ? "Saving..." : "Save Settings"}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Pricing Matrix */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>Telegram Bundle Pricing</CardTitle>
            <CardDescription>
              Enable bundles and set prices shown inside the Telegram bot. Checkout total includes the {settings.feePercent}% Paystack fee.
            </CardDescription>
          </div>
          <Button onClick={handleSavePrices} disabled={savingPrices} className="bg-emerald-600 hover:bg-emerald-700">
            <Save className="mr-1.5 h-4 w-4" />
            {savingPrices ? "Saving..." : "Save Prices"}
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {NETWORK_TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setActiveNetwork(tab.key);
                    setSelectedIds(new Set());
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                    activeNetwork === tab.key
                      ? "bg-primary text-primary-foreground"
                      : "border bg-background hover:bg-muted"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={toggleSelectAll}>
                {allSelected ? "Unselect All" : "Select All"}
              </Button>
              <Button variant="outline" size="sm" onClick={() => bulkSetEnabled(true)}>
                Enable {selectedIds.size > 0 ? `(${selectedIds.size})` : "All"}
              </Button>
              <Button variant="outline" size="sm" onClick={() => bulkSetEnabled(false)}>
                Disable {selectedIds.size > 0 ? `(${selectedIds.size})` : "All"}
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="w-10 px-3 py-2.5 text-left">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      className="h-4 w-4 accent-primary"
                    />
                  </th>
                  <th className="px-3 py-2.5 text-left">Enabled</th>
                  <th className="px-3 py-2.5 text-left">Bundle</th>
                  <th className="px-3 py-2.5 text-left">Bot Label</th>
                  <th className="px-3 py-2.5 text-left">Base Price (GHS)</th>
                  <th className="px-3 py-2.5 text-left">Checkout Total (w/ fee)</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filteredItems.map((item) => (
                  <tr key={item.packageId} className="hover:bg-muted/30">
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(item.packageId)}
                        onChange={(e) => {
                          const next = new Set(selectedIds);
                          if (e.target.checked) next.add(item.packageId);
                          else next.delete(item.packageId);
                          setSelectedIds(next);
                        }}
                        className="h-4 w-4 accent-primary"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => updateItem(item.packageId, { enabled: !item.enabled })}
                        className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          item.enabled
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {item.enabled ? "Enabled" : "Disabled"}
                      </button>
                    </td>
                    <td className="px-3 py-2 font-medium">
                      {item.gbAmount} GB{" "}
                      <span className="text-xs text-muted-foreground">
                        (Retail: GHS {item.retailPriceGHS.toFixed(2)})
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <Input
                        className="h-8 w-36"
                        value={item.displayLabel}
                        onChange={(e) =>
                          updateItem(item.packageId, { displayLabel: e.target.value })
                        }
                      />
                    </td>
                    <td className="px-3 py-2">
                      <Input
                        type="number"
                        step="0.05"
                        min="0"
                        className="h-8 w-28"
                        value={item.priceGHS}
                        onChange={(e) =>
                          updateItem(item.packageId, { priceGHS: Number(e.target.value) || 0 })
                        }
                      />
                    </td>
                    <td className="px-3 py-2 font-semibold text-emerald-600 dark:text-emerald-400">
                      GHS {calcTotalWithFee(item.priceGHS, settings.feePercent).toFixed(2)}
                    </td>
                  </tr>
                ))}
                {filteredItems.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                      No active packages found for this network.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

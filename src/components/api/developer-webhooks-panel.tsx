"use client";

import * as React from "react";
import { Play, Plus, Trash2, Globe, Key } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/shared";
import { StatusBadge } from "@/components/status-badge";
import { useToast } from "@/components/toast";
import { formatDateTime } from "@/lib/types";

const DEFAULT_EVENTS = [
  "order.created",
  "order.processing",
  "order.completed",
  "order.failed",
  "order.cancelled",
  "report.not_received.submitted",
  "report.not_received.confirmed_sent",
  "report.not_received.resolved",
];

const ALL_EVENTS = [
  { id: "order.created", label: "order.created", desc: "Triggered when an order is first accepted" },
  { id: "order.processing", label: "order.processing", desc: "Triggered when fulfillment begins" },
  { id: "order.completed", label: "order.completed", desc: "Triggered when data bundle is delivered" },
  { id: "order.failed", label: "order.failed", desc: "Triggered if carrier rejects or delivery fails" },
  { id: "order.cancelled", label: "order.cancelled", desc: "Triggered if order is cancelled or refunded" },
  { id: "report.not_received.submitted", label: "report.not_received.submitted", desc: "Triggered when customer reports data bundle not received" },
  { id: "report.not_received.confirmed_sent", label: "report.not_received.confirmed_sent", desc: "Triggered when carrier confirms delivery with proof/evidence" },
  { id: "report.not_received.resolved", label: "report.not_received.resolved", desc: "Triggered when report is resolved, rejected, or refunded" },
];

export function DeveloperWebhooksPanel() {
  const { toast } = useToast();
  const [loading, setLoading] = React.useState(true);
  const [webhooks, setWebhooks] = React.useState<any[]>([]);
  const [credentials, setCredentials] = React.useState<any[]>([]);
  const [selectedId, setSelectedId] = React.useState<string | "NEW" | null>(null);

  const [name, setName] = React.useState("");
  const [url, setUrl] = React.useState("");
  const [credentialId, setCredentialId] = React.useState<string>("");
  const [active, setActive] = React.useState(true);
  const [selectedEvents, setSelectedEvents] = React.useState<string[]>(DEFAULT_EVENTS);

  const [saving, setSaving] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const [testing, setTesting] = React.useState(false);
  const [retryingId, setRetryingId] = React.useState<string | null>(null);
  const [newSecretAlert, setNewSecretAlert] = React.useState<string | null>(null);

  const applyFormFromWebhook = React.useCallback((hook: any | null) => {
    if (!hook) {
      setName("");
      setUrl("");
      setCredentialId("");
      setActive(true);
      setSelectedEvents(DEFAULT_EVENTS);
      return;
    }
    setName(hook.name || "");
    setUrl(hook.url || "");
    setCredentialId(hook.credentialId || "");
    setActive(Boolean(hook.active));
    setSelectedEvents(hook.events || DEFAULT_EVENTS);
  }, []);

  const load = React.useCallback(
    async (preferId?: string | null) => {
      setLoading(true);
      try {
        const [whRes, credRes] = await Promise.all([
          fetch("/api/developer/webhooks"),
          fetch("/api/developer/credentials").catch(() => null),
        ]);
        const whJson = await whRes.json();
        const list: any[] = Array.isArray(whJson.webhooks)
          ? whJson.webhooks
          : whJson.webhook
          ? [whJson.webhook]
          : [];
        setWebhooks(list);

        if (credRes && credRes.ok) {
          const credJson = await credRes.json();
          setCredentials(Array.isArray(credJson.credentials) ? credJson.credentials : []);
        }

        const targetId = preferId !== undefined ? preferId : selectedId;
        if (targetId === "NEW") {
          setSelectedId("NEW");
          applyFormFromWebhook(null);
        } else {
          const match = list.find((w) => w.id === targetId) || list[0] || null;
          if (match) {
            setSelectedId(match.id);
            applyFormFromWebhook(match);
          } else {
            setSelectedId("NEW");
            applyFormFromWebhook(null);
          }
        }
      } catch {
        toast("Failed to load webhook settings", "error");
      } finally {
        setLoading(false);
      }
    },
    [toast, selectedId, applyFormFromWebhook]
  );

  React.useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedWebhook = selectedId && selectedId !== "NEW" ? webhooks.find((w) => w.id === selectedId) || null : null;

  const handleSelectWebhook = (hook: any) => {
    setSelectedId(hook.id);
    applyFormFromWebhook(hook);
  };

  const handleStartNew = () => {
    setSelectedId("NEW");
    applyFormFromWebhook(null);
  };

  const handleSave = async (rotateSecret = false) => {
    if (!url.trim() || (!url.startsWith("http://") && !url.startsWith("https://"))) {
      toast("Please enter a valid http:// or https:// URL", "error");
      return;
    }

    if (
      rotateSecret &&
      !confirm("Rotating this secret will invalidate the current webhook secret immediately. Continue?")
    ) {
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/developer/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(selectedWebhook ? { id: selectedWebhook.id } : {}),
          name: name.trim() || null,
          credentialId: credentialId || null,
          url: url.trim(),
          events: selectedEvents,
          active,
          rotateSecret,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        toast(json.error ?? "Failed to save webhook", "error");
        return;
      }

      if (json.newSecret) {
        setNewSecretAlert(json.newSecret);
      }

      toast("Webhook configuration saved", "success");
      await load(json.webhook?.id ?? null);
    } catch {
      toast("Error saving webhook configuration", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedWebhook) return;
    if (!confirm(`Delete webhook "${selectedWebhook.name || selectedWebhook.url}"?`)) return;

    setDeleting(true);
    try {
      const res = await fetch(`/api/developer/webhooks?id=${encodeURIComponent(selectedWebhook.id)}`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) {
        toast(json.error ?? "Failed to delete webhook", "error");
        return;
      }
      toast("Webhook deleted", "success");
      await load(null);
    } catch {
      toast("Error deleting webhook", "error");
    } finally {
      setDeleting(false);
    }
  };

  const handleTest = async () => {
    if (!selectedWebhook) return;
    setTesting(true);
    try {
      const res = await fetch("/api/developer/webhooks/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ webhookId: selectedWebhook.id }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast(json.error ?? "Test delivery failed", "error");
        return;
      }

      if (json.success) {
        toast("Test webhook delivered successfully!", "success");
      } else {
        toast(
          `Test delivery returned HTTP ${json.delivery?.statusCode || "error"}: ${json.delivery?.error || "failed"}`,
          "error"
        );
      }
      await load(selectedWebhook.id);
    } catch {
      toast("Error sending test webhook", "error");
    } finally {
      setTesting(false);
    }
  };

  const handleRetry = async (deliveryId: string) => {
    setRetryingId(deliveryId);
    try {
      const res = await fetch("/api/developer/webhooks/retry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deliveryId }),
      });
      const json = await res.json();
      if (json.success) {
        toast("Webhook delivery succeeded on retry!", "success");
      } else {
        toast(`Retry failed: ${json.delivery?.error || "HTTP error"}`, "error");
      }
      await load(selectedWebhook?.id ?? null);
    } catch {
      toast("Failed to retry webhook", "error");
    } finally {
      setRetryingId(null);
    }
  };

  const toggleEvent = (eventId: string) => {
    if (selectedEvents.includes(eventId)) {
      setSelectedEvents(selectedEvents.filter((e) => e !== eventId));
    } else {
      setSelectedEvents([...selectedEvents, eventId]);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Spinner className="h-6 w-6 text-blue-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Secret notice banner if just generated */}
      {newSecretAlert && (
        <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-5 dark:border-emerald-800 dark:bg-emerald-950/20">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                New Webhook Secret Generated
              </p>
              <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">
                Use this secret to verify <code className="font-mono">X-Tskconnect-Signature</code> headers on incoming webhooks:
              </p>
              <code className="mt-2 block rounded-xl bg-slate-950 p-3 font-mono text-xs font-bold text-emerald-400 select-all">
                {newSecretAlert}
              </code>
            </div>
            <Button size="sm" variant="outline" onClick={() => setNewSecretAlert(null)}>
              Dismiss
            </Button>
          </div>
        </div>
      )}

      {/* Multi-webhook selector bar */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Configured Webhooks ({webhooks.length}/10)
            </h3>
            <p className="text-[11px] text-slate-400">
              Add separate webhooks for multiple websites on this account, or bind each webhook to a specific API key.
            </p>
          </div>
          {webhooks.length < 10 && (
            <Button size="sm" variant="outline" onClick={handleStartNew} className="gap-1.5 text-xs">
              <Plus className="h-3.5 w-3.5" /> Add Webhook
            </Button>
          )}
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {webhooks.map((w) => {
            const isSelected = selectedId === w.id;
            return (
              <button
                key={w.id}
                type="button"
                onClick={() => handleSelectWebhook(w)}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                  isSelected
                    ? "border-blue-600 bg-blue-50 text-blue-900 dark:border-blue-500 dark:bg-blue-950/30 dark:text-blue-200"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300"
                }`}
              >
                <Globe className="h-3.5 w-3.5 shrink-0" />
                <div className="max-w-[220px] truncate">
                  <span className="font-semibold">{w.name || w.url}</span>
                  <span className="ml-1.5 text-[10px] text-slate-400">
                    {w.credential ? `(${w.credential.name})` : "(All Keys)"}
                  </span>
                </div>
                <span
                  className={`h-2 w-2 rounded-full ${w.active ? "bg-emerald-500" : "bg-slate-400"}`}
                  title={w.active ? "Active" : "Disabled"}
                />
              </button>
            );
          })}
          {selectedId === "NEW" && (
            <div className="flex items-center gap-1.5 rounded-xl border border-dashed border-blue-500 bg-blue-50/50 px-3 py-2 text-xs font-semibold text-blue-700 dark:bg-blue-950/20 dark:text-blue-300">
              <Plus className="h-3.5 w-3.5" /> New Webhook
            </div>
          )}
        </div>
      </div>

      {/* Configuration Card */}
      <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold tracking-tight">
              {selectedWebhook ? `Edit Webhook${selectedWebhook.name ? `: ${selectedWebhook.name}` : ""}` : "Add New Webhook"}
            </h2>
            <p className="text-xs text-slate-500">
              Receive real-time HTTP POST notifications whenever an order status changes.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {selectedWebhook?.url && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleTest}
                disabled={testing}
                className="gap-1.5"
              >
                {testing ? <Spinner className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 text-blue-600" />}
                Test Endpoint
              </Button>
            )}
            {selectedWebhook && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleDelete}
                disabled={deleting}
                className="gap-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </Button>
            )}
            <Button
              size="sm"
              onClick={() => handleSave(false)}
              disabled={saving}
              className="bg-blue-600 text-white hover:bg-blue-700"
            >
              {saving ? <Spinner className="h-4 w-4" /> : selectedWebhook ? "Save Changes" : "Create Webhook"}
            </Button>
          </div>
        </div>

        <div className="mt-5 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Website / Label (optional)
              </label>
              <input
                type="text"
                placeholder="e.g. Website A, Main Store"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <Key className="h-3.5 w-3.5" /> API Key Scope
              </label>
              <select
                value={credentialId}
                onChange={(e) => setCredentialId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="">All API Keys (Global — receives events for all keys)</option>
                {credentials.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.keyPrefix}…) — {c.environment}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Endpoint URL (HTTPS recommended)
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-500 cursor-pointer">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                Enabled
              </label>
            </div>
            <input
              type="url"
              placeholder="https://yourwebsite.com/api/webhooks/tskconnect"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </div>

          {/* Subscribed events */}
          <div className="space-y-2 pt-2">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Subscribed Event Types
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {ALL_EVENTS.map((ev) => {
                const checked = selectedEvents.includes(ev.id);
                return (
                  <label
                    key={ev.id}
                    onClick={() => toggleEvent(ev.id)}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition ${
                      checked
                        ? "border-blue-500 bg-blue-50/40 dark:border-blue-500/30 dark:bg-blue-950/20"
                        : "border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {}}
                      className="mt-0.5 rounded border-slate-300 text-blue-600"
                    />
                    <div>
                      <p className="font-mono text-xs font-bold">{ev.label}</p>
                      <p className="text-[11px] text-slate-400">{ev.desc}</p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Secret & Rotation */}
          {selectedWebhook && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60 text-xs">
              <div>
                <p className="font-semibold text-slate-700 dark:text-slate-300">Signing Secret</p>
                <p className="mt-0.5 font-mono text-slate-500">{selectedWebhook.secretMasked || "Configured"}</p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleSave(true)}
                disabled={saving}
                className="text-xs"
              >
                Regenerate Secret
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Deliveries Table */}
      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-100 p-5 dark:border-slate-800">
          <h3 className="text-sm font-bold">Recent Webhook Deliveries</h3>
          <p className="text-xs text-slate-500">
            History of HTTP dispatches and response statuses{selectedWebhook ? ` for ${selectedWebhook.name || selectedWebhook.url}` : ""}.
          </p>
        </div>

        {!selectedWebhook?.deliveries || selectedWebhook.deliveries.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400">
            No webhook deliveries recorded yet. Trigger a test above to verify.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:border-slate-800">
                  <th className="py-3 pl-5 pr-3">Event</th>
                  <th className="py-3 px-3">Order</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">HTTP</th>
                  <th className="py-3 px-3">Latency</th>
                  <th className="py-3 px-3">Attempts</th>
                  <th className="py-3 px-3">Time</th>
                  <th className="py-3 pl-3 pr-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {selectedWebhook.deliveries.map((d: any) => (
                  <tr key={d.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                    <td className="py-3 pl-5 pr-3 font-mono font-bold text-slate-700 dark:text-slate-300">
                      {d.event}
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-500">
                      {d.orderId || "Test"}
                    </td>
                    <td className="py-3 px-3">
                      <StatusBadge status={d.status} />
                    </td>
                    <td className="py-3 px-3 font-mono">
                      {d.statusCode ? (
                        <span className={d.statusCode >= 200 && d.statusCode < 300 ? "text-emerald-600 font-bold" : "text-red-500 font-bold"}>
                          {d.statusCode}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-slate-500">
                      {d.responseTimeMs ? `${d.responseTimeMs}ms` : "—"}
                    </td>
                    <td className="py-3 px-3 text-slate-500">
                      {d.attempt} / {d.maxAttempts}
                    </td>
                    <td className="py-3 px-3 text-slate-500 whitespace-nowrap">
                      {formatDateTime(d.createdAt)}
                    </td>
                    <td className="py-3 pl-3 pr-5 text-right">
                      {d.status !== "SUCCESS" && (
                        <button
                          type="button"
                          onClick={() => handleRetry(d.id)}
                          disabled={retryingId === d.id}
                          className="font-semibold text-blue-600 hover:underline disabled:opacity-50"
                        >
                          {retryingId === d.id ? "Retrying…" : "Retry"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

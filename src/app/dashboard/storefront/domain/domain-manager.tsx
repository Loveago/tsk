"use client";

import * as React from "react";
import {
  Globe,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Copy,
  Check,
  ExternalLink,
  ShieldCheck,
  Server,
  Trash2,
  FileDown,
  Cloud,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/toast";

interface DomainManagerProps {
  initial: {
    slug: string;
    storeName: string;
    customDomain: string;
    customDomainStatus: string;
    customDomainVerifiedAt: string | null;
    customDomainError: string | null;
    preferredDomainMode: "DEFAULT" | "CUSTOM";
    defaultUrl: string;
    customUrl: string | null;
    primaryUrl: string;
  };
  dnsTargets: {
    vpsIp: string;
    storefrontDomain: string;
    cnameTarget: string;
  };
}

interface ProvisionState {
  supported: boolean;
  nginxConfigured: boolean;
  sslProvisioned: boolean;
  message: string;
  error?: string;
}

export function DomainManager({ initial, dnsTargets }: DomainManagerProps) {
  const { toast } = useToast();

  const [savedDomain, setSavedDomain] = React.useState(initial.customDomain);
  const [domainInput, setDomainInput] = React.useState(initial.customDomain);
  const [status, setStatus] = React.useState(initial.customDomainStatus);
  const [verifiedAt, setVerifiedAt] = React.useState(initial.customDomainVerifiedAt);
  const [domainError, setDomainError] = React.useState<string | null>(initial.customDomainError);
  const [preferredMode, setPreferredMode] = React.useState<"DEFAULT" | "CUSTOM">(
    initial.preferredDomainMode
  );
  const [customUrl, setCustomUrl] = React.useState<string | null>(initial.customUrl);
  const [provisioning, setProvisioning] = React.useState<ProvisionState | null>(null);

  const [saving, setSaving] = React.useState(false);
  const [verifying, setVerifying] = React.useState(false);
  const [removing, setRemoving] = React.useState(false);
  const [switchingMode, setSwitchingMode] = React.useState(false);
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null);

  const copyText = (key: string, value: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    toast("Copied to clipboard", "success");
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleSave = async () => {
    const cleaned = domainInput
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .replace(/\/.*$/, "");
    if (!cleaned) {
      toast("Enter a domain name, e.g. mystore.com", "error");
      return;
    }
    setSaving(true);
    setDomainError(null);
    try {
      const res = await fetch("/api/storefront/domain", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customDomain: cleaned }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "Failed to save domain.", "error");
        return;
      }
      setSavedDomain(data.storefront.customDomain || cleaned);
      setDomainInput(data.storefront.customDomain || cleaned);
      setStatus(data.storefront.customDomainStatus || "PENDING_DNS");
      setDomainError(data.storefront.customDomainError || null);
      setCustomUrl(data.urls?.customUrl || null);
      toast(data.message || "Domain saved!", "success");
    } catch {
      toast("Network error saving domain.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyAndProvision = async () => {
    const cleaned = (domainInput || savedDomain)
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .replace(/\/.*$/, "");
    if (!cleaned) {
      toast("Enter your domain name first.", "error");
      return;
    }
    setVerifying(true);
    setDomainError(null);
    try {
      const res = await fetch("/api/storefront/domain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customDomain: cleaned }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "Verification failed.", "error");
        return;
      }
      setSavedDomain(data.storefront.customDomain || cleaned);
      setDomainInput(data.storefront.customDomain || cleaned);
      setStatus(data.storefront.customDomainStatus);
      setVerifiedAt(data.storefront.customDomainVerifiedAt || null);
      setDomainError(data.storefront.customDomainError || null);
      setPreferredMode(data.storefront.preferredDomainMode || "DEFAULT");
      setCustomUrl(data.urls?.customUrl || null);
      setProvisioning(data.provisioning || null);

      if (data.verified && data.provisioning?.sslProvisioned) {
        toast("Domain verified, Nginx configured, and SSL certificate active!", "success");
      } else if (data.verified) {
        toast(data.message || "Domain verified!", "info");
      } else {
        toast(data.message || "DNS verification failed.", "error");
      }
    } catch {
      toast("Network error during domain verification.", "error");
    } finally {
      setVerifying(false);
    }
  };

  const handleSwitchMode = async (mode: "DEFAULT" | "CUSTOM") => {
    setSwitchingMode(true);
    try {
      const res = await fetch("/api/storefront/domain", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferredDomainMode: mode }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "Failed to switch primary address.", "error");
        return;
      }
      setPreferredMode(mode);
      toast(data.message || "Primary store address updated.", "success");
    } finally {
      setSwitchingMode(false);
    }
  };

  const handleDisconnect = async () => {
    if (!window.confirm(`Disconnect "${savedDomain}" from your storefront?`)) return;
    setRemoving(true);
    try {
      const res = await fetch("/api/storefront/domain", { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "Failed to disconnect domain.", "error");
        return;
      }
      setSavedDomain("");
      setDomainInput("");
      setStatus("NONE");
      setVerifiedAt(null);
      setDomainError(null);
      setCustomUrl(null);
      setPreferredMode("DEFAULT");
      setProvisioning(null);
      toast("Custom domain disconnected.", "info");
    } finally {
      setRemoving(false);
    }
  };

  const pdfHref = `/api/storefront/domain-guide-pdf${
    (domainInput || savedDomain).trim()
      ? `?domain=${encodeURIComponent((domainInput || savedDomain).trim())}`
      : ""
  }`;

  const isActive = status === "ACTIVE";

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <Globe className="h-5 w-5 text-violet-600 dark:text-violet-400" />
            Custom Domain &amp; SSL
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Connect your own domain to {initial.storeName}. When you click Verify, we automatically configure Nginx and install a free Let&apos;s Encrypt SSL certificate.
          </p>
        </div>
        <a
          href={pdfHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 shrink-0"
        >
          <FileDown className="h-3.5 w-3.5" />
          Download PDF Guide
        </a>
      </div>

      {/* Primary Domain Toggle */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => handleSwitchMode("DEFAULT")}
          disabled={switchingMode}
          className={`rounded-2xl border p-4 text-left transition cursor-pointer ${
            preferredMode === "DEFAULT"
              ? "border-violet-500 bg-violet-50/50 dark:bg-violet-500/10"
              : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Default Storefront Link
            </span>
            {preferredMode === "DEFAULT" && (
              <span className="rounded-full bg-violet-600 px-2 py-0.5 text-[10px] font-bold text-white">
                Primary
              </span>
            )}
          </div>
          <p className="mt-1.5 font-mono text-xs font-semibold text-slate-900 dark:text-white truncate">
            {initial.defaultUrl}
          </p>
        </button>

        <button
          type="button"
          onClick={() => savedDomain && handleSwitchMode("CUSTOM")}
          disabled={!savedDomain || switchingMode}
          className={`rounded-2xl border p-4 text-left transition ${
            preferredMode === "CUSTOM"
              ? "border-emerald-500 bg-emerald-50/50 dark:bg-emerald-500/10"
              : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
          } ${savedDomain ? "cursor-pointer hover:border-emerald-400" : "opacity-60 cursor-not-allowed"}`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Custom Domain
            </span>
            {isActive ? (
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                Active
              </span>
            ) : savedDomain ? (
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                Pending DNS
              </span>
            ) : null}
          </div>
          <p className="mt-1.5 font-mono text-xs font-semibold text-slate-900 dark:text-white truncate">
            {customUrl || (savedDomain ? `https://${savedDomain}` : "Not connected yet")}
          </p>
        </button>
      </div>

      {/* Connect & Verify Card */}
      <Card className="rounded-2xl border border-slate-200 dark:border-slate-800">
        <CardHeader>
          <CardTitle className="text-base font-bold">Connect &amp; Verify Your Domain</CardTitle>
          <CardDescription>
            Enter your domain without <code className="font-mono">https://</code> or <code className="font-mono">www.</code> (for example: <code className="font-mono">mybrand.com</code>).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              value={domainInput}
              onChange={(e) => setDomainInput(e.target.value)}
              placeholder="mybrand.com"
              className="font-mono text-sm"
            />
            <Button
              type="button"
              variant="outline"
              onClick={handleSave}
              disabled={saving || verifying}
              className="shrink-0"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
            </Button>
            <Button
              type="button"
              onClick={handleVerifyAndProvision}
              disabled={verifying || saving}
              className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white shrink-0"
            >
              {verifying ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Verifying &amp; Setting Up SSL...
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4" />
                  Verify &amp; Enable SSL
                </>
              )}
            </Button>
          </div>

          {/* 3-Step Auto-Provisioning Status */}
          {(savedDomain || provisioning) && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 pt-1">
              <div
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
                  isActive
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                    : "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400"
                }`}
              >
                <Globe className="h-4 w-4 shrink-0" />
                <span>1. DNS {isActive ? "Verified" : "Pending"}</span>
              </div>

              <div
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
                  provisioning?.nginxConfigured || isActive
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                    : "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400"
                }`}
              >
                <Server className="h-4 w-4 shrink-0" />
                <span>
                  2. Nginx {provisioning?.nginxConfigured ? "Configured" : isActive ? "Ready" : "Waiting"}
                </span>
              </div>

              <div
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
                  provisioning?.sslProvisioned
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                    : provisioning && !provisioning.sslProvisioned
                    ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
                    : "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400"
                }`}
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>
                  3. SSL{" "}
                  {provisioning?.sslProvisioned
                    ? "Active (HTTPS)"
                    : provisioning && !provisioning.sslProvisioned
                    ? "Retry Needed"
                    : "Auto on Verify"}
                </span>
              </div>
            </div>
          )}

          {domainError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <p>{domainError}</p>
            </div>
          )}

          {provisioning && !provisioning.sslProvisioned && provisioning.message && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <p>{provisioning.message}</p>
            </div>
          )}

          {isActive && savedDomain && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs dark:border-emerald-500/30 dark:bg-emerald-500/10">
              <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  <strong>https://{savedDomain}</strong> is connected
                  {verifiedAt ? ` (verified ${new Date(verifiedAt).toLocaleDateString()})` : ""}.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={`https://${savedDomain}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-bold text-emerald-700 hover:underline dark:text-emerald-300"
                >
                  Open Store <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={handleDisconnect}
                  disabled={removing}
                  className="h-7 gap-1 text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Disconnect
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recommended Registrar: Cloudflare DNS Setup */}
      <Card className="rounded-2xl border border-slate-200 dark:border-slate-800">
        <CardHeader>
          <CardTitle className="text-base font-bold flex items-center gap-2">
            <Cloud className="h-4 w-4 text-orange-500" />
            Cloudflare Setup Guide (Recommended)
          </CardTitle>
          <CardDescription>
            We recommend buying your domain on{" "}
            <a
              href="https://www.cloudflare.com/products/registrar/"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-orange-600 hover:underline dark:text-orange-400"
            >
              Cloudflare Registrar
            </a>{" "}
            for zero-markup domain pricing and fast DNS propagation.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-xs">
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-3 font-bold">Type</th>
                  <th className="py-2.5 px-3 font-bold">Name</th>
                  <th className="py-2.5 px-3 font-bold">Target / IPv4</th>
                  <th className="py-2.5 px-3 font-bold">Proxy Status (During Verify)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                <tr>
                  <td className="py-2.5 px-3 font-bold">A</td>
                  <td className="py-2.5 px-3">@</td>
                  <td className="py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => copyText("ip-root", dnsTargets.vpsIp)}
                      className="inline-flex items-center gap-1.5 font-bold text-slate-900 dark:text-white hover:text-violet-600 cursor-pointer"
                    >
                      {dnsTargets.vpsIp}
                      {copiedKey === "ip-root" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-slate-400" />
                      )}
                    </button>
                  </td>
                  <td className="py-2.5 px-3 font-sans text-slate-600 dark:text-slate-300">
                    <strong>DNS only</strong> (gray cloud) while verifying
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-bold">A</td>
                  <td className="py-2.5 px-3">www</td>
                  <td className="py-2.5 px-3">
                    <button
                      type="button"
                      onClick={() => copyText("ip-www", dnsTargets.vpsIp)}
                      className="inline-flex items-center gap-1.5 font-bold text-slate-900 dark:text-white hover:text-violet-600 cursor-pointer"
                    >
                      {dnsTargets.vpsIp}
                      {copiedKey === "ip-www" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-slate-400" />
                      )}
                    </button>
                  </td>
                  <td className="py-2.5 px-3 font-sans text-slate-600 dark:text-slate-300">
                    <strong>DNS only</strong> (gray cloud) while verifying
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <ol className="list-decimal list-inside space-y-1.5 text-slate-600 dark:text-slate-300 leading-relaxed">
            <li>Buy your domain from <strong>Cloudflare Registrar</strong> (or transfer DNS to Cloudflare).</li>
            <li>Add both <strong>A</strong> records above pointing to <code className="font-mono font-bold">{dnsTargets.vpsIp}</code> with Proxy set to <strong>DNS only (gray cloud)</strong>.</li>
            <li>Wait 1–3 minutes, enter your domain above, and click <strong>Verify &amp; Enable SSL</strong> — we automatically configure Nginx and issue your Let&apos;s Encrypt SSL certificate via Certbot.</li>
            <li><em>(Optional)</em> Once SSL shows <strong>Active (HTTPS)</strong>, you may switch Cloudflare back to <strong>Proxied (orange cloud)</strong> and set <strong>SSL/TLS → Overview → Full (strict)</strong>.</li>
          </ol>
        </CardContent>
      </Card>
    </div>
  );
}

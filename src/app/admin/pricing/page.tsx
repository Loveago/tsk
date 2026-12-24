"use client";

import * as React from "react";
import { PageHeader, EmptyState, Spinner } from "@/components/shared";
import {
  PricingProfileDialog,
  type PricingProfile,
} from "@/components/admin/pricing-profile-dialog";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label } from "@/components/ui/input";
import { useToast } from "@/components/toast";
import { formatGHS } from "@/lib/types";
import {
  Receipt,
  Pencil,
  Trash2,
  Plus,
  Star,
  Signal,
  Layers,
  ArrowRightLeft,
  Check,
  Power,
  RefreshCw,
  Sparkles,
  Users,
  Search,
  X,
} from "lucide-react";

interface AdminPackage {
  id: string;
  network: string;
  name: string;
  gbAmount: number;
  description: string | null;
  providerProductId: string | null;
  retailPriceGHS: number | null;
  active: boolean;
  sortOrder: number;
}

const NETWORKS = [
  {
    id: "MTN",
    label: "MTN",
    badge: "bg-yellow-100 text-yellow-800 dark:bg-yellow-500/20 dark:text-yellow-300",
    border: "border-yellow-400/40",
    accent: "text-amber-600 dark:text-amber-400",
    bgLight: "bg-yellow-50/50 dark:bg-yellow-500/5",
  },
  {
    id: "TELECEL",
    label: "Telecel",
    badge: "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300",
    border: "border-red-400/40",
    accent: "text-red-600 dark:text-red-400",
    bgLight: "bg-red-50/50 dark:bg-red-500/5",
  },
  {
    id: "AIRTELTIGO",
    label: "AT iShare",
    badge: "bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300",
    border: "border-blue-400/40",
    accent: "text-blue-600 dark:text-blue-400",
    bgLight: "bg-blue-50/50 dark:bg-blue-500/5",
  },
  {
    id: "AIRTELTIGO_BIGTIME",
    label: "AT Big Time",
    badge: "bg-cyan-100 text-cyan-800 dark:bg-cyan-500/20 dark:text-cyan-300",
    border: "border-cyan-400/40",
    accent: "text-cyan-600 dark:text-cyan-400",
    bgLight: "bg-cyan-50/50 dark:bg-cyan-500/5",
  },
] as const;

export default function AdminPricingPage() {
  const { toast } = useToast();
  const [profiles, setProfiles] = React.useState<PricingProfile[]>([]);
  const [packages, setPackages] = React.useState<AdminPackage[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [activeMainTab, setActiveMainTab] = React.useState<"rates" | "profiles">("rates");
  const [activeNetworkFilter, setActiveNetworkFilter] = React.useState<string>("ALL");

  // Profile Dialog
  const [profileDialogOpen, setProfileDialogOpen] = React.useState(false);
  const [editingProfile, setEditingProfile] = React.useState<PricingProfile | null>(null);

  // Quick Package Price Dialog
  const [editingPackage, setEditingPackage] = React.useState<AdminPackage | null>(null);
  const [packagePriceInput, setPackagePriceInput] = React.useState("");
  const [savingPackagePrice, setSavingPackagePrice] = React.useState(false);
  const [togglingProfileId, setTogglingProfileId] = React.useState<string | null>(null);
  const [promoPricing, setPromoPricing] = React.useState<{
    active: boolean;
    profileId: string | null;
    excludedUserIds: string[];
    excludedUsers: Array<{
      id: string;
      name: string | null;
      email: string;
      phone: string | null;
      role: string;
    }>;
  }>({ active: false, profileId: null, excludedUserIds: [], excludedUsers: [] });
  const [togglingPromo, setTogglingPromo] = React.useState(false);
  const [excludeDialogOpen, setExcludeDialogOpen] = React.useState(false);
  const [userSearchQuery, setUserSearchQuery] = React.useState("");
  const [userSearchResults, setUserSearchResults] = React.useState<
    Array<{ id: string; name: string | null; email: string; phone: string | null; role: string }>
  >([]);
  const [searchingUsers, setSearchingUsers] = React.useState(false);
  const [updatingExclusion, setUpdatingExclusion] = React.useState(false);

  // Per-profile selected network tab preview in cards
  const [profilePreviewNetwork, setProfilePreviewNetwork] = React.useState<Record<string, string>>({});

  const toggleProfileActive = async (p: PricingProfile) => {
    setTogglingProfileId(p.id);
    try {
      const nextActive = !p.active;
      const res = await fetch(`/api/admin/pricing/${p.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: nextActive }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast(json.error ?? "Failed to update profile", "error");
        return;
      }
      toast(
        nextActive
          ? `Pricing profile "${p.name}" enabled.`
          : `Pricing profile "${p.name}" disabled. Users on this profile cannot purchase data.`,
        "success"
      );
      setProfiles((prev) => prev.map((item) => (item.id === p.id ? { ...item, active: nextActive } : item)));
      load(true);
    } catch {
      toast("Failed to update profile", "error");
    } finally {
      setTogglingProfileId(null);
    }
  };

  const load = React.useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const pricingRes = await fetch("/api/admin/pricing");
      const pricingJson = await pricingRes.json();

      setProfiles(pricingJson.profiles ?? []);
      setPackages(pricingJson.packages ?? []);
      if (pricingJson.promoPricing) {
        setPromoPricing(pricingJson.promoPricing);
      }
    } catch {
      toast("Failed to load pricing data", "error");
    } finally {
      if (!silent) setLoading(false);
    }
  }, [toast]);

  React.useEffect(() => {
    load();
  }, [load]);

  const removeProfile = async (p: PricingProfile) => {
    if (p._count.users > 0) {
      return toast(`${p._count.users} user(s) still assigned to this profile`, "error");
    }
    if (!confirm(`Delete pricing profile "${p.name}"?`)) return;
    const res = await fetch(`/api/admin/pricing/${p.id}`, { method: "DELETE" });
    const json = await res.json();
    if (!res.ok) return toast(json.error ?? "Delete failed", "error");
    toast("Profile deleted", "success");
    load();
  };

  const openEditPackagePrice = (pkg: AdminPackage) => {
    setEditingPackage(pkg);
    setPackagePriceInput(pkg.retailPriceGHS != null ? String(pkg.retailPriceGHS) : "");
  };

  const savePackagePrice = async () => {
    if (!editingPackage) return;
    setSavingPackagePrice(true);
    try {
      const priceNum = packagePriceInput.trim() === "" ? null : Number(packagePriceInput);
      if (priceNum !== null && (isNaN(priceNum) || priceNum < 0)) {
        return toast("Please enter a valid price in GHS", "error");
      }

      const res = await fetch(`/api/admin/packages/${editingPackage.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...editingPackage,
          retailPriceGHS: priceNum,
        }),
      });
      const json = await res.json();
      if (!res.ok) return toast(json.error ?? "Update failed", "error");
      toast(`Updated ${editingPackage.network} ${editingPackage.gbAmount}GB price to ${priceNum != null ? formatGHS(priceNum) : "None"}`, "success");
      setPackages((prev) =>
        prev.map((p) => (p.id === editingPackage.id ? { ...p, retailPriceGHS: priceNum } : p))
      );
      setEditingPackage(null);
      load(true);
    } finally {
      setSavingPackagePrice(false);
    }
  };

  const togglePackageActive = async (pkg: AdminPackage) => {
    try {
      const res = await fetch(`/api/admin/packages/${pkg.id}/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: !pkg.active }),
      });
      const json = await res.json();
      if (!res.ok) return toast(json.error ?? "Failed to toggle package status", "error");
      toast(pkg.active ? `${pkg.name} disabled` : `${pkg.name} enabled`, "success");
      setPackages((prev) =>
        prev.map((p) => (p.id === pkg.id ? { ...p, active: !pkg.active } : p))
      );
      load(true);
    } catch {
      toast("Failed to toggle package status", "error");
    }
  };

  // O(1) package lookup map for comparison matrix
  const packageLookup = React.useMemo(() => {
    const map = new Map<string, AdminPackage>();
    for (const p of packages) {
      map.set(`${p.network}:${p.gbAmount}`, p);
    }
    return map;
  }, [packages]);

  // O(1) counts per network for filter pills
  const packageCountsByNetwork = React.useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of packages) {
      counts[p.network] = (counts[p.network] ?? 0) + 1;
    }
    return counts;
  }, [packages]);

  // Distinct GB amounts across all active packages
  const comparisonSizes = React.useMemo(() => {
    const sizes = new Set<number>();
    packages.forEach((p) => sizes.add(p.gbAmount));
    return Array.from(sizes).sort((a, b) => a - b);
  }, [packages]);

  // Network stats calculation
  const networkStats = React.useMemo(() => {
    return NETWORKS.map((n) => {
      const netPkgs = packages.filter((p) => p.network === n.id);
      const activePkgs = netPkgs.filter((p) => p.active);
      const prices = activePkgs
        .map((p) => p.retailPriceGHS)
        .filter((p): p is number => p != null && p > 0);
      const minPrice = prices.length ? Math.min(...prices) : null;
      const maxPrice = prices.length ? Math.max(...prices) : null;
      const oneGb = netPkgs.find((p) => p.gbAmount === 1);

      return {
        ...n,
        total: netPkgs.length,
        active: activePkgs.length,
        minPrice,
        maxPrice,
        oneGbPrice: oneGb?.retailPriceGHS ?? null,
      };
    });
  }, [packages]);

  // Filtered packages
  const filteredPackages = React.useMemo(() => {
    const list =
      activeNetworkFilter === "ALL"
        ? packages
        : packages.filter((p) => p.network === activeNetworkFilter);
    return [...list].sort((a, b) => {
      if (activeNetworkFilter === "ALL" && a.network !== b.network) {
        return a.network.localeCompare(b.network);
      }
      return a.gbAmount - b.gbAmount;
    });
  }, [packages, activeNetworkFilter]);

  const promoProfile = React.useMemo(
    () => profiles.find((p) => p.id === promoPricing.profileId) ?? null,
    [profiles, promoPricing.profileId]
  );

  const handleSetupPromo = async () => {
    setTogglingPromo(true);
    try {
      const res = await fetch("/api/admin/pricing/promo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ createDefaultPromo: true }),
      });
      const json = await res.json();
      if (!res.ok) return toast(json.error ?? "Failed to create promo profile", "error");
      toast("Promo Pricing profile created! Set your promo prices, then click Activate Promo.", "success");
      await load();
    } catch {
      toast("Failed to setup promo pricing", "error");
    } finally {
      setTogglingPromo(false);
    }
  };

  const handleTogglePromo = async () => {
    setTogglingPromo(true);
    try {
      const nextActive = !promoPricing.active;
      const res = await fetch("/api/admin/pricing/promo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: nextActive }),
      });
      const json = await res.json();
      if (!res.ok) return toast(json.error ?? "Failed to update promo pricing", "error");
      setPromoPricing({
        active: Boolean(json.active),
        profileId: json.profileId,
        excludedUserIds: json.excludedUserIds ?? [],
        excludedUsers: json.excludedUsers ?? [],
      });
      toast(
        json.active
          ? "Promo Pricing ACTIVATED! Everyone on the website now gets the promo prices."
          : "Promo Pricing DEACTIVATED! All users have returned to their previous pricing profiles.",
        "success"
      );
      await load();
    } catch {
      toast("Failed to toggle promo pricing", "error");
    } finally {
      setTogglingPromo(false);
    }
  };

  const handleSetAsPromo = async (profileId: string, name: string) => {
    setTogglingPromo(true);
    try {
      const res = await fetch("/api/admin/pricing/promo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId }),
      });
      const json = await res.json();
      if (!res.ok) return toast(json.error ?? "Failed to set promo profile", "error");
      setPromoPricing({
        active: Boolean(json.active),
        profileId: json.profileId,
        excludedUserIds: json.excludedUserIds ?? [],
        excludedUsers: json.excludedUsers ?? [],
      });
      toast(`"${name}" is now set as the Promo Pricing profile.`, "success");
    } catch {
      toast("Failed to set promo profile", "error");
    } finally {
      setTogglingPromo(false);
    }
  };

  const searchUsersForExclusion = React.useCallback(async (q: string) => {
    setSearchingUsers(true);
    try {
      const res = await fetch(`/api/admin/pricing/promo?search=${encodeURIComponent(q.trim())}`);
      const json = await res.json();
      if (res.ok) setUserSearchResults(json.users ?? []);
    } catch {
      // ignore
    } finally {
      setSearchingUsers(false);
    }
  }, []);

  React.useEffect(() => {
    if (!excludeDialogOpen) return;
    const t = setTimeout(() => {
      searchUsersForExclusion(userSearchQuery);
    }, 250);
    return () => clearTimeout(t);
  }, [excludeDialogOpen, userSearchQuery, searchUsersForExclusion]);

  const handleAddExcludedUser = async (userId: string) => {
    setUpdatingExclusion(true);
    try {
      const res = await fetch("/api/admin/pricing/promo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ addExcludedUserId: userId }),
      });
      const json = await res.json();
      if (!res.ok) return toast(json.error ?? "Failed to exclude user", "error");
      setPromoPricing({
        active: Boolean(json.active),
        profileId: json.profileId,
        excludedUserIds: json.excludedUserIds ?? [],
        excludedUsers: json.excludedUsers ?? [],
      });
      toast("User excluded from promo pricing.", "success");
    } catch {
      toast("Failed to exclude user", "error");
    } finally {
      setUpdatingExclusion(false);
    }
  };

  const handleRemoveExcludedUser = async (userId: string) => {
    setUpdatingExclusion(true);
    try {
      const res = await fetch("/api/admin/pricing/promo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ removeExcludedUserId: userId }),
      });
      const json = await res.json();
      if (!res.ok) return toast(json.error ?? "Failed to remove exclusion", "error");
      setPromoPricing({
        active: Boolean(json.active),
        profileId: json.profileId,
        excludedUserIds: json.excludedUserIds ?? [],
        excludedUsers: json.excludedUsers ?? [],
      });
      toast("User removed from exclusion list.", "success");
    } catch {
      toast("Failed to remove exclusion", "error");
    } finally {
      setUpdatingExclusion(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pricing & Network Rates"
        description="Configure distinct pricing across Ghana's 3 networks (MTN, Telecel, AirtelTigo) and reseller profiles."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => load()} title="Refresh pricing data">
              <RefreshCw className="h-4 w-4 mr-1" /> Refresh
            </Button>
            <Button
              onClick={() => {
                setEditingProfile(null);
                setProfileDialogOpen(true);
              }}
            >
              <Plus className="h-4 w-4 mr-1" /> New Pricing Profile
            </Button>
          </div>
        }
      />

      {/* Site-Wide Promo Pricing Control Card */}
      <div
        className={`rounded-2xl border p-4 shadow-sm transition-colors ${
          promoPricing.active
            ? "border-emerald-300 bg-emerald-50/70 dark:border-emerald-500/30 dark:bg-emerald-950/30"
            : "border-slate-200/80 bg-white dark:border-white/10 dark:bg-[#0d1526]"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                promoPricing.active
                  ? "bg-emerald-600 text-white"
                  : "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300"
              }`}
            >
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Site-Wide Promo Pricing
                </h3>
                {promoPricing.active ? (
                  <span className="inline-flex items-center rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white uppercase tracking-wider">
                    Active
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300 uppercase tracking-wider">
                    Inactive
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                {promoProfile
                  ? promoPricing.active
                    ? `Everyone on the website is currently using "${promoProfile.name}". Deactivating restores every user's previous pricing profile automatically.`
                    : `Profile "${promoProfile.name}" is ready. Edit its prices and click Activate Promo to apply it to everyone on the site.`
                  : "Create a Promo Pricing profile to set temporary site-wide promo rates that override all user pricing when activated."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!promoProfile ? (
              <Button
                type="button"
                size="sm"
                disabled={togglingPromo}
                onClick={handleSetupPromo}
                className="gap-1.5"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{togglingPromo ? "Creating..." : "Setup Promo Pricing"}</span>
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setExcludeDialogOpen(true)}
                  className="gap-1.5"
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>Excluded Users ({promoPricing.excludedUsers.length})</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditingProfile(promoProfile);
                    setProfileDialogOpen(true);
                  }}
                  className="gap-1.5"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Edit Promo Prices</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={togglingPromo}
                  onClick={handleTogglePromo}
                  className={
                    promoPricing.active
                      ? "gap-1.5 bg-rose-600 hover:bg-rose-700 text-white"
                      : "gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                  }
                >
                  <Power className="h-3.5 w-3.5" />
                  <span>
                    {togglingPromo
                      ? "Updating..."
                      : promoPricing.active
                      ? "Deactivate Promo"
                      : "Activate Promo"}
                  </span>
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* 4 Networks Distinct Rates Banner Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {networkStats.map((stat) => (
          <div
            key={stat.id}
            className={`rounded-2xl border p-4 transition-all ${stat.border} ${stat.bgLight} bg-white dark:bg-slate-900/60 shadow-sm`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Signal className={`h-4 w-4 ${stat.accent}`} />
                <h4 className="font-bold text-sm text-slate-900 dark:text-white">{stat.label}</h4>
              </div>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${stat.badge}`}>
                {stat.active} Active Bundles
              </span>
            </div>

            <div className="mt-3 flex items-baseline justify-between border-t border-slate-100 pt-3 dark:border-slate-800/80">
              <div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">1GB Base Rate</p>
                <p className="text-base font-bold text-slate-900 dark:text-white">
                  {stat.oneGbPrice != null ? formatGHS(stat.oneGbPrice) : "Not set"}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Range</p>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {stat.minPrice != null && stat.maxPrice != null
                    ? `${formatGHS(stat.minPrice)} – ${formatGHS(stat.maxPrice)}`
                    : "—"}
                </p>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Primary Section Switcher */}
      <div className="flex border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setActiveMainTab("rates")}
          className={`flex items-center gap-2 border-b-2 px-5 py-3 text-sm font-semibold transition-all ${
            activeMainTab === "rates"
              ? "border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400"
              : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800 dark:hover:text-slate-200"
          }`}
        >
          <ArrowRightLeft className="h-4 w-4" /> 3-Network Comparison & Rates
        </button>
        <button
          type="button"
          onClick={() => setActiveMainTab("profiles")}
          className={`flex items-center gap-2 border-b-2 px-5 py-3 text-sm font-semibold transition-all ${
            activeMainTab === "profiles"
              ? "border-brand-600 text-brand-600 dark:border-brand-400 dark:text-brand-400"
              : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800 dark:hover:text-slate-200"
          }`}
        >
          <Layers className="h-4 w-4" /> Pricing Profiles ({profiles.length})
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Spinner className="h-7 w-7 text-brand-600" />
        </div>
      ) : activeMainTab === "rates" ? (
        <div className="space-y-6">
          {/* Side-by-side Cross Network Comparison Matrix */}
          <div className="rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900 shadow-sm overflow-hidden">
            <div className="border-b border-slate-100 bg-slate-50/60 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    3-Network Price Comparison Matrix
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Compare retail prices side-by-side across MTN, Telecel, and AirtelTigo. Click any price to edit.
                  </p>
                </div>
                <span className="text-xs text-slate-400">
                  {comparisonSizes.length} bundle sizes configured
                </span>
              </div>
            </div>

            {comparisonSizes.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No packages configured yet. Create packages to populate the comparison matrix.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/30 text-left text-xs font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/20">
                      <th className="px-4 py-3">Bundle Size</th>
                      <th className="px-4 py-3 text-amber-700 dark:text-amber-400">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full bg-yellow-400" /> MTN Price
                        </span>
                      </th>
                      <th className="px-4 py-3 text-red-700 dark:text-red-400">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full bg-red-500" /> Telecel Price
                        </span>
                      </th>
                      <th className="px-4 py-3 text-blue-700 dark:text-blue-400">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full bg-blue-500" /> AT iShare
                        </span>
                      </th>
                      <th className="px-4 py-3 text-cyan-700 dark:text-cyan-400">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full bg-cyan-500" /> AT Big Time
                        </span>
                      </th>
                      <th className="px-4 py-3 text-right">Pricing Difference</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {comparisonSizes.map((gb) => {
                      const mtnPkg = packageLookup.get(`MTN:${gb}`);
                      const telecelPkg = packageLookup.get(`TELECEL:${gb}`);
                      const atPkg = packageLookup.get(`AIRTELTIGO:${gb}`);
                      const atBtPkg = packageLookup.get(`AIRTELTIGO_BIGTIME:${gb}`);

                      const rates = [
                        mtnPkg?.retailPriceGHS,
                        telecelPkg?.retailPriceGHS,
                        atPkg?.retailPriceGHS,
                        atBtPkg?.retailPriceGHS,
                      ].filter((r): r is number => r != null && r > 0);

                      const isDiff = rates.length > 1 && new Set(rates).size > 1;

                    

  return (
                        <tr key={gb} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                          <td className="px-4 py-3.5 font-bold text-slate-900 dark:text-white">
                            {gb} GB
                          </td>

                          {/* MTN */}
                          <td className="px-4 py-3.5">
                            {mtnPkg ? (
                              <button
                                type="button"
                                onClick={() => openEditPackagePrice(mtnPkg)}
                                className="group inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-yellow-50 hover:text-amber-700 dark:text-slate-200 dark:hover:bg-yellow-500/10 dark:hover:text-amber-400 border border-transparent hover:border-yellow-200"
                                title="Click to edit MTN price"
                              >
                                <span>{mtnPkg.retailPriceGHS != null ? formatGHS(mtnPkg.retailPriceGHS) : "—"}</span>
                                <Pencil className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity text-slate-400" />
                              </button>
                            ) : (
                              <span className="text-xs text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>

                          {/* Telecel */}
                          <td className="px-4 py-3.5">
                            {telecelPkg ? (
                              <button
                                type="button"
                                onClick={() => openEditPackagePrice(telecelPkg)}
                                className="group inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-red-50 hover:text-red-700 dark:text-slate-200 dark:hover:bg-red-500/10 dark:hover:text-red-400 border border-transparent hover:border-red-200"
                                title="Click to edit Telecel price"
                              >
                                <span>{telecelPkg.retailPriceGHS != null ? formatGHS(telecelPkg.retailPriceGHS) : "—"}</span>
                                <Pencil className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity text-slate-400" />
                              </button>
                            ) : (
                              <span className="text-xs text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>

                          {/* AirtelTigo iShare */}
                          <td className="px-4 py-3.5">
                            {atPkg ? (
                              <button
                                type="button"
                                onClick={() => openEditPackagePrice(atPkg)}
                                className="group inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-blue-50 hover:text-blue-700 dark:text-slate-200 dark:hover:bg-blue-500/10 dark:hover:text-blue-400 border border-transparent hover:border-blue-200"
                                title="Click to edit AT iShare price"
                              >
                                <span>{atPkg.retailPriceGHS != null ? formatGHS(atPkg.retailPriceGHS) : "—"}</span>
                                <Pencil className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity text-slate-400" />
                              </button>
                            ) : (
                              <span className="text-xs text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>

                          {/* AirtelTigo Big Time */}
                          <td className="px-4 py-3.5">
                            {atBtPkg ? (
                              <button
                                type="button"
                                onClick={() => openEditPackagePrice(atBtPkg)}
                                className="group inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-cyan-50 hover:text-cyan-700 dark:text-slate-200 dark:hover:bg-cyan-500/10 dark:hover:text-cyan-400 border border-transparent hover:border-cyan-200"
                                title="Click to edit AT Big Time price"
                              >
                                <span>{atBtPkg.retailPriceGHS != null ? formatGHS(atBtPkg.retailPriceGHS) : "—"}</span>
                                <Pencil className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity text-slate-400" />
                              </button>
                            ) : (
                              <span className="text-xs text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>

                          {/* Status / Difference */}
                          <td className="px-4 py-3.5 text-right">
                            {isDiff ? (
                              <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400">
                                Distinct Rates
                              </span>
                            ) : rates.length > 1 ? (
                              <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                                Flat Rates
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400">Single Network</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Network-specific Package Table with Quick Editing */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                Network Packages & Retail Prices
              </h3>

              {/* Filter by Network */}
              <div className="flex items-center space-x-1.5 bg-slate-100 p-1 rounded-xl dark:bg-slate-800/80">
                <button
                  type="button"
                  onClick={() => setActiveNetworkFilter("ALL")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                    activeNetworkFilter === "ALL"
                      ? "bg-white shadow text-slate-900 dark:bg-slate-700 dark:text-white"
                      : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  }`}
                >
                  All Networks ({packages.length})
                </button>
                {NETWORKS.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => setActiveNetworkFilter(n.id)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                      activeNetworkFilter === n.id
                        ? "bg-white shadow text-slate-900 dark:bg-slate-700 dark:text-white"
                        : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                    }`}
                  >
                    {n.label} ({packageCountsByNetwork[n.id] ?? 0})
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 text-left text-xs font-semibold text-slate-500 dark:border-slate-800">
                      <th className="px-4 py-3">Package Name</th>
                      <th className="px-4 py-3">Network</th>
                      <th className="px-4 py-3">Data Size</th>
                      <th className="px-4 py-3">Retail Price (GHS)</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredPackages.map((pkg) => {
                      const netMeta = NETWORKS.find((n) => n.id === pkg.network);
                    

  return (
                        <tr key={pkg.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                          <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                            {pkg.name}
                          </td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${netMeta?.badge}`}>
                              {pkg.network}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-semibold">{pkg.gbAmount} GB</td>
                          <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">
                            {pkg.retailPriceGHS != null ? formatGHS(pkg.retailPriceGHS) : "Not configured"}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                pkg.active
                                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400"
                                  : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                              }`}
                            >
                              {pkg.active ? "ACTIVE" : "INACTIVE"}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="flex justify-end gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openEditPackagePrice(pkg)}
                                className="h-8 gap-1 text-xs"
                              >
                                <Pencil className="h-3 w-3" /> Edit Price
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => togglePackageActive(pkg)}
                                className="h-8 gap-1 text-xs"
                                title={pkg.active ? "Deactivate package" : "Activate package"}
                              >
                                <Power className={`h-3 w-3 ${pkg.active ? "text-emerald-600" : "text-slate-400"}`} />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Profiles View with 3-Network Awareness */
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500">
              Pricing profiles allow configuring custom tiered data rates for Resellers and Wholesale accounts across each of the 3 networks.
            </p>
          </div>

          {profiles.length === 0 ? (
            <EmptyState
              icon={Receipt}
              title="No pricing profiles"
              description="Create one to assign to resellers or wholesale accounts."
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {profiles.map((p) => {
                const curNet = profilePreviewNetwork[p.id] || "MTN";
                const netTiers = p.networkTiers?.[curNet] ?? p.tiers ?? [];

              

  return (
                  <div
                    key={p.id}
                    className="rounded-2xl border border-slate-200/80 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 shadow-sm flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="font-semibold text-slate-900 dark:text-white">{p.name}</h3>
                            {p.isDefault && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-500/10 dark:text-amber-400">
                                <Star className="h-3 w-3" /> Default
                              </span>
                            )}
                            {promoPricing.profileId === p.id && (
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  promoPricing.active
                                    ? "bg-emerald-600 text-white"
                                    : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                                }`}
                              >
                                <Sparkles className="h-3 w-3" />
                                {promoPricing.active ? "Promo Active" : "Promo Profile"}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                            <span>{p.type}</span>
                            <span>·</span>
                            <span>{p._count.users} user{p._count.users === 1 ? "" : "s"}</span>
                            <span>·</span>
                            {p.active ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Active
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-500/10 dark:text-rose-400">
                                <span className="h-1.5 w-1.5 rounded-full bg-rose-500" /> Disabled
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {promoPricing.profileId !== p.id && !p.isDefault && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={togglingPromo}
                              onClick={() => handleSetAsPromo(p.id, p.name)}
                              title="Designate this profile as the Promo Pricing profile"
                              className="text-xs gap-1 text-amber-700 border-amber-200 hover:bg-amber-50 dark:text-amber-300 dark:border-amber-800/50"
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                              <span className="hidden sm:inline">Set Promo</span>
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => toggleProfileActive(p)}
                            disabled={togglingProfileId === p.id}
                            className={
                              p.active
                                ? "text-rose-600 border-rose-200 hover:bg-rose-50 hover:text-rose-700 dark:border-rose-900/50 dark:hover:bg-rose-950/40"
                                : "text-emerald-600 border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700 dark:border-emerald-900/50 dark:hover:bg-emerald-950/40"
                            }
                            title={p.active ? "Disable pricing profile (blocks user data purchases)" : "Enable pricing profile"}
                          >
                            {togglingProfileId === p.id ? (
                              <Spinner className="h-3.5 w-3.5" />
                            ) : (
                              <Power className={`h-3.5 w-3.5 ${p.active ? "text-rose-500" : "text-emerald-500"}`} />
                            )}
                            <span className="ml-1 text-xs font-semibold">{p.active ? "Disable" : "Enable"}</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditingProfile(p);
                              setProfileDialogOpen(true);
                            }}
                            title="Edit profile & rates"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => removeProfile(p)} title="Delete profile">
                            <Trash2 className="h-3.5 w-3.5 text-red-500" />
                          </Button>
                        </div>
                      </div>

                      {!p.active && (
                        <div className="mt-3 flex items-center gap-2 rounded-xl bg-rose-50/80 px-3 py-2 text-xs font-medium text-rose-800 dark:bg-rose-950/30 dark:text-rose-300 border border-rose-200/60 dark:border-rose-900/40">
                          <Power className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                          <span>Profile is disabled. Users on this pricing plan cannot purchase data.</span>
                        </div>
                      )}

                      {/* Network Switcher on the Card */}
                      <div className="mt-4 flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
                        <div className="flex space-x-1">
                          {NETWORKS.map((n) => {
                            const isSelected = curNet === n.id;
                            const count = (p.networkTiers?.[n.id] || []).length;
                          

  return (
                              <button
                                key={n.id}
                                type="button"
                                onClick={() =>
                                  setProfilePreviewNetwork((prev) => ({ ...prev, [p.id]: n.id }))
                                }
                                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                                  isSelected
                                    ? n.badge
                                    : "text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                                }`}
                              >
                                {n.label} {count > 0 ? `(${count})` : ""}
                              </button>
                            );
                          })}
                        </div>
                        <span className="text-[11px] text-slate-400">
                          {curNet} Rates
                        </span>
                      </div>

                      {/* Tiers for the selected network */}
                      <div className="mt-3">
                        {netTiers.length === 0 ? (
                          <p className="py-4 text-center text-xs text-slate-400">
                            No distinct tiers set for {curNet} (falls back to default package retail).
                          </p>
                        ) : (
                          <div className="grid grid-cols-3 gap-2 text-xs sm:grid-cols-4">
                            {netTiers.map((t) => (
                              <div
                                key={`${t.gbAmount}-${t.priceGHS}`}
                                className="rounded-xl bg-slate-50 px-2.5 py-2 text-center dark:bg-slate-800/80 border border-slate-100 dark:border-slate-800"
                              >
                                <p className="font-semibold text-slate-900 dark:text-white">{t.gbAmount}GB</p>
                                <p className="text-slate-500 dark:text-slate-400">{formatGHS(t.priceGHS)}</p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Edit Pricing Profile Dialog */}
      <PricingProfileDialog
        open={profileDialogOpen}
        onClose={() => setProfileDialogOpen(false)}
        profile={editingProfile}
        onSaved={() => load(true)}
      />

      {/* Quick Edit Package Price Dialog */}
      <Dialog
        open={!!editingPackage}
        onClose={() => setEditingPackage(null)}
        title={editingPackage ? `Edit Price: ${editingPackage.network} ${editingPackage.gbAmount}GB` : "Edit Price"}
      >
        <div className="space-y-4 text-sm">
          <p className="text-xs text-slate-500">
            Update the retail price for <strong>{editingPackage?.name}</strong>. This rate applies to all users on standard retail pricing.
          </p>

          <div className="space-y-1.5">
            <Label>Retail Price (GH₵)</Label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-2.5 text-xs font-semibold text-slate-400">
                GH₵
              </span>
              <Input
                type="number"
                step="0.01"
                min="0"
                placeholder="e.g. 3.50"
                value={packagePriceInput}
                onChange={(e) => setPackagePriceInput(e.target.value)}
                className="pl-10 text-base font-bold"
                autoFocus
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setEditingPackage(null)} disabled={savingPackagePrice}>
              Cancel
            </Button>
            <Button onClick={savePackagePrice} disabled={savingPackagePrice}>
              {savingPackagePrice && <Spinner className="mr-1.5" />} Save Price
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Exclude Users from Promo Pricing Dialog */}
      <Dialog
        open={excludeDialogOpen}
        onClose={() => !updatingExclusion && setExcludeDialogOpen(false)}
        title="Exclude Users from Promo Pricing"
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-500 dark:text-slate-400">
            Users added here will keep their own assigned pricing profile even while Promo Pricing is active.
          </p>

          <div className="space-y-2">
            <Label>Search Users to Exclude</Label>
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                type="text"
                value={userSearchQuery}
                onChange={(e) => setUserSearchQuery(e.target.value)}
                placeholder="Search by name, email, or phone..."
                className="pl-8 text-xs"
              />
            </div>

            <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 dark:border-white/10 divide-y divide-slate-100 dark:divide-white/5">
              {searchingUsers ? (
                <div className="p-3 text-center text-slate-500">Searching users...</div>
              ) : userSearchResults.length === 0 ? (
                <div className="p-3 text-center text-slate-500">No matching users found.</div>
              ) : (
                userSearchResults.map((u) => {
                  const isExcluded = promoPricing.excludedUserIds.includes(u.id);
                  return (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-2 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">
                          {u.name || u.email}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {u.email} {u.phone ? `• ${u.phone}` : ""} ({u.role})
                        </p>
                      </div>
                      {isExcluded ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={updatingExclusion}
                          onClick={() => handleRemoveExcludedUser(u.id)}
                          className="h-7 px-2 text-[11px] text-rose-600 border-rose-200"
                        >
                          Remove
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={updatingExclusion}
                          onClick={() => handleAddExcludedUser(u.id)}
                          className="h-7 px-2 text-[11px]"
                        >
                          Exclude
                        </Button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-white/10">
            <Label>Currently Excluded ({promoPricing.excludedUsers.length})</Label>
            {promoPricing.excludedUsers.length === 0 ? (
              <p className="text-slate-500">No users excluded. Promo pricing applies to everyone.</p>
            ) : (
              <div className="max-h-40 overflow-y-auto flex flex-wrap gap-1.5">
                {promoPricing.excludedUsers.map((u) => (
                  <span
                    key={u.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-800 dark:border-white/10 dark:bg-white/5 dark:text-slate-200"
                  >
                    <span>{u.name || u.email}</span>
                    <button
                      type="button"
                      disabled={updatingExclusion}
                      onClick={() => handleRemoveExcludedUser(u.id)}
                      className="text-slate-400 hover:text-rose-600"
                      title="Remove exclusion"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setExcludeDialogOpen(false)}
            >
              Done
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

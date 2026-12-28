"use client";

import { useEffect, useState, useMemo } from "react";
import {
  Share2,
  Copy,
  Check,
  Users,
  DollarSign,
  TrendingUp,
  Package,
  Layers,
  ArrowRight,
  Info,
  QrCode,
  Edit2,
  Save,
  RotateCcw,
  Sparkles,
  ShieldCheck,
  CheckCircle2,
  Zap,
  Wallet,
  ArrowDownToLine,
  ArrowRightLeft,
  Smartphone,
  Clock,
  AlertCircle,
  Plus,
  Trash2,
  Star,
  Tag,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useToast } from "@/components/toast";
import { Spinner } from "@/components/shared";

interface SubAgent {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  joinedAt: string;
  orderCount: number;
  tierLevel: number;
  affiliateProfileId?: string | null;
  affiliateProfileName?: string | null;
}

interface AffiliateProfile {
  id: string;
  name: string;
  isDefault: boolean;
  priceCount: number;
  assignedCount: number;
  createdAt: string;
  updatedAt: string;
}

interface Commission {
  id: string;
  amount: number;
  subAgentCost: number;
  agentCost: number;
  tierLevel: number;
  status: string;
  createdAt: string;
  sourceUserName: string;
  orderId: number;
  network?: string;
  gbAmount?: number;
}

interface Withdrawal {
  id: string;
  amount: number;
  fee: number;
  netAmount: number;
  payoutMethod: "MOMO" | "MAIN_WALLET";
  network: string | null;
  momoNumber: string | null;
  accountName: string | null;
  status: string;
  reference: string | null;
  note: string | null;
  adminNote: string | null;
  createdAt: string;
}

interface OverviewData {
  affiliateCode: string;
  affiliatePortalOrigin?: string | null;
  affiliateBalance: number;
  heldAffiliateBalance: number;
  availableAffiliateBalance: number;
  storefrontBalance?: number;
  mainBalance: number;
  directSubAgentsCount: number;
  totalCommissionsEarned: number;
  totalCommissionsCount: number;
  totalWithdrawn: number;
  hasPendingWithdrawal: boolean;
  pendingWithdrawalAmount: number;
  downlineCount: number;
  downline: SubAgent[];
  recentCommissions: Commission[];
  withdrawals: Withdrawal[];
}

interface PricingPackage {
  packageId: string;
  network: string;
  name: string;
  gbAmount: number;
  retailPriceGHS?: number | null;
  agentCost: number;
  subAgentWholesalePrice: number;
  profitMargin: number;
  isCustomized: boolean;
}

type TabType = "pricing" | "earnings" | "subagents" | "commissions" | "guide";

export default function AffiliateDashboardPage() {
  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<TabType>("earnings");
  const [loading, setLoading] = useState(true);
  const [savingPrices, setSavingPrices] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  // Overview data
  const [overview, setOverview] = useState<OverviewData | null>(null);

  // Pricing profiles & sheet
  const [profiles, setProfiles] = useState<AffiliateProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [loadingProfileSheet, setLoadingProfileSheet] = useState(false);
  const [showCreateProfile, setShowCreateProfile] = useState(false);
  const [newProfileName, setNewProfileName] = useState("");
  const [cloneFromProfileId, setCloneFromProfileId] = useState<string>("");
  const [creatingProfile, setCreatingProfile] = useState(false);
  const [editingProfileName, setEditingProfileName] = useState(false);
  const [renameProfileInput, setRenameProfileInput] = useState("");
  const [updatingProfile, setUpdatingProfile] = useState(false);
  const [assigningSubAgentId, setAssigningSubAgentId] = useState<string | null>(null);

  const [pricingSheet, setPricingSheet] = useState<PricingPackage[]>([]);
  const [editedPrices, setEditedPrices] = useState<Record<string, number>>({});
  const [selectedNetwork, setSelectedNetwork] = useState<string>("ALL");

  // Code editor state
  const [isEditingCode, setIsEditingCode] = useState(false);
  const [customCodeInput, setCustomCodeInput] = useState("");
  const [savingCode, setSavingCode] = useState(false);

  // Withdrawal form state
  const [withdrawalMethod, setWithdrawalMethod] = useState<"MAIN_WALLET" | "MOMO">("MAIN_WALLET");
  const [withdrawAmount, setWithdrawAmount] = useState<string>("");
  const [momoNetwork, setMomoNetwork] = useState<string>("MTN");
  const [momoNumber, setMomoNumber] = useState<string>("");
  const [accountName, setAccountName] = useState<string>("");
  const [submittingWithdrawal, setSubmittingWithdrawal] = useState(false);

  const applyPricingSheet = (sheet: PricingPackage[]) => {
    setPricingSheet(sheet);
    const initialMap: Record<string, number> = {};
    sheet.forEach((p) => {
      initialMap[p.packageId] = p.subAgentWholesalePrice;
    });
    setEditedPrices(initialMap);
  };

  const loadProfileSheet = async (profileId: string) => {
    setLoadingProfileSheet(true);
    try {
      const res = await fetch(`/api/affiliate/pricing?profileId=${encodeURIComponent(profileId)}`);
      if (res.ok) {
        const json = await res.json();
        applyPricingSheet(json.sheet || []);
      } else {
        toast("Failed to load profile pricing sheet.", "error");
      }
    } catch {
      toast("Network error loading profile pricing.", "error");
    } finally {
      setLoadingProfileSheet(false);
    }
  };

  // Load overview, profiles & pricing
  const loadData = async () => {
    try {
      const [overviewRes, profilesRes] = await Promise.all([
        fetch("/api/affiliate"),
        fetch("/api/affiliate/profiles"),
      ]);

      if (overviewRes.ok) {
        const overviewJson = await overviewRes.json();
        setOverview(overviewJson);
        setCustomCodeInput(overviewJson.affiliateCode || "");
      }

      let activeProfileId: string | null = selectedProfileId;
      if (profilesRes.ok) {
        const profilesJson = await profilesRes.json();
        const loadedProfiles: AffiliateProfile[] = profilesJson.profiles || [];
        setProfiles(loadedProfiles);
        if (!activeProfileId || !loadedProfiles.some((p) => p.id === activeProfileId)) {
          const def = loadedProfiles.find((p) => p.isDefault) || loadedProfiles[0];
          activeProfileId = def?.id ?? null;
          setSelectedProfileId(activeProfileId);
        }
      }

      const pricingUrl = activeProfileId
        ? `/api/affiliate/pricing?profileId=${encodeURIComponent(activeProfileId)}`
        : "/api/affiliate/pricing";
      const pricingRes = await fetch(pricingUrl);
      if (pricingRes.ok) {
        const pricingJson = await pricingRes.json();
        applyPricingSheet(pricingJson.sheet || []);
      }
    } catch (err) {
      console.error("Failed to load affiliate details:", err);
      toast("Failed to load affiliate data.", "error");
    } finally {
      setLoading(false);
    }
  };

  const handleSelectProfile = async (profileId: string) => {
    if (profileId === selectedProfileId) return;
    setSelectedProfileId(profileId);
    setEditingProfileName(false);
    await loadProfileSheet(profileId);
  };

  const handleCreateProfile = async () => {
    const name = newProfileName.trim();
    if (name.length < 2) {
      toast("Profile name must be at least 2 characters.", "error");
      return;
    }
    setCreatingProfile(true);
    try {
      const res = await fetch("/api/affiliate/profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          cloneFromProfileId: cloneFromProfileId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "Failed to create pricing profile.", "error");
        return;
      }
      setProfiles(data.profiles || []);
      setNewProfileName("");
      setCloneFromProfileId("");
      setShowCreateProfile(false);
      if (data.profile?.id) {
        setSelectedProfileId(data.profile.id);
        await loadProfileSheet(data.profile.id);
      }
      toast(`Created pricing profile "${name}"!`, "success");
    } catch {
      toast("Network error while creating pricing profile.", "error");
    } finally {
      setCreatingProfile(false);
    }
  };

  const handleRenameProfile = async () => {
    if (!selectedProfileId) return;
    const name = renameProfileInput.trim();
    if (name.length < 2) {
      toast("Profile name must be at least 2 characters.", "error");
      return;
    }
    setUpdatingProfile(true);
    try {
      const res = await fetch(`/api/affiliate/profiles/${encodeURIComponent(selectedProfileId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "Failed to rename profile.", "error");
        return;
      }
      setProfiles(data.profiles || []);
      setEditingProfileName(false);
      toast("Profile renamed!", "success");
    } catch {
      toast("Network error while renaming profile.", "error");
    } finally {
      setUpdatingProfile(false);
    }
  };

  const handleSetDefaultProfile = async () => {
    if (!selectedProfileId) return;
    setUpdatingProfile(true);
    try {
      const res = await fetch(`/api/affiliate/profiles/${encodeURIComponent(selectedProfileId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isDefault: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "Failed to set default profile.", "error");
        return;
      }
      setProfiles(data.profiles || []);
      toast("Default pricing profile updated!", "success");
    } catch {
      toast("Network error while updating default profile.", "error");
    } finally {
      setUpdatingProfile(false);
    }
  };

  const handleDeleteProfile = async () => {
    if (!selectedProfileId) return;
    const active = profiles.find((p) => p.id === selectedProfileId);
    if (!active || active.isDefault) return;
    if (
      !window.confirm(
        `Delete pricing profile "${active.name}"? Any sub-agents assigned to it will revert to your default pricing.`
      )
    ) {
      return;
    }
    setUpdatingProfile(true);
    try {
      const res = await fetch(`/api/affiliate/profiles/${encodeURIComponent(selectedProfileId)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "Failed to delete profile.", "error");
        return;
      }
      const nextProfiles: AffiliateProfile[] = data.profiles || [];
      setProfiles(nextProfiles);
      const nextActive = nextProfiles.find((p) => p.isDefault) || nextProfiles[0];
      setSelectedProfileId(nextActive?.id ?? null);
      if (nextActive) await loadProfileSheet(nextActive.id);
      const ovRes = await fetch("/api/affiliate");
      if (ovRes.ok) setOverview(await ovRes.json());
      toast(`Deleted pricing profile "${active.name}".`, "success");
    } catch {
      toast("Network error while deleting profile.", "error");
    } finally {
      setUpdatingProfile(false);
    }
  };

  const handleAssignSubAgentProfile = async (subAgentId: string, profileId: string) => {
    setAssigningSubAgentId(subAgentId);
    try {
      const res = await fetch("/api/affiliate/downlines/assign-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subAgentId,
          profileId: profileId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "Failed to assign pricing profile.", "error");
        return;
      }
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              downline: prev.downline.map((sa) =>
                sa.id === subAgentId
                  ? {
                      ...sa,
                      affiliateProfileId: data.affiliateProfileId,
                      affiliateProfileName: data.affiliateProfileName,
                    }
                  : sa
              ),
            }
          : prev
      );
      const profRes = await fetch("/api/affiliate/profiles");
      if (profRes.ok) {
        const profJson = await profRes.json();
        setProfiles(profJson.profiles || []);
      }
      toast(
        data.affiliateProfileName
          ? `Assigned "${data.affiliateProfileName}" profile.`
          : "Reverted to default pricing profile.",
        "success"
      );
    } catch {
      toast("Network error while assigning profile.", "error");
    } finally {
      setAssigningSubAgentId(null);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const linkBase = overview?.affiliatePortalOrigin || origin;
  const affiliateUrl = overview?.affiliateCode
    ? `${linkBase}/register?ref=${overview.affiliateCode}`
    : "";

  const handleCopyLink = () => {
    if (!affiliateUrl) return;
    navigator.clipboard.writeText(affiliateUrl);
    setCopiedLink(true);
    toast("Affiliate registration link copied to clipboard!", "success");
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleCopyCode = () => {
    if (!overview?.affiliateCode) return;
    navigator.clipboard.writeText(overview.affiliateCode);
    setCopiedCode(true);
    toast("Affiliate code copied!", "success");
    setTimeout(() => setCopiedCode(false), 2500);
  };

  const handleSaveCode = async () => {
    const trimmed = customCodeInput.trim().toUpperCase();
    if (!trimmed || trimmed.length < 3) {
      toast("Code must be at least 3 characters.", "error");
      return;
    }

    try {
      setSavingCode(true);
      const res = await fetch("/api/affiliate", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ affiliateCode: trimmed }),
      });

      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "Failed to update affiliate code.", "error");
        return;
      }

      setOverview((prev) => (prev ? { ...prev, affiliateCode: data.affiliateCode } : null));
      setIsEditingCode(false);
      toast("Affiliate code updated successfully!", "success");
    } catch {
      toast("Network error while updating code.", "error");
    } finally {
      setSavingCode(false);
    }
  };

  const handlePriceChange = (packageId: string, val: string) => {
    const num = parseFloat(val);
    setEditedPrices((prev) => ({
      ...prev,
      [packageId]: isNaN(num) ? 0 : num,
    }));
  };

  const handleBulkMarkup = (markupGHS: number) => {
    setEditedPrices((prev) => {
      const next = { ...prev };
      pricingSheet.forEach((pkg) => {
        if (selectedNetwork === "ALL" || pkg.network.toUpperCase() === selectedNetwork.toUpperCase()) {
          const newPrice = Math.round((pkg.agentCost + markupGHS) * 100) / 100;
          next[pkg.packageId] = newPrice;
        }
      });
      return next;
    });
    toast(`Applied +GHS ${markupGHS.toFixed(2)} markup to ${selectedNetwork} packages`, "info");
  };

  const handleResetToCost = () => {
    setEditedPrices((prev) => {
      const next = { ...prev };
      pricingSheet.forEach((pkg) => {
        if (selectedNetwork === "ALL" || pkg.network.toUpperCase() === selectedNetwork.toUpperCase()) {
          next[pkg.packageId] = pkg.agentCost;
        }
      });
      return next;
    });
    toast(`Reset prices to your wholesale cost for ${selectedNetwork} packages`, "info");
  };

  const handleSavePricing = async () => {
    try {
      setSavingPrices(true);
      const payload = Object.entries(editedPrices).map(([packageId, priceGHS]) => ({
        packageId,
        priceGHS,
      }));

      const res = await fetch("/api/affiliate/pricing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId: selectedProfileId, prices: payload }),
      });

      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "Failed to save prices.", "error");
        return;
      }

      // Refresh pricing sheet & profile counts
      if (data.sheet) {
        applyPricingSheet(data.sheet);
      }
      const profRes = await fetch("/api/affiliate/profiles");
      if (profRes.ok) {
        const profJson = await profRes.json();
        setProfiles(profJson.profiles || []);
      }

      const activeName = profiles.find((p) => p.id === selectedProfileId)?.name;
      toast(
        activeName
          ? `Saved pricing for "${activeName}"!`
          : "Sub-agent wholesale pricing updated successfully!",
        "success"
      );
    } catch {
      toast("Network error while saving pricing sheet.", "error");
    } finally {
      setSavingPrices(false);
    }
  };

  const handleWithdrawalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = parseFloat(withdrawAmount);
    if (isNaN(amountNum) || amountNum <= 0) {
      toast("Please enter a valid withdrawal amount.", "error");
      return;
    }

    if (amountNum < 5) {
      toast("Minimum withdrawal amount is GHS 5.00.", "error");
      return;
    }

    if (amountNum > (overview?.availableAffiliateBalance ?? 0)) {
      toast("Amount exceeds your available affiliate earnings balance.", "error");
      return;
    }

    if (withdrawalMethod === "MOMO") {
      const cleanMomo = momoNumber.replace(/\D/g, "");
      if (cleanMomo.length !== 10 || !cleanMomo.startsWith("0") || !accountName.trim()) {
        toast("Please provide a valid 10-digit Mobile Money phone number (e.g. 0241234567) and account name.", "error");
        return;
      }
    }

    try {
      setSubmittingWithdrawal(true);
      const res = await fetch("/api/affiliate/withdraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: amountNum,
          payoutMethod: withdrawalMethod,
          network: momoNetwork,
          momoNumber: momoNumber.trim(),
          accountName: accountName.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        toast(data.error || "Failed to process withdrawal.", "error");
        return;
      }

      toast(
        withdrawalMethod === "MAIN_WALLET"
          ? "GHS " + amountNum.toFixed(2) + " successfully transferred to your main wallet balance!"
          : "Withdrawal request submitted for payout review.",
        "success"
      );

      setWithdrawAmount("");
      setMomoNumber("");
      setAccountName("");
      await loadData();
    } catch {
      toast("Network error while submitting withdrawal.", "error");
    } finally {
      setSubmittingWithdrawal(false);
    }
  };

  const filteredPackages = useMemo(() => {
    if (selectedNetwork === "ALL") return pricingSheet;
    return pricingSheet.filter(
      (p) => p.network.toUpperCase() === selectedNetwork.toUpperCase()
    );
  }, [pricingSheet, selectedNetwork]);

  if (loading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Spinner className="h-8 w-8 text-emerald-500" />
      </div>
    );
  }

  const affiliateBal = overview?.affiliateBalance ?? 0;
  const availableBalance = overview?.availableAffiliateBalance ?? 0;

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-slate-900 dark:text-white sm:text-3xl flex items-center gap-2.5">
            <Share2 className="h-7 w-7 text-emerald-500" />
            Affiliate & Sub-Agent Network
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-2xl">
            Recruit partner agents with your referral link, set wholesale prices for your downline,
            and manage your affiliate earnings in your dedicated earnings wallet.
          </p>
        </div>
      </div>

      {/* Referral Hub Card */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900 border border-slate-800 p-6 sm:p-8 shadow-xl text-white">
        <div className="absolute top-0 right-0 -mr-16 -mt-16 w-64 h-64 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 border border-emerald-500/30 px-3 py-1 text-xs font-bold text-emerald-300">
                <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                Your Referral Program Link
              </span>
              <h2 className="text-xl sm:text-2xl font-black text-white mt-2">
                Invite Sub-Agents to Sign Up Under You
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-1">
                Any agent who registers using this link is locked as your sub-agent.
              </p>
            </div>

            <div className="flex items-center gap-2 bg-slate-900/90 border border-white/10 rounded-2xl p-2 px-3">
              <span className="text-xs font-semibold text-slate-400">Affiliate Code:</span>
              {isEditingCode ? (
                <div className="flex items-center gap-1.5">
                  <Input
                    value={customCodeInput}
                    onChange={(e) => setCustomCodeInput(e.target.value.toUpperCase())}
                    className="h-8 w-28 uppercase text-xs font-mono font-black bg-slate-950 text-emerald-400 border-emerald-500/40"
                    placeholder="CODE"
                  />
                  <Button
                    size="sm"
                    className="h-8 px-2 bg-emerald-500 hover:bg-emerald-600 text-slate-950 text-xs font-bold"
                    onClick={handleSaveCode}
                    disabled={savingCode}
                  >
                    {savingCode ? <Spinner className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 px-2 text-slate-400 hover:text-white text-xs"
                    onClick={() => {
                      setIsEditingCode(false);
                      setCustomCodeInput(overview?.affiliateCode || "");
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="font-mono font-black text-emerald-400 text-base tracking-wider">
                    {overview?.affiliateCode}
                  </span>
                  <button
                    onClick={() => setIsEditingCode(true)}
                    className="p-1 hover:bg-white/10 rounded text-slate-400 hover:text-white transition"
                    title="Edit custom code"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={handleCopyCode}
                    className="p-1 hover:bg-white/10 rounded text-slate-400 hover:text-white transition"
                    title="Copy code"
                  >
                    {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Share Link Bar */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Input
                readOnly
                value={affiliateUrl}
                className="h-12 bg-slate-950/80 border-white/15 text-white font-mono text-xs sm:text-sm pl-4 pr-12 rounded-xl focus:border-emerald-500"
              />
            </div>
            <Button
              onClick={handleCopyLink}
              className="h-12 px-6 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black shadow-lg shadow-emerald-500/20 gap-2 shrink-0"
            >
              {copiedLink ? (
                <>
                  <Check className="h-4 w-4" /> Copied Link
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" /> Copy Referral Link
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {/* Storefront Wallet Card */}
        <Card className="rounded-2xl border-2 border-emerald-500/40 bg-emerald-50/20 dark:bg-emerald-950/20 shadow-sm relative overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Storefront Wallet
            </CardTitle>
            <div className="h-9 w-9 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
              <Wallet className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 font-mono">
              GHS {(overview?.storefrontBalance ?? 0).toFixed(2)}
            </div>
            <div className="flex items-center justify-between mt-2">
              <span className="text-[11px] text-slate-500 font-medium">Commissions credit here</span>
              <a
                href="/dashboard/storefront/wallet"
                className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
              >
                Withdraw <ArrowRight className="h-3 w-3" />
              </a>
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Direct Sub-Agents
            </CardTitle>
            <div className="h-9 w-9 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center">
              <Users className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-black text-slate-900 dark:text-white">
              {overview?.directSubAgentsCount ?? 0}
            </div>
            <p className="text-xs text-slate-500 mt-1">Recruited via your link</p>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Lifetime Earnings
            </CardTitle>
            <div className="h-9 w-9 rounded-xl bg-purple-500/10 text-purple-500 flex items-center justify-center">
              <DollarSign className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-black text-purple-600 dark:text-purple-400 font-mono">
              GHS {(overview?.totalCommissionsEarned ?? 0).toFixed(2)}
            </div>
            <p className="text-xs text-slate-500 mt-1">Across all order sales</p>
          </CardContent>
        </Card>
      </div>

      {/* Tabs Bar */}
      <div className="flex border-b border-slate-200 dark:border-slate-800 gap-2 sm:gap-4 overflow-x-auto">
        <button
          onClick={() => setActiveTab("earnings")}
          className={`pb-3 text-sm font-bold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap px-1 ${
            activeTab === "earnings"
              ? "border-emerald-500 text-emerald-600 dark:text-emerald-400"
              : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
          }`}
        >
          <Wallet className="h-4 w-4" />
          Commission Payouts
        </button>

        <button
          onClick={() => setActiveTab("pricing")}
          className={`pb-3 text-sm font-bold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap px-1 ${
            activeTab === "pricing"
              ? "border-emerald-500 text-emerald-600 dark:text-emerald-400"
              : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
          }`}
        >
          <Package className="h-4 w-4" />
          Sub-Agent Price Sheet
        </button>

        <button
          onClick={() => setActiveTab("subagents")}
          className={`pb-3 text-sm font-bold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap px-1 ${
            activeTab === "subagents"
              ? "border-emerald-500 text-emerald-600 dark:text-emerald-400"
              : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
          }`}
        >
          <Users className="h-4 w-4" />
          Downline Agents ({overview?.downlineCount ?? 0})
        </button>

        <button
          onClick={() => setActiveTab("commissions")}
          className={`pb-3 text-sm font-bold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap px-1 ${
            activeTab === "commissions"
              ? "border-emerald-500 text-emerald-600 dark:text-emerald-400"
              : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
          }`}
        >
          <TrendingUp className="h-4 w-4" />
          Commissions Log
        </button>

        <button
          onClick={() => setActiveTab("guide")}
          className={`pb-3 text-sm font-bold border-b-2 transition-all flex items-center gap-2 whitespace-nowrap px-1 ${
            activeTab === "guide"
              ? "border-emerald-500 text-emerald-600 dark:text-emerald-400"
              : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
          }`}
        >
          <Info className="h-4 w-4" />
          How It Works
        </button>
      </div>

      {/* Tab: Commission Payouts */}
      {activeTab === "earnings" && (
        <div className="space-y-6">
          <Card className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Wallet className="h-5 w-5 text-emerald-500" />
                Storefront Wallet Payouts
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xl">
                All affiliate commissions are credited directly to your Storefront Wallet (<strong>GHS {(overview?.storefrontBalance ?? 0).toFixed(2)}</strong>), completely separate from your Main Wallet. You can withdraw to Mobile Money anytime from your Storefront Wallet page.
              </p>
            </div>
            <a
              href="/dashboard/storefront/wallet"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 py-2.5 text-xs font-bold text-white transition shrink-0"
            >
              Go to Storefront Wallet &amp; Withdraw <ArrowRight className="h-4 w-4" />
            </a>
          </Card>
        </div>
      )}

      {/* Tab: Sub-Agent Wholesale Pricing */}
      {activeTab === "pricing" && (
        <div className="space-y-6">
          {/* Pricing Profiles Manager */}
          <Card className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
            <CardContent className="p-4 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                    <Tag className="h-4 w-4 text-emerald-500" />
                    Pricing Profiles
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Create different pricing tiers and assign them to individual sub-agents in the Downline Agents tab.
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => {
                    setShowCreateProfile((v) => !v);
                    setCloneFromProfileId(selectedProfileId || "");
                  }}
                  className="rounded-xl gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" /> New Profile
                </Button>
              </div>

              {/* Profile Pills */}
              <div className="flex flex-wrap items-center gap-2">
                {profiles.map((prof) => {
                  const isActive = prof.id === selectedProfileId;
                  return (
                    <button
                      key={prof.id}
                      onClick={() => handleSelectProfile(prof.id)}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                        isActive
                          ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                          : "bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                    >
                      <span>{prof.name}</span>
                      {prof.isDefault && (
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold ${
                            isActive
                              ? "bg-white/20 text-white"
                              : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                          }`}
                        >
                          Default
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-mono ${
                          isActive ? "text-emerald-100" : "text-slate-400"
                        }`}
                      >
                        ({prof.assignedCount} agent{prof.assignedCount === 1 ? "" : "s"})
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Selected Profile Actions */}
              {(() => {
                const activeProf = profiles.find((p) => p.id === selectedProfileId);
                if (!activeProf) return null;
                return (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    {editingProfileName ? (
                      <div className="flex items-center gap-2">
                        <Input
                          value={renameProfileInput}
                          onChange={(e) => setRenameProfileInput(e.target.value)}
                          placeholder="Profile name"
                          className="h-8 w-48 rounded-lg text-xs"
                        />
                        <Button
                          size="sm"
                          onClick={handleRenameProfile}
                          disabled={updatingProfile}
                          className="h-8 rounded-lg text-xs"
                        >
                          Save
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditingProfileName(false)}
                          className="h-8 rounded-lg text-xs"
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setRenameProfileInput(activeProf.name);
                          setEditingProfileName(true);
                        }}
                        className="h-8 rounded-lg text-xs gap-1"
                      >
                        <Edit2 className="h-3 w-3" /> Rename
                      </Button>
                    )}

                    {!activeProf.isDefault && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={handleSetDefaultProfile}
                          disabled={updatingProfile}
                          className="h-8 rounded-lg text-xs gap-1"
                        >
                          <Star className="h-3 w-3" /> Set as Default
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={handleDeleteProfile}
                          disabled={updatingProfile}
                          className="h-8 rounded-lg text-xs gap-1 text-rose-600 border-rose-200 hover:bg-rose-50 dark:border-rose-900/50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                        >
                          <Trash2 className="h-3 w-3" /> Delete
                        </Button>
                      </>
                    )}
                  </div>
                );
              })()}

              {/* Create Profile Form */}
              {showCreateProfile && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20 p-3 flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1 space-y-1">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      Profile Name
                    </label>
                    <Input
                      value={newProfileName}
                      onChange={(e) => setNewProfileName(e.target.value)}
                      placeholder="e.g. VIP Agents, Tier 2"
                      className="h-9 rounded-lg text-xs bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div className="sm:w-52 space-y-1">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      Copy Prices From
                    </label>
                    <select
                      value={cloneFromProfileId}
                      onChange={(e) => setCloneFromProfileId(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-medium text-slate-900 dark:text-slate-100"
                    >
                      <option value="">Start at my cost</option>
                      {profiles.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      onClick={handleCreateProfile}
                      disabled={creatingProfile}
                      className="h-9 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs"
                    >
                      {creatingProfile ? "Creating..." : "Create"}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setShowCreateProfile(false)}
                      className="h-9 rounded-lg text-xs"
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {loadingProfileSheet && (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500">
              <Spinner className="h-4 w-4 text-emerald-500" />
              Loading profile prices...
            </div>
          )}

          {/* Controls Bar */}
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 rounded-2xl shadow-sm">
            {/* Network Filters */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
              {[
                { id: "ALL", label: "All Networks", color: "bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white" },
                { id: "MTN", label: "MTN (Yellow)", color: "bg-amber-400/20 text-amber-700 dark:text-amber-300 border-amber-400/30" },
                { id: "TELECEL", label: "Telecel (Red)", color: "bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-500/30" },
                { id: "AIRTELTIGO", label: "AirtelTigo (Blue)", color: "bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-500/30" },
              ].map((net) => (
                <button
                  key={net.id}
                  onClick={() => setSelectedNetwork(net.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border ${
                    selectedNetwork === net.id
                      ? "bg-slate-950 text-white dark:bg-white dark:text-slate-950 border-transparent shadow-sm"
                      : "bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {net.label}
                </button>
              ))}
            </div>

            {/* Quick Markup Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-500">Quick Markup:</span>
              <button
                onClick={() => handleBulkMarkup(0.5)}
                className="px-2.5 py-1 text-xs font-bold rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-100 transition"
              >
                +0.50 GHS
              </button>
              <button
                onClick={() => handleBulkMarkup(1.0)}
                className="px-2.5 py-1 text-xs font-bold rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-100 transition"
              >
                +1.00 GHS
              </button>
              <button
                onClick={() => handleBulkMarkup(2.0)}
                className="px-2.5 py-1 text-xs font-bold rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-100 transition"
              >
                +2.00 GHS
              </button>
              <button
                onClick={handleResetToCost}
                className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                title="Reset to your wholesale cost (no markup)"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Pricing Grid */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredPackages.map((pkg) => {
              const currentPrice = editedPrices[pkg.packageId] ?? pkg.subAgentWholesalePrice;
              const profitMargin = Math.round((currentPrice - pkg.agentCost) * 100) / 100;
              const netUpper = pkg.network.toUpperCase();

              // Carrier-themed card styling
              let borderClass = "border-slate-200 dark:border-slate-800";
              let headerBadge = "bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200";

              if (netUpper === "MTN") {
                borderClass = "border-amber-300 dark:border-amber-500/30 shadow-amber-500/5";
                headerBadge = "bg-[#FFCB05] text-slate-950 font-black";
              } else if (netUpper === "TELECEL") {
                borderClass = "border-rose-300 dark:border-rose-500/30 shadow-rose-500/5";
                headerBadge = "bg-[#E4002B] text-white font-black";
              } else if (netUpper.includes("AIRTEL")) {
                borderClass = "border-blue-300 dark:border-blue-500/30 shadow-blue-500/5";
                headerBadge = "bg-[#005fb8] text-white font-black";
              }

              return (
                <div
                  key={pkg.packageId}
                  className={`relative rounded-2xl border ${borderClass} bg-white dark:bg-slate-900 p-5 shadow-sm transition-all hover:shadow-md space-y-4`}
                >
                  {/* Top Carrier / Package Pill */}
                  <div className="flex items-center justify-between">
                    <span className={`px-2.5 py-1 rounded-lg text-xs tracking-wider uppercase ${headerBadge}`}>
                      {pkg.network}
                    </span>
                    <span className="text-lg font-black text-slate-900 dark:text-white font-mono">
                      {pkg.gbAmount} GB
                    </span>
                  </div>

                  {/* Financial Breakdown */}
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 p-3.5 space-y-2 text-xs">
                    <div className="flex justify-between items-center text-slate-500 dark:text-slate-400">
                      <span>Your Wholesale Cost:</span>
                      <span className="font-bold font-mono text-slate-800 dark:text-slate-200">
                        GHS {pkg.agentCost.toFixed(2)}
                      </span>
                    </div>

                    <div className="flex justify-between items-center text-slate-500 dark:text-slate-400">
                      <span>Your Profit Per Sale:</span>
                      <span
                        className={`font-black font-mono ${
                          profitMargin > 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : profitMargin === 0
                            ? "text-slate-500"
                            : "text-rose-600"
                        }`}
                      >
                        {profitMargin >= 0 ? `+GHS ${profitMargin.toFixed(2)}` : `-GHS ${Math.abs(profitMargin).toFixed(2)}`}
                      </span>
                    </div>
                  </div>

                  {/* Price Setting Input */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Sub-Agent Wholesale Price (GHS)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-slate-400">
                        GHS
                      </span>
                      <Input
                        type="number"
                        step="0.05"
                        min={pkg.agentCost}
                        value={currentPrice}
                        onChange={(e) => handlePriceChange(pkg.packageId, e.target.value)}
                        className="pl-12 h-10 font-mono font-bold text-slate-900 dark:text-white rounded-xl focus:border-emerald-500"
                      />
                    </div>
                    {currentPrice < pkg.agentCost && (
                      <p className="text-[11px] text-rose-500 font-semibold">
                        Price cannot be lower than your cost of GHS {pkg.agentCost.toFixed(2)}.
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Sticky Save Bar */}
          <div className="sticky bottom-4 z-20 flex items-center justify-between rounded-2xl bg-slate-950 p-4 text-white shadow-2xl border border-white/15">
            <div className="text-xs sm:text-sm">
              <span className="font-bold text-emerald-400">Custom Wholesale Pricing Active.</span>
              <span className="text-slate-400 hidden sm:inline ml-2">
                Click save to update what your sub-agents pay.
              </span>
            </div>
            <Button
              onClick={handleSavePricing}
              disabled={savingPrices}
              className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black px-6 rounded-xl shadow-lg shadow-emerald-500/20"
            >
              {savingPrices ? <Spinner className="h-4 w-4 mr-2" /> : <Save className="h-4 w-4 mr-2" />}
              Save Pricing Changes
            </Button>
          </div>
        </div>
      )}

      {/* Tab: Downline Agents */}
      {activeTab === "subagents" && (
        <Card className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
          <CardHeader>
            <CardTitle className="text-lg font-black text-slate-900 dark:text-white">
              Your Downline
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Agents in the first three levels of your referral network.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {overview?.downline && overview.downline.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-y border-slate-200 dark:border-slate-800 font-bold uppercase text-[11px] tracking-wider">
                    <tr>
                      <th className="py-3 px-4">Agent Name</th>
                      <th className="py-3 px-4">Level</th>
                      <th className="py-3 px-4">Contact</th>
                      <th className="py-3 px-4">Pricing Profile</th>
                      <th className="py-3 px-4">Registered Date</th>
                      <th className="py-3 px-4 text-right">Total Orders</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {overview.downline.map((sa) => (
                      <tr key={sa.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                        <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-white">
                          {sa.name}
                        </td>
                        <td className="py-3.5 px-4">Level {sa.tierLevel}</td>
                        <td className="py-3.5 px-4 text-slate-500 font-mono text-xs">
                          {sa.email ?? "—"}
                          {sa.phone && <div className="text-[11px] text-slate-400">{sa.phone}</div>}
                        </td>
                        <td className="py-3.5 px-4">
                          {sa.tierLevel === 1 ? (
                            <select
                              value={sa.affiliateProfileId || ""}
                              disabled={assigningSubAgentId === sa.id}
                              onChange={(e) => handleAssignSubAgentProfile(sa.id, e.target.value)}
                              className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold text-slate-900 dark:text-slate-100 disabled:opacity-50"
                            >
                              <option value="">
                                Default ({profiles.find((p) => p.isDefault)?.name || "Default Pricing"})
                              </option>
                              {profiles
                                .filter((p) => !p.isDefault)
                                .map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                            </select>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-slate-500 text-xs">
                          {new Date(sa.joinedAt).toLocaleDateString()}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          {sa.orderCount} orders
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-12 text-center text-slate-500 space-y-3">
                <Users className="mx-auto h-10 w-10 text-slate-400" />
                <p className="font-semibold text-slate-700 dark:text-slate-300">
                  No sub-agents registered yet.
                </p>
                <p className="text-xs text-slate-400 max-w-sm mx-auto">
                  Share your referral link with agents and resellers to begin building your team and earning passive profit.
                </p>
                <Button onClick={handleCopyLink} size="sm" className="rounded-xl gap-2">
                  <Copy className="h-3.5 w-3.5" /> Copy Link Now
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Tab: Commissions Ledger */}
      {activeTab === "commissions" && (
        <Card className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
          <CardHeader>
            <CardTitle className="text-lg font-black text-slate-900 dark:text-white">
              Commissions Activity Log
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Live record of all profit margins earned from orders placed by your sub-agent network.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {overview?.recentCommissions && overview.recentCommissions.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-y border-slate-200 dark:border-slate-800 font-bold uppercase text-[11px] tracking-wider">
                    <tr>
                      <th className="py-3 px-4">Order Ref</th>
                      <th className="py-3 px-4">Sub-Agent</th>
                      <th className="py-3 px-4">Package</th>
                      <th className="py-3 px-4">Sub-Agent Paid</th>
                      <th className="py-3 px-4">Your Cost</th>
                      <th className="py-3 px-4">Tier</th>
                      <th className="py-3 px-4 text-right">Your Profit</th>
                      <th className="py-3 px-4 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {overview.recentCommissions.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                        <td className="py-3.5 px-4 font-mono font-bold text-slate-900 dark:text-white">
                          #{c.orderId}
                        </td>
                        <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300 font-medium">
                          {c.sourceUserName}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {c.network} {c.gbAmount}GB
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-slate-500 text-xs">
                          GHS {c.subAgentCost.toFixed(2)}
                        </td>
                        <td className="py-3.5 px-4 font-mono text-slate-500 text-xs">
                          GHS {c.agentCost.toFixed(2)}
                        </td>
                        <td className="py-3.5 px-4 text-xs">
                          <span className="rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400 font-bold px-2 py-0.5">
                            Tier {c.tierLevel}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-black text-emerald-600 dark:text-emerald-400">
                          +GHS {c.amount.toFixed(2)}
                        </td>
                        <td className="py-3.5 px-4 text-right text-slate-500 text-xs">
                          {new Date(c.createdAt).toLocaleDateString()}{" "}
                          <span className="text-[11px] text-slate-400">
                            {new Date(c.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-12 text-center text-slate-500 space-y-2">
                <DollarSign className="mx-auto h-10 w-10 text-slate-400" />
                <p className="font-semibold text-slate-700 dark:text-slate-300">
                  No commissions earned yet.
                </p>
                <p className="text-xs text-slate-400 max-w-sm mx-auto">
                  When your sub-agents make a purchase or sell on their storefronts, your profit is calculated and credited to your affiliate wallet instantly.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Tab: How It Works */}
      {activeTab === "guide" && (
        <div className="space-y-6">
          <Card className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm">
            <h3 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Zap className="h-5 w-5 text-amber-500" />
              How the Multi-Tier Cascading Affiliate Model Works
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">
              ABK provides a true wholesale cascading system. As an agent, you have the power to recruit other agents and set the exact wholesale prices they pay.
            </p>

            <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-5 space-y-3">
                <div className="h-10 w-10 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center font-black">
                  1
                </div>
                <h4 className="font-bold text-slate-900 dark:text-white">Share Your Link</h4>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Share your affiliate referral link with your agents. When they register, they are bound under your account as your sub-agent.
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-5 space-y-3">
                <div className="h-10 w-10 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center font-black">
                  2
                </div>
                <h4 className="font-bold text-slate-900 dark:text-white">Set Your Wholesale Sheet</h4>
                <p className="text-xs text-slate-500 leading-relaxed">
                  You determine the price they see for MTN, Telecel, and AirtelTigo. For example, if your cost is 10 GHS and you set 12 GHS, your sub-agent sees 12 GHS everywhere.
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-5 space-y-3">
                <div className="h-10 w-10 rounded-xl bg-purple-500/10 text-purple-500 flex items-center justify-center font-black">
                  3
                </div>
                <h4 className="font-bold text-slate-900 dark:text-white">Automated Cascading Profit</h4>
                <p className="text-xs text-slate-500 leading-relaxed">
                  When an eligible order is placed through the dashboard, a storefront, or the API, each sponsor’s margin goes to their affiliate wallet.
                </p>
              </div>
            </div>

            <div className="mt-8 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-500/30 p-5 text-xs text-emerald-900 dark:text-emerald-100 space-y-2">
              <span className="font-bold flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300 text-sm">
                <CheckCircle2 className="h-4 w-4" /> Multi-Tier Downline Cascading
              </span>
              <p className="leading-relaxed">
                If your sub-agent also recruits their own sub-agent (Sub-Agent B) and sets a price of 13 GHS:
                when Sub-Agent B buys, your direct sub-agent gets 1 GHS profit, and <strong>you still get your 2 GHS profit</strong>! ABK pays each sponsor their own wholesale margin for up to three referral levels.
              </p>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

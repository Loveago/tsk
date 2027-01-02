"use client";

import * as React from "react";
import Link from "next/link";
import { PageHeader } from "@/components/shared";
import { UserFormDialog } from "@/components/admin/user-form-dialog";
import { AdminUsersTable, type UserRow } from "@/components/admin/admin-users-table";
import { ManualCreditDialog } from "@/components/admin/manual-credit-dialog";
import { ExportButtons } from "@/components/admin/export-buttons";
import { ExportUserNumbersButton } from "@/components/admin/export-user-numbers-button";
import { Pagination } from "@/components/ui/pagination";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/toast";
import { formatGHS } from "@/lib/types";
import {
  Users,
  CheckCircle2,
  Trash2,
  Snowflake,
  Clock,
  Filter,
  X,
  AlertTriangle,
  Zap,
  Receipt,
  ListFilter,
  BadgePercent,
  MessageSquare,
  Send,
  ExternalLink,
} from "lucide-react";

export default function AdminUsersPage() {
  const { toast } = useToast();
  const [data, setData] = React.useState<UserRow[]>([]);
  const [total, setTotal] = React.useState(0);
  const [pages, setPages] = React.useState(1);
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState<number>(20);
  const [loading, setLoading] = React.useState(true);

  // Current logged in admin
  const [currentUser, setCurrentUser] = React.useState<{ id: string; role: string } | null>(null);

  // Filters
  const [q, setQ] = React.useState("");
  const [role, setRole] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [balance, setBalance] = React.useState("");
  const [overdraft, setOverdraft] = React.useState("");
  const [pricingProfileId, setPricingProfileId] = React.useState("");
  const [hasOrders, setHasOrders] = React.useState("");
  const [hasSignupCode, setHasSignupCode] = React.useState("");
  const [registrationPayment, setRegistrationPayment] = React.useState("");
  const [affiliateFilter, setAffiliateFilter] = React.useState("");

  // Counts for tabs/badges
  const [counts, setCounts] = React.useState({
    total: 0,
    awaitingPayment: 0,
    zeroBalance: 0,
    zeroOrders: 0,
    frozen: 0,
    active: 0,
    paidRegistration: 0,
    overdraftEnabled: 0,
    negativeBalance: 0,
  });

  // Modals & single actions
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<UserRow | null>(null);
  const [adjustmentDialogOpen, setAdjustmentDialogOpen] = React.useState(false);
  const [adjustingUser, setAdjustingUser] = React.useState<UserRow | null>(null);
  const [adjustmentMode, setAdjustmentMode] = React.useState<"CREDIT" | "DEBIT">("CREDIT");
  const [profiles, setProfiles] = React.useState<{ id: string; name: string }[]>([]);

  // Delete single user confirmation dialog
  const [deleteConfirmUser, setDeleteConfirmUser] = React.useState<UserRow | null>(null);
  const [deletingSingle, setDeletingSingle] = React.useState(false);

  // Overdraft settings dialog for a single user
  const [overdraftDialogUser, setOverdraftDialogUser] = React.useState<UserRow | null>(null);
  const [overdraftModalEnabled, setOverdraftModalEnabled] = React.useState(false);
  const [overdraftModalLimit, setOverdraftModalLimit] = React.useState("100");
  const [savingOverdraft, setSavingOverdraft] = React.useState(false);

  // Selection & Bulk actions
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [bulkActionConfirm, setBulkActionConfirm] = React.useState<{
    action: "FREEZE" | "UNFREEZE" | "ACTIVATE" | "DELETE" | "ENABLE_OVERDRAFT" | "DISABLE_OVERDRAFT";
    title: string;
    description: string;
    isDestructive?: boolean;
  } | null>(null);
  const [bulkOverdraftLimit, setBulkOverdraftLimit] = React.useState("100");
  const [bulkProcessing, setBulkProcessing] = React.useState(false);
  const [bulkProfileDialogOpen, setBulkProfileDialogOpen] = React.useState(false);
  const [selectedBulkProfileId, setSelectedBulkProfileId] = React.useState("");

  // System Chat Message Dialog (single or bulk selected users)
  const [chatDialogOpen, setChatDialogOpen] = React.useState(false);
  const [chatTargetUser, setChatTargetUser] = React.useState<UserRow | null>(null);
  const [chatTargetIds, setChatTargetIds] = React.useState<string[]>([]);
  const [chatMessageText, setChatMessageText] = React.useState("");
  const [sendingChat, setSendingChat] = React.useState(false);

  React.useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d) => {
        if (d.user) setCurrentUser(d.user);
      })
      .catch(() => {});
  }, []);

  const abortRef = React.useRef<AbortController | null>(null);

  const load = React.useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (q) params.set("q", q);
    if (role) params.set("role", role);
    if (status) params.set("status", status);
    if (balance) params.set("balance", balance);
    if (overdraft) params.set("overdraft", overdraft);
    if (pricingProfileId) params.set("pricingProfileId", pricingProfileId);
    if (hasOrders) params.set("hasOrders", hasOrders);
    if (hasSignupCode) params.set("hasSignupCode", hasSignupCode);
    if (registrationPayment) params.set("registrationPayment", registrationPayment);
    if (affiliateFilter) params.set("affiliate", affiliateFilter);

    try {
      const res = await fetch(`/api/admin/users?${params}`, { signal: controller.signal });
      const json = await res.json();
      setData(json.data ?? []);
      setTotal(json.total ?? 0);
      setPages(json.pages ?? 1);
      if (json.counts) {
        setCounts(json.counts);
      }
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      toast("Failed to load users", "error");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [page, pageSize, q, role, status, balance, overdraft, pricingProfileId, hasOrders, hasSignupCode, registrationPayment, affiliateFilter, toast]);

  React.useEffect(() => {
    const t = setTimeout(load, 250);
    return () => {
      clearTimeout(t);
    };
  }, [load]);

  React.useEffect(() => {
    fetch("/api/admin/pricing")
      .then((r) => r.json())
      .then((d) =>
        setProfiles(
          (d.profiles ?? []).map((p: { id: string; name: string }) => ({ id: p.id, name: p.name }))
        )
      );
  }, []);

  // Selection handlers
  const handleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAll = () => {
    if (data.length === 0) return;
    const pageIds = data.map((u) => u.id);
    const allSelected = pageIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  // Single user activation
  const handleActivate = async (u: UserRow) => {
    try {
      const res = await fetch(`/api/admin/users/${u.id}/activate`, { method: "POST" });
      const json = await res.json();
      if (!res.ok) return toast(json.error ?? "Failed to activate user", "error");
      toast(`User ${u.name} account activated successfully`, "success");
      load();
    } catch {
      toast("Failed to activate user", "error");
    }
  };

  // Open single user overdraft settings modal
  const handleToggleOverdraft = (u: UserRow) => {
    setOverdraftDialogUser(u);
    // If currently OFF, default the modal to turning it ON so admin can immediately pick a limit
    setOverdraftModalEnabled(u.overdraftEnabled ? true : true);
    setOverdraftModalLimit(
      u.overdraftLimit && u.overdraftLimit > 0 ? String(u.overdraftLimit) : "100"
    );
  };

  const handleSaveOverdraftSettings = async (enableOverride?: boolean) => {
    if (!overdraftDialogUser) return;
    const nextState = typeof enableOverride === "boolean" ? enableOverride : overdraftModalEnabled;
    const parsedLimit = Math.max(0, Number(overdraftModalLimit) || 0);
    setSavingOverdraft(true);
    try {
      const res = await fetch(`/api/admin/users/${overdraftDialogUser.id}/overdraft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          overdraftEnabled: nextState,
          overdraftLimit: parsedLimit,
        }),
      });
      const json = await res.json();
      if (!res.ok) return toast(json.error ?? "Failed to update overdraft setting", "error");
      toast(
        nextState
          ? parsedLimit > 0
            ? `Overdraft enabled for ${overdraftDialogUser.name} (Limit: ${formatGHS(parsedLimit)})`
            : `Overdraft enabled (Unlimited) for ${overdraftDialogUser.name}`
          : `Overdraft turned off for ${overdraftDialogUser.name}`,
        "success"
      );
      setOverdraftDialogUser(null);
      load();
    } catch {
      toast("Failed to update overdraft setting", "error");
    } finally {
      setSavingOverdraft(false);
    }
  };

  // Single user freeze / unfreeze
  const handleFreeze = async (u: UserRow) => {
    const actionName = u.status === "FROZEN" ? "unfreeze" : "freeze";
    if (!confirm(`Are you sure you want to ${actionName} ${u.name}'s account?`)) return;
    try {
      const res = await fetch(`/api/admin/users/${u.id}/freeze`, { method: "POST" });
      const json = await res.json();
      if (!res.ok) return toast(json.error ?? `Failed to ${actionName} user`, "error");
      toast(
        json.user?.status === "FROZEN"
          ? `User ${u.name} account frozen`
          : `User ${u.name} account unfrozen`,
        "success"
      );
      load();
    } catch {
      toast(`Failed to ${actionName} user`, "error");
    }
  };

  // Single user deletion
  const handleDeleteConfirm = async () => {
    if (!deleteConfirmUser) return;
    setDeletingSingle(true);
    try {
      const res = await fetch(`/api/admin/users/${deleteConfirmUser.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) return toast(json.error ?? "Failed to delete user", "error");
      toast(`User ${deleteConfirmUser.name} deleted successfully`, "success");
      setSelectedIds((prev) => prev.filter((id) => id !== deleteConfirmUser.id));
      setDeleteConfirmUser(null);
      load();
    } catch {
      toast("Failed to delete user", "error");
    } finally {
      setDeletingSingle(false);
    }
  };

  // Bulk action execution
  const handleExecuteBulkAction = async () => {
    if (!bulkActionConfirm || selectedIds.length === 0) return;
    setBulkProcessing(true);
    try {
      const res = await fetch("/api/admin/users/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: bulkActionConfirm.action,
          userIds: selectedIds,
          data:
            bulkActionConfirm.action === "ENABLE_OVERDRAFT"
              ? { overdraftLimit: Math.max(0, Number(bulkOverdraftLimit) || 0) }
              : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) return toast(json.error ?? "Bulk action failed", "error");
      toast(json.message ?? "Bulk action completed", "success");
      setSelectedIds([]);
      setBulkActionConfirm(null);
      load();
    } catch {
      toast("Bulk action failed", "error");
    } finally {
      setBulkProcessing(false);
    }
  };

  const handleExecuteBulkProfileChange = async () => {
    if (selectedIds.length === 0) return;
    setBulkProcessing(true);
    try {
      const res = await fetch("/api/admin/users/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SET_PROFILE",
          userIds: selectedIds,
          data: { pricingProfileId: selectedBulkProfileId || null },
        }),
      });
      const json = await res.json();
      if (!res.ok) return toast(json.error ?? "Failed to change pricing profile", "error");
      toast(json.message ?? "Pricing profile updated", "success");
      setSelectedIds([]);
      setBulkProfileDialogOpen(false);
      load();
    } catch {
      toast("Failed to change pricing profile", "error");
    } finally {
      setBulkProcessing(false);
    }
  };

  const handleSendChatMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatMessageText.trim();
    if (!text || sendingChat) return;
    setSendingChat(true);
    try {
      const payload =
        chatTargetIds.length > 1
          ? { userIds: chatTargetIds, message: text }
          : { userId: chatTargetUser?.id || chatTargetIds[0], message: text };
      const res = await fetch("/api/admin/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        toast(json.error ?? "Failed to send chat message", "error");
        return;
      }
      toast(
        chatTargetIds.length > 1
          ? json.message ?? `Chat message sent to ${chatTargetIds.length} users`
          : `Message sent to ${chatTargetUser?.name ?? "user"}`,
        "success"
      );
      setChatMessageText("");
      setChatDialogOpen(false);
      setChatTargetUser(null);
      setChatTargetIds([]);
    } catch {
      toast("Failed to send chat message", "error");
    } finally {
      setSendingChat(false);
    }
  };

  const hasActiveFilters =
    Boolean(q) ||
    Boolean(role) ||
    Boolean(status) ||
    Boolean(balance) ||
    Boolean(overdraft) ||
    Boolean(pricingProfileId) ||
    Boolean(hasOrders) ||
    Boolean(hasSignupCode) ||
    Boolean(registrationPayment) ||
    pageSize !== 20;

  const clearAllFilters = () => {
    setQ("");
    setRole("");
    setStatus("");
    setBalance("");
    setOverdraft("");
    setPricingProfileId("");
    setHasOrders("");
    setHasSignupCode("");
    setRegistrationPayment("");
    setPageSize(20);
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users"
        description={`${total} registered users found`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <ExportUserNumbersButton />
            <ExportButtons type="users" />
            <Button
              onClick={() => {
                setEditing(null);
                setDialogOpen(true);
              }}
            >
              <Users className="h-4 w-4" /> Add user
            </Button>
          </div>
        }
      />

      {/* Quick Filter Status Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200/80 pb-3 dark:border-slate-800">
        <button
          type="button"
          onClick={() => {
            setStatus("");
            setBalance("");
            setOverdraft("");
            setRegistrationPayment("");
            setPage(1);
          }}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
            !status && !balance && !overdraft && !registrationPayment && pageSize < 10000
              ? "bg-brand-600 text-white shadow-sm"
              : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          }`}
        >
          All Users
          <span className="rounded-full bg-black/10 dark:bg-white/10 px-1.5 py-0.2 text-[10px]">
            {counts.total}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setPageSize(pageSize >= 10000 ? 20 : 10000);
            setPage(1);
          }}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
            pageSize >= 10000
              ? "bg-blue-600 text-white shadow-sm ring-2 ring-blue-500/30"
              : "bg-blue-50 text-blue-800 border border-blue-200/80 hover:bg-blue-100 dark:bg-blue-950/30 dark:text-blue-400 dark:border-blue-800/40"
          }`}
          title={pageSize >= 10000 ? "Switch back to paginated view (20 / page)" : "Show all users on a single view without pagination"}
        >
          <Users className="h-3.5 w-3.5" />
          {pageSize >= 10000 ? "Showing All Users" : "Show All Users"}
          <span className="rounded-full bg-blue-600/20 dark:bg-blue-400/20 px-1.5 py-0.2 text-[10px] font-bold">
            {counts.total}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatus("PENDING_PAYMENT");
            setBalance("");
            setOverdraft("");
            setPage(1);
          }}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
            status === "PENDING_PAYMENT"
              ? "bg-amber-500 text-white shadow-sm"
              : "bg-amber-50 text-amber-800 border border-amber-200/80 hover:bg-amber-100 dark:bg-amber-950/30 dark:text-amber-400 dark:border-amber-800/40"
          }`}
        >
          <Clock className="h-3.5 w-3.5" />
          Awaiting Payment
          {counts.awaitingPayment > 0 && (
            <span className="rounded-full bg-amber-600/20 dark:bg-amber-400/20 px-1.5 py-0.2 text-[10px] font-bold">
              {counts.awaitingPayment}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setBalance("zero");
            setStatus("");
            setOverdraft("");
            setHasOrders("");
            setPage(1);
          }}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
            balance === "zero"
              ? "bg-indigo-600 text-white shadow-sm"
              : "bg-indigo-50 text-indigo-800 border border-indigo-200/80 hover:bg-indigo-100 dark:bg-indigo-950/30 dark:text-indigo-400 dark:border-indigo-800/40"
          }`}
        >
          Zero Balance (GHS 0.00)
          <span className="rounded-full bg-indigo-600/20 dark:bg-indigo-400/20 px-1.5 py-0.2 text-[10px] font-bold">
            {counts.zeroBalance}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setHasOrders(hasOrders === "no" ? "" : "no");
            setStatus("");
            setBalance("");
            setOverdraft("");
            setPage(1);
          }}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
            hasOrders === "no"
              ? "bg-slate-700 text-white shadow-sm"
              : "bg-slate-100 text-slate-800 border border-slate-200/80 hover:bg-slate-200 dark:bg-slate-900/60 dark:text-slate-300 dark:border-slate-700/60"
          }`}
        >
          Zero Orders (0)
          <span className="rounded-full bg-slate-600/20 dark:bg-slate-400/20 px-1.5 py-0.2 text-[10px] font-bold">
            {counts.zeroOrders ?? 0}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setOverdraft(overdraft === "enabled" ? "" : "enabled");
            setStatus("");
            setBalance("");
            setPage(1);
          }}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
            overdraft === "enabled"
              ? "bg-violet-600 text-white shadow-sm"
              : "bg-violet-50 text-violet-800 border border-violet-200/80 hover:bg-violet-100 dark:bg-violet-950/30 dark:text-violet-400 dark:border-violet-800/40"
          }`}
        >
          Overdraft ON
          <span className="rounded-full bg-violet-600/20 dark:bg-violet-400/20 px-1.5 py-0.2 text-[10px] font-bold">
            {counts.overdraftEnabled ?? 0}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setBalance(balance === "negative" ? "" : "negative");
            setStatus("");
            setOverdraft("");
            setPage(1);
          }}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
            balance === "negative"
              ? "bg-rose-600 text-white shadow-sm"
              : "bg-rose-50 text-rose-800 border border-rose-200/80 hover:bg-rose-100 dark:bg-rose-950/30 dark:text-rose-400 dark:border-rose-800/40"
          }`}
        >
          Negative Balance (&lt; 0)
          <span className="rounded-full bg-rose-600/20 dark:bg-rose-400/20 px-1.5 py-0.2 text-[10px] font-bold">
            {counts.negativeBalance ?? 0}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatus("FROZEN");
            setBalance("");
            setOverdraft("");
            setPage(1);
          }}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
            status === "FROZEN"
              ? "bg-cyan-600 text-white shadow-sm"
              : "bg-cyan-50 text-cyan-800 border border-cyan-200/80 hover:bg-cyan-100 dark:bg-cyan-950/30 dark:text-cyan-400 dark:border-cyan-800/40"
          }`}
        >
          <Snowflake className="h-3.5 w-3.5" />
          Frozen
          {counts.frozen > 0 && (
            <span className="rounded-full bg-cyan-600/20 dark:bg-cyan-400/20 px-1.5 py-0.2 text-[10px] font-bold">
              {counts.frozen}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setStatus("ACTIVE");
            setBalance("");
            setOverdraft("");
            setPage(1);
          }}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
            status === "ACTIVE"
              ? "bg-emerald-600 text-white shadow-sm"
              : "bg-emerald-50 text-emerald-800 border border-emerald-200/80 hover:bg-emerald-100 dark:bg-emerald-950/30 dark:text-emerald-400 dark:border-emerald-800/40"
          }`}
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          Active
          <span className="rounded-full bg-emerald-600/20 dark:bg-emerald-400/20 px-1.5 py-0.2 text-[10px] font-bold">
            {counts.active}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setRegistrationPayment(registrationPayment === "paid" ? "" : "paid");
            setStatus("");
            setBalance("");
            setOverdraft("");
            setPage(1);
          }}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
            registrationPayment === "paid"
              ? "bg-purple-600 text-white shadow-sm"
              : "bg-purple-50 text-purple-800 border border-purple-200/80 hover:bg-purple-100 dark:bg-purple-950/30 dark:text-purple-400 dark:border-purple-800/40"
          }`}
        >
          <Receipt className="h-3.5 w-3.5" />
          Reg Fee Paid
          {counts.paidRegistration > 0 && (
            <span className="rounded-full bg-purple-600/20 dark:bg-purple-400/20 px-1.5 py-0.2 text-[10px] font-bold">
              {counts.paidRegistration}
            </span>
          )}
        </button>
      </div>

      {/* Advanced Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <Input
          placeholder="Search full name, email, phone, or REG-…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          className="max-w-xs h-9 text-xs"
        />

        {/* Status Filter */}
        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="w-40 h-9 text-xs"
        >
          <option value="">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="PENDING_PAYMENT">Awaiting Payment</option>
          <option value="FROZEN">Frozen</option>
          <option value="DISABLED">Disabled</option>
        </Select>

        {/* Balance Filter */}
        <Select
          value={balance}
          onChange={(e) => {
            setBalance(e.target.value);
            setPage(1);
          }}
          className="w-44 h-9 text-xs font-medium"
        >
          <option value="">All Balances</option>
          <option value="zero">Zero Balance (GHS 0.00)</option>
          <option value="positive">Positive Balance (&gt; 0)</option>
          <option value="low">Low Balance (&le; GHS 10)</option>
          <option value="negative">Negative Balance (&lt; 0)</option>
        </Select>

        {/* Overdraft Filter */}
        <Select
          value={overdraft}
          onChange={(e) => {
            setOverdraft(e.target.value);
            setPage(1);
          }}
          className="w-40 h-9 text-xs font-medium"
        >
          <option value="">All Overdraft</option>
          <option value="enabled">Overdraft: ON</option>
          <option value="disabled">Overdraft: OFF</option>
        </Select>

        {/* Role Filter */}
        <Select
          value={role}
          onChange={(e) => {
            setRole(e.target.value);
            setPage(1);
          }}
          className="w-36 h-9 text-xs"
        >
          <option value="">All Roles</option>
          <option value="USER">USER</option>
          <option value="RESELLER">RESELLER</option>
          <option value="MANAGER">MANAGER</option>
          <option value="SECRETARY">SECRETARY</option>
          <option value="ADMIN">ADMIN</option>
        </Select>

        {/* Pricing Profile Filter */}
        <Select
          value={pricingProfileId}
          onChange={(e) => {
            setPricingProfileId(e.target.value);
            setPage(1);
          }}
          className="w-40 h-9 text-xs"
        >
          <option value="">All Pricing Profiles</option>
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>

        {/* Orders Placed Filter */}
        <Select
          value={hasOrders}
          onChange={(e) => {
            setHasOrders(e.target.value);
            setPage(1);
          }}
          className="w-36 h-9 text-xs"
        >
          <option value="">All Orders</option>
          <option value="yes">Has Orders (&ge; 1)</option>
          <option value="no">No Orders (0)</option>
        </Select>

        {/* Signup Code Filter */}
        <Select
          value={hasSignupCode}
          onChange={(e) => {
            setHasSignupCode(e.target.value);
            setPage(1);
          }}
          className="w-40 h-9 text-xs"
        >
          <option value="">All Signup Codes</option>
          <option value="yes">Used Signup Code</option>
          <option value="no">No Signup Code</option>
        </Select>

        {/* Registration Payment Filter */}
        <Select
          value={registrationPayment}
          onChange={(e) => {
            setRegistrationPayment(e.target.value);
            setPage(1);
          }}
          className="w-44 h-9 text-xs font-medium"
        >
          <option value="">All Registration Fees</option>
          <option value="paid">Registration Paid</option>
          <option value="pending">Payment Pending</option>
          <option value="exempt">Fee Exempt / Free</option>
        </Select>

        {/* Affiliate Registration Filter */}
        <Select
          value={affiliateFilter}
          onChange={(e) => {
            setAffiliateFilter(e.target.value);
            setPage(1);
          }}
          className="w-44 h-9 text-xs font-medium"
        >
          <option value="">All Sources</option>
          <option value="yes">Affiliate Referred</option>
          <option value="no">Direct (Non-Affiliate)</option>
        </Select>

        {/* Page Size / Show All Filter */}
        <Select
          value={String(pageSize)}
          onChange={(e) => {
            setPageSize(Number(e.target.value));
            setPage(1);
          }}
          className="w-40 h-9 text-xs font-medium"
          title="Filter number of users displayed per page"
        >
          <option value="20">20 / page</option>
          <option value="50">50 / page</option>
          <option value="100">100 / page</option>
          <option value="200">200 / page</option>
          <option value="10000">Show All Users</option>
        </Select>

        {hasActiveFilters && (
          <Button
            size="sm"
            variant="ghost"
            onClick={clearAllFilters}
            className="h-9 px-2.5 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/20"
          >
            <X className="h-3.5 w-3.5 mr-1" />
            Reset Filters
          </Button>
        )}
      </div>

      {/* Floating Bulk Actions Bar */}
      {selectedIds.length > 0 && (
        <div className="sticky top-4 z-30 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-200 bg-white/95 p-3 shadow-xl backdrop-blur-md dark:border-brand-500/30 dark:bg-[#0f172a]/95 animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-brand-600 px-2 text-xs font-bold text-white">
              {selectedIds.length}
            </span>
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              user(s) selected
            </span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSelectedIds([])}
              className="h-7 text-xs text-slate-500 hover:text-slate-700 dark:text-slate-400"
            >
              Deselect All
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Bulk Message via System Chat */}
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setChatTargetUser(
                  selectedIds.length === 1
                    ? data.find((u) => u.id === selectedIds[0]) ?? null
                    : null
                );
                setChatTargetIds(selectedIds);
                setChatMessageText("");
                setChatDialogOpen(true);
              }}
              className="h-8 text-xs font-semibold text-blue-700 bg-blue-50 border-blue-300 hover:bg-blue-100 dark:bg-blue-950/40 dark:border-blue-700 dark:text-blue-300"
            >
              <MessageSquare className="h-3.5 w-3.5 mr-1" />
              Message Selected ({selectedIds.length})
            </Button>

            {/* Bulk Activate */}
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setBulkActionConfirm({
                  action: "ACTIVATE",
                  title: `Activate ${selectedIds.length} User Account(s)?`,
                  description:
                    "This will immediately change their status to ACTIVE and approve any pending registration fee transactions.",
                })
              }
              className="h-8 text-xs font-semibold text-emerald-700 bg-emerald-50 border-emerald-300 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:border-emerald-700 dark:text-emerald-300"
            >
              <Zap className="h-3.5 w-3.5 mr-1" />
              Bulk Activate
            </Button>

            {/* Bulk Pricing Profile */}
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSelectedBulkProfileId("");
                setBulkProfileDialogOpen(true);
              }}
              className="h-8 text-xs font-semibold text-brand-700 bg-brand-50 border-brand-300 hover:bg-brand-100 dark:bg-brand-950/40 dark:border-brand-700 dark:text-brand-300"
            >
              <BadgePercent className="h-3.5 w-3.5 mr-1" />
              Change Pricing Profile
            </Button>

            {/* Bulk Enable Overdraft */}
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setBulkActionConfirm({
                  action: "ENABLE_OVERDRAFT",
                  title: `Enable Overdraft for ${selectedIds.length} User Account(s)?`,
                  description:
                    "Selected users will be allowed to place orders that take their wallet balance into negative. Future top-ups will automatically pay off the negative balance.",
                })
              }
              className="h-8 text-xs font-semibold text-violet-700 bg-violet-50 border-violet-300 hover:bg-violet-100 dark:bg-violet-950/40 dark:border-violet-700 dark:text-violet-300"
            >
              Enable Overdraft
            </Button>

            {/* Bulk Disable Overdraft */}
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setBulkActionConfirm({
                  action: "DISABLE_OVERDRAFT",
                  title: `Disable Overdraft for ${selectedIds.length} User Account(s)?`,
                  description:
                    "Selected users will no longer be able to place orders without sufficient positive wallet balance.",
                })
              }
              className="h-8 text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Disable Overdraft
            </Button>

            {/* Bulk Freeze */}
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setBulkActionConfirm({
                  action: "FREEZE",
                  title: `Freeze ${selectedIds.length} User Account(s)?`,
                  description:
                    "Frozen users will have their sessions terminated immediately and will not be able to place orders or make requests until unfrozen.",
                  isDestructive: false,
                })
              }
              className="h-8 text-xs text-cyan-700 border-cyan-300 hover:bg-cyan-50 dark:text-cyan-300 dark:border-cyan-800 dark:hover:bg-cyan-950/30"
            >
              <Snowflake className="h-3.5 w-3.5 mr-1" />
              Bulk Freeze
            </Button>

            {/* Bulk Unfreeze */}
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setBulkActionConfirm({
                  action: "UNFREEZE",
                  title: `Unfreeze ${selectedIds.length} User Account(s)?`,
                  description: "This will restore the status of these user accounts to ACTIVE.",
                })
              }
              className="h-8 text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Bulk Unfreeze
            </Button>

            {/* Bulk Delete */}
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setBulkActionConfirm({
                  action: "DELETE",
                  title: `Delete ${selectedIds.length} User Account(s)?`,
                  description:
                    "WARNING: This will permanently delete these user accounts, including all their orders, transactions, delivery reports, and API keys. This action cannot be reversed.",
                  isDestructive: true,
                })
              }
              className="h-8 text-xs text-rose-600 border-rose-300 hover:bg-rose-50 dark:text-rose-400 dark:border-rose-900/60 dark:hover:bg-rose-950/30"
            >
              <Trash2 className="h-3.5 w-3.5 mr-1" />
              Bulk Delete
            </Button>
          </div>
        </div>
      )}

      {/* Main Users Table */}
      <AdminUsersTable
        data={data}
        loading={loading}
        selectedIds={selectedIds}
        onSelect={handleSelect}
        onSelectAll={handleSelectAll}
        currentUserId={currentUser?.id}
        onActivate={handleActivate}
        onDelete={(u) => setDeleteConfirmUser(u)}
        onEdit={(u) => {
          setEditing(u);
          setDialogOpen(true);
        }}
        onManualCredit={(u) => {
          setAdjustingUser(u);
          setAdjustmentMode("CREDIT");
          setAdjustmentDialogOpen(true);
        }}
        onManualDebit={(u) => {
          setAdjustingUser(u);
          setAdjustmentMode("DEBIT");
          setAdjustmentDialogOpen(true);
        }}
        onMessage={(u) => {
          setChatTargetUser(u);
          setChatTargetIds([u.id]);
          setChatMessageText("");
          setChatDialogOpen(true);
        }}
        onToggleOverdraft={handleToggleOverdraft}
        onToggleFreeze={handleFreeze}
      />

      {/* Pagination */}
      <Pagination
        page={page}
        pages={pages}
        total={total}
        onPage={setPage}
        pageSize={pageSize}
        pageSizeOptions={[20, 50, 100, 200, { value: 10000, label: "Show All" }]}
        onPageSizeChange={(newSize) => {
          setPageSize(newSize);
          setPage(1);
        }}
      />

      {/* Single User Overdraft & Limit Dialog */}
      <Dialog
        open={Boolean(overdraftDialogUser)}
        onClose={() => setOverdraftDialogUser(null)}
        title={`Overdraft Settings — ${overdraftDialogUser?.name || "User"}`}
      >
        {overdraftDialogUser && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  {overdraftDialogUser.name}
                </p>
                <p className="text-[11px] text-slate-500">{overdraftDialogUser.email}</p>
              </div>
              <div className="text-right">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">
                  Current Balance
                </span>
                <span
                  className={`text-sm font-black ${
                    overdraftDialogUser.balance < 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {formatGHS(overdraftDialogUser.balance)}
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-violet-200/80 bg-violet-50/40 p-3.5 space-y-3 dark:border-violet-500/20 dark:bg-violet-950/20">
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div className="space-y-0.5">
                  <span className="font-bold text-xs text-slate-900 dark:text-white block">
                    Enable Wallet Overdraft
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block leading-snug">
                    Allow this user to place orders into a negative wallet balance up to their configured overdraft limit. Future top-ups automatically pay off the negative balance first.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={overdraftModalEnabled}
                  onChange={(e) => setOverdraftModalEnabled(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-violet-600 focus:ring-violet-500 dark:border-slate-700 dark:bg-slate-900 cursor-pointer"
                />
              </label>

              {overdraftModalEnabled && (
                <div className="pt-2.5 border-t border-violet-200/60 dark:border-violet-500/20 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold">Overdraft Limit (GHS)</Label>
                    <span className="text-[11px] font-semibold text-violet-700 dark:text-violet-300">
                      {Number(overdraftModalLimit) > 0
                        ? `Lowest allowed balance: −${formatGHS(Number(overdraftModalLimit))}`
                        : "0 = Unlimited overdraft"}
                    </span>
                  </div>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={overdraftModalLimit}
                    onChange={(e) => setOverdraftModalLimit(e.target.value)}
                    placeholder="Enter max overdraft in GHS (0 for unlimited)"
                    className="h-9 text-xs bg-white dark:bg-slate-900"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {[50, 100, 200, 500, 1000, 0].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setOverdraftModalLimit(String(preset))}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold border transition cursor-pointer ${
                          Number(overdraftModalLimit) === preset
                            ? "bg-violet-600 text-white border-violet-600 shadow-xs"
                            : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700"
                        }`}
                      >
                        {preset === 0 ? "Unlimited (0)" : `GHS ${preset}`}
                      </button>
                    ))}
                  </div>
                  {Number(overdraftModalLimit) > 0 && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 bg-white/80 dark:bg-slate-900/60 rounded-lg px-2.5 py-1.5 border border-violet-100 dark:border-violet-500/10">
                      Total purchasing power with overdraft:{" "}
                      <strong className="text-slate-900 dark:text-white">
                        {formatGHS(Math.max(0, overdraftDialogUser.balance + Number(overdraftModalLimit)))}
                      </strong>
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              {overdraftDialogUser.overdraftEnabled ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={savingOverdraft}
                  onClick={() => handleSaveOverdraftSettings(false)}
                  className="text-xs text-rose-600 border-rose-200 hover:bg-rose-50 dark:text-rose-400 dark:border-rose-900/50 dark:hover:bg-rose-950/30"
                >
                  Turn Off Overdraft
                </Button>
              ) : (
                <div />
              )}
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setOverdraftDialogUser(null)}
                  disabled={savingOverdraft}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={() => handleSaveOverdraftSettings()}
                  disabled={savingOverdraft}
                  className="bg-violet-600 text-white hover:bg-violet-700"
                >
                  {savingOverdraft
                    ? "Saving…"
                    : overdraftModalEnabled
                    ? "Save Overdraft Settings"
                    : "Turn Off Overdraft"}
                </Button>
              </div>
            </div>
          </div>
        )}
      </Dialog>

      {/* Single User Deletion Confirmation Dialog */}
      <Dialog
        open={Boolean(deleteConfirmUser)}
        onClose={() => setDeleteConfirmUser(null)}
        title="Delete User Account"
      >
        <div className="space-y-4 text-sm">
          <div className="flex items-start gap-3 rounded-xl bg-rose-50 p-3 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/60">
            <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs text-rose-700 dark:text-rose-300">
              <p className="font-bold">Permanent Deletion Warning</p>
              <p>
                Are you sure you want to permanently delete{" "}
                <span className="font-semibold text-slate-900 dark:text-white">
                  {deleteConfirmUser?.name}
                </span>{" "}
                ({deleteConfirmUser?.email})?
              </p>
              <p className="text-rose-600 dark:text-rose-400">
                This will delete all associated orders, transactions, delivery reports, and chat logs.
                This action cannot be undone.
              </p>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => setDeleteConfirmUser(null)}
              disabled={deletingSingle}
            >
              Cancel
            </Button>
            <Button
              onClick={handleDeleteConfirm}
              disabled={deletingSingle}
              className="bg-rose-600 text-white hover:bg-rose-700"
            >
              {deletingSingle ? "Deleting…" : "Yes, Delete User"}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Bulk Action Confirmation Dialog */}
      <Dialog
        open={Boolean(bulkActionConfirm)}
        onClose={() => setBulkActionConfirm(null)}
        title={bulkActionConfirm?.title || "Confirm Bulk Action"}
      >
        <div className="space-y-4 text-sm">
          <p className="text-slate-600 dark:text-slate-300 text-xs leading-relaxed">
            {bulkActionConfirm?.description}
          </p>

          {bulkActionConfirm?.action === "ENABLE_OVERDRAFT" && (
            <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-3 space-y-2 dark:border-violet-500/30 dark:bg-violet-950/20">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold text-violet-900 dark:text-violet-200">
                  Overdraft Limit per User (GHS)
                </Label>
                <span className="text-[11px] font-medium text-violet-700 dark:text-violet-300">
                  {Number(bulkOverdraftLimit) > 0
                    ? `Max negative: −${formatGHS(Number(bulkOverdraftLimit))}`
                    : "0 = Unlimited"}
                </span>
              </div>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={bulkOverdraftLimit}
                onChange={(e) => setBulkOverdraftLimit(e.target.value)}
                placeholder="e.g. 100.00 (0 for unlimited)"
                className="h-9 text-xs bg-white dark:bg-slate-900"
              />
              <div className="flex flex-wrap gap-1.5">
                {[50, 100, 200, 500, 1000, 0].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setBulkOverdraftLimit(String(preset))}
                    className={`rounded-md px-2 py-0.5 text-[10px] font-semibold border transition cursor-pointer ${
                      Number(bulkOverdraftLimit) === preset
                        ? "bg-violet-600 text-white border-violet-600"
                        : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700"
                    }`}
                  >
                    {preset === 0 ? "Unlimited (0)" : `GHS ${preset}`}
                  </button>
                ))}
              </div>
            </div>
          )}

          {bulkActionConfirm?.isDestructive && (
            <div className="rounded-xl bg-rose-50 p-3 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/60 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>This operation affects {selectedIds.length} accounts and cannot be reversed.</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => setBulkActionConfirm(null)}
              disabled={bulkProcessing}
            >
              Cancel
            </Button>
            <Button
              onClick={handleExecuteBulkAction}
              disabled={bulkProcessing}
              className={
                bulkActionConfirm?.isDestructive
                  ? "bg-rose-600 text-white hover:bg-rose-700"
                  : "bg-brand-600 text-white hover:bg-brand-700"
              }
            >
              {bulkProcessing ? "Processing…" : "Confirm & Proceed"}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Bulk Change Pricing Profile Dialog */}
      <Dialog
        open={bulkProfileDialogOpen}
        onClose={() => setBulkProfileDialogOpen(false)}
        title={`Change Pricing Profile (${selectedIds.length} user${selectedIds.length === 1 ? "" : "s"})`}
      >
        <div className="space-y-4 text-sm">
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Select the pricing profile you want to assign to the{" "}
            <span className="font-semibold text-slate-900 dark:text-white">
              {selectedIds.length} selected user(s)
            </span>
            . All future data bundle orders placed by these accounts will follow the rates of the selected profile.
          </p>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Target Pricing Profile
            </label>
            <select
              value={selectedBulkProfileId}
              onChange={(e) => setSelectedBulkProfileId(e.target.value)}
              className="w-full h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 outline-none transition focus:border-brand-500 dark:border-white/10 dark:bg-[#0d1526] dark:text-slate-100 cursor-pointer"
            >
              <option value="">Default (Standard Platform Pricing)</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => setBulkProfileDialogOpen(false)}
              disabled={bulkProcessing}
            >
              Cancel
            </Button>
            <Button
              onClick={handleExecuteBulkProfileChange}
              disabled={bulkProcessing}
              className="bg-brand-600 text-white hover:bg-brand-700"
            >
              {bulkProcessing ? "Updating…" : `Apply to ${selectedIds.length} User(s)`}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* System Chat Message Dialog */}
      <Dialog
        open={chatDialogOpen}
        onClose={() => {
          setChatDialogOpen(false);
          setChatTargetUser(null);
          setChatTargetIds([]);
        }}
        title={
          chatTargetIds.length > 1
            ? `Message ${chatTargetIds.length} Selected Users via System Chat`
            : `Message ${chatTargetUser?.name || "User"} via System Chat`
        }
      >
        <form onSubmit={handleSendChatMessage} className="space-y-4 text-sm">
          {chatTargetUser && chatTargetIds.length === 1 ? (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {chatTargetUser.name}
                </p>
                <p className="text-[11px] text-slate-500 truncate">{chatTargetUser.email}</p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const uid = chatTargetUser.id;
                    setChatDialogOpen(false);
                    window.dispatchEvent(
                      new CustomEvent("open-system-chat", { detail: { userId: uid } })
                    );
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-brand-700 hover:bg-brand-50 dark:border-brand-500/30 dark:bg-slate-900 dark:text-brand-300"
                >
                  <MessageSquare className="h-3 w-3" />
                  <span>Live Widget</span>
                </button>
                <Link
                  href={`/admin/chat?userId=${chatTargetUser.id}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <span>Full Thread</span>
                  <ExternalLink className="h-3 w-3" />
                </Link>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              This message will be delivered directly into the website system chat inbox of the{" "}
              <span className="font-semibold text-slate-900 dark:text-white">
                {chatTargetIds.length} selected user(s)
              </span>
              .
            </p>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Message
            </label>
            <textarea
              rows={4}
              value={chatMessageText}
              onChange={(e) => setChatMessageText(e.target.value)}
              placeholder="Type your message to the user…"
              maxLength={2000}
              required
              autoFocus
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-brand-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <div className="flex justify-end text-[11px] text-slate-400">
              {chatMessageText.length} / 2000
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setChatDialogOpen(false);
                setChatTargetUser(null);
                setChatTargetIds([]);
              }}
              disabled={sendingChat}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!chatMessageText.trim() || sendingChat}
              className="bg-brand-600 text-white hover:bg-brand-700"
            >
              <Send className="h-3.5 w-3.5 mr-1.5" />
              {sendingChat
                ? "Sending…"
                : chatTargetIds.length > 1
                ? `Send to ${chatTargetIds.length} Users`
                : "Send Message"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Add / Edit User Dialog */}
      <UserFormDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        user={editing}
        profiles={profiles}
        onSaved={load}
      />

      {/* Manual Credit / Debit Dialog */}
      <ManualCreditDialog
        open={adjustmentDialogOpen}
        initialMode={adjustmentMode}
        onClose={() => {
          setAdjustmentDialogOpen(false);
          setAdjustingUser(null);
        }}
        user={adjustingUser}
        onAdjusted={load}
      />
    </div>
  );
}


"use client";

import * as React from "react";
import { Users, ChevronDown, Search, Check, X } from "lucide-react";

export interface VerificationUserOption {
  id: string;
  name: string | null;
  email: string;
  phone?: string | null;
  count: number;
}

interface UserFilterDropdownProps {
  users: VerificationUserOption[];
  selectedUserIds: Set<string>;
  onChange: (next: Set<string>) => void;
  loading?: boolean;
}

export function UserFilterDropdown({
  users,
  selectedUserIds,
  onChange,
  loading = false,
}: UserFilterDropdownProps) {
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const userMap = React.useMemo(() => {
    return new Map(users.map((u) => [u.id, u]));
  }, [users]);

  const filteredUsers = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        (u.name ?? "").toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone ?? "").toLowerCase().includes(q)
    );
  }, [users, search]);

  const toggleUser = (id: string) => {
    const next = new Set(selectedUserIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next);
  };

  const clearAll = () => {
    onChange(new Set());
  };

  const buttonLabel = React.useMemo(() => {
    if (selectedUserIds.size === 0) return "All Users";
    if (selectedUserIds.size === 1) {
      const onlyId = Array.from(selectedUserIds)[0];
      const user = userMap.get(onlyId);
      return user?.name?.trim() || user?.email || "1 User Selected";
    }
    return `${selectedUserIds.size} Users Selected`;
  }, [selectedUserIds, userMap]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex h-8.5 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold shadow-sm transition focus:outline-none ${
          selectedUserIds.size > 0
            ? "border-brand-500 bg-brand-50 text-brand-700 dark:border-brand-500/50 dark:bg-brand-500/10 dark:text-brand-300"
            : "border-slate-200 bg-white text-slate-900 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
        }`}
      >
        <Users className="h-3.5 w-3.5 shrink-0 opacity-80" />
        <span className="max-w-[140px] truncate">{buttonLabel}</span>
        {selectedUserIds.size > 0 ? (
          <span
            role="button"
            tabIndex={0}
            aria-label="Clear user filter"
            onClick={(e) => {
              e.stopPropagation();
              clearAll();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.stopPropagation();
                e.preventDefault();
                clearAll();
              }
            }}
            className="ml-0.5 rounded-full p-0.5 hover:bg-brand-200/60 dark:hover:bg-brand-500/30"
          >
            <X className="h-3 w-3" />
          </span>
        ) : (
          <ChevronDown className={`h-3.5 w-3.5 shrink-0 opacity-60 transition ${open ? "rotate-180" : ""}`} />
        )}
      </button>

      {open && (
        <div className="absolute left-0 z-40 mt-1.5 w-72 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
          {/* Search input */}
          <div className="border-b border-slate-100 p-2 dark:border-slate-800">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                autoFocus
                placeholder="Search users by name or email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>
          </div>

          {/* All users option */}
          <button
            type="button"
            onClick={() => {
              clearAll();
              setOpen(false);
            }}
            className={`flex w-full items-center justify-between border-b border-slate-100 px-3 py-2 text-left text-xs transition dark:border-slate-800 ${
              selectedUserIds.size === 0
                ? "bg-brand-50/70 font-semibold text-brand-700 dark:bg-brand-500/10 dark:text-brand-300"
                : "text-slate-700 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800/60"
            }`}
          >
            <span>All Users</span>
            {selectedUserIds.size === 0 && <Check className="h-3.5 w-3.5 shrink-0" />}
          </button>

          {/* User list */}
          <div className="max-h-64 overflow-y-auto py-1">
            {loading ? (
              <div className="px-3 py-6 text-center text-xs text-slate-400">Loading users...</div>
            ) : filteredUsers.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-slate-400">
                {users.length === 0 ? "No users with matching requests" : "No users match your search"}
              </div>
            ) : (
              filteredUsers.map((user) => {
                const isSelected = selectedUserIds.has(user.id);
                return (
                  <button
                    key={user.id}
                    type="button"
                    onClick={() => toggleUser(user.id)}
                    className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs transition ${
                      isSelected
                        ? "bg-brand-50/60 text-brand-900 dark:bg-brand-500/10 dark:text-brand-100"
                        : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/60"
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                        isSelected
                          ? "border-brand-600 bg-brand-600 text-white"
                          : "border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-800"
                      }`}
                    >
                      {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">
                        {user.name?.trim() || user.email}
                      </div>
                      {user.name?.trim() && (
                        <div className="truncate text-[10px] text-slate-400">{user.email}</div>
                      )}
                    </div>
                    <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {user.count}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {/* Footer */}
          {selectedUserIds.size > 0 && (
            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-3 py-2 text-[11px] dark:border-slate-800 dark:bg-slate-800/40">
              <span className="font-medium text-slate-600 dark:text-slate-300">
                {selectedUserIds.size} selected
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={clearAll}
                  className="font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="font-semibold text-brand-600 hover:text-brand-700 dark:text-brand-400"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

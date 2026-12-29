"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, Loader2, ShieldBan, Trash2, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  isHeaderLine,
  normalizeTextNumbers,
  parseOrderLine,
  type OrderParsePackage,
} from "@/lib/order-parse";
import { getNetworkFromGhanaPhone } from "@/lib/phone-utils";
import type { Line } from "@/components/send/queue-list";

export type LineStatus =
  | "blank"
  | "header"
  | "verified"
  | "checking"
  | "unverified"
  | "duplicate"
  | "mismatch_blocked"
  | "mismatch_warn"
  | "invalid";

export interface AnalyzedLine {
  raw: string;
  status: LineStatus;
  parsed: Line | null;
  detectedNetwork: "MTN" | "TELECEL" | "AIRTELTIGO" | null;
  reason?: string;
}

function baseNetworkOf(net: string): "MTN" | "TELECEL" | "AIRTELTIGO" {
  const upper = net.toUpperCase();
  if (upper.startsWith("TELECEL")) return "TELECEL";
  if (upper.startsWith("AIRTELTIGO")) return "AIRTELTIGO";
  return "MTN";
}

function displayNet(net: "MTN" | "TELECEL" | "AIRTELTIGO"): string {
  if (net === "TELECEL") return "Telecel";
  if (net === "AIRTELTIGO") return "AirtelTigo";
  return "MTN";
}

export function analyzeBulkLines(
  text: string,
  packages: OrderParsePackage[],
  selectedNetwork: string,
  networkStatus: Record<string, boolean>,
  verificationMap: Record<string, "verified" | "unverified">,
  mtnVerifyEnabled: boolean
): AnalyzedLine[] {
  if (!text) return [];
  const rawLines = text.split(/\r?\n/);
  const selectedBase = baseNetworkOf(selectedNetwork);
  const seenPhones = new Set<string>();

  return rawLines.map((raw) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      return { raw, status: "blank", parsed: null, detectedNetwork: null };
    }
    if (isHeaderLine(trimmed)) {
      return { raw, status: "header", parsed: null, detectedNetwork: null };
    }

    const parsed = parseOrderLine(trimmed, packages, selectedNetwork);
    if (!parsed) {
      return {
        raw,
        status: "invalid",
        parsed: null,
        detectedNetwork: null,
        reason: "Invalid format or unavailable GB package",
      };
    }

    const detected = getNetworkFromGhanaPhone(parsed.phoneNumber);

    // Detect network mismatch (e.g., MTN prefix pasted under AirtelTigo while MTN is off)
    if (detected && detected !== selectedBase) {
      const detectedIsPaused = networkStatus[detected] === false;
      if (detectedIsPaused) {
        return {
          raw,
          status: "mismatch_blocked",
          parsed,
          detectedNetwork: detected,
          reason: `${displayNet(detected)} is currently OFF — cannot place on ${displayNet(selectedBase)}`,
        };
      }
      // Track duplicate check after mismatch warning
      if (seenPhones.has(parsed.phoneNumber)) {
        return {
          raw,
          status: "duplicate",
          parsed,
          detectedNetwork: detected,
          reason: "Duplicate phone number",
        };
      }
      seenPhones.add(parsed.phoneNumber);
      return {
        raw,
        status: "mismatch_warn",
        parsed,
        detectedNetwork: detected,
        reason: `Looks like ${displayNet(detected)} number (selected: ${displayNet(selectedBase)})`,
      };
    }

    if (seenPhones.has(parsed.phoneNumber)) {
      return {
        raw,
        status: "duplicate",
        parsed,
        detectedNetwork: detected,
        reason: "Duplicate phone number",
      };
    }
    seenPhones.add(parsed.phoneNumber);

    // Verification status for MTN numbers
    if (selectedBase === "MTN" && mtnVerifyEnabled) {
      const v = verificationMap[parsed.phoneNumber];
      if (v === "unverified") {
        return {
          raw,
          status: "unverified",
          parsed,
          detectedNetwork: detected,
          reason: "Unverified MTN number",
        };
      }
      if (v === "verified") {
        return {
          raw,
          status: "verified",
          parsed,
          detectedNetwork: detected,
        };
      }
      return {
        raw,
        status: "checking",
        parsed,
        detectedNetwork: detected,
      };
    }

    return {
      raw,
      status: "verified",
      parsed,
      detectedNetwork: detected,
    };
  });
}

interface HighlightedBulkEditorProps {
  value: string;
  onChange: (next: string) => void;
  analyzed: AnalyzedLine[];
  disabled?: boolean;
  placeholder?: string;
  checkingVerification?: boolean;
  onRemoveByStatuses: (statuses: LineStatus[]) => void;
  onClear: () => void;
}

export function HighlightedBulkEditor({
  value,
  onChange,
  analyzed,
  disabled = false,
  placeholder,
  checkingVerification = false,
  onRemoveByStatuses,
  onClear,
}: HighlightedBulkEditorProps) {
  const backdropRef = React.useRef<HTMLDivElement>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  const syncScroll = () => {
    if (!backdropRef.current || !textareaRef.current) return;
    backdropRef.current.scrollTop = textareaRef.current.scrollTop;
    backdropRef.current.scrollLeft = textareaRef.current.scrollLeft;
  };

  const counts = React.useMemo(() => {
    let verified = 0;
    let unverified = 0;
    let duplicate = 0;
    let mismatchBlocked = 0;
    let mismatchWarn = 0;
    let invalid = 0;
    for (const l of analyzed) {
      if (l.status === "verified") verified++;
      else if (l.status === "unverified") unverified++;
      else if (l.status === "duplicate") duplicate++;
      else if (l.status === "mismatch_blocked") mismatchBlocked++;
      else if (l.status === "mismatch_warn") mismatchWarn++;
      else if (l.status === "invalid") invalid++;
    }
    return { verified, unverified, duplicate, mismatchBlocked, mismatchWarn, invalid };
  }, [analyzed]);

  const hasContent = value.trim().length > 0;
  const lineBg = (status: LineStatus) => {
    switch (status) {
      case "verified":
        return "bg-emerald-500/15 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300";
      case "unverified":
        return "bg-orange-500/20 text-orange-900 dark:bg-orange-500/25 dark:text-orange-200";
      case "duplicate":
        return "bg-amber-500/20 text-amber-900 dark:bg-amber-500/25 dark:text-amber-200";
      case "mismatch_blocked":
        return "bg-rose-500/20 text-rose-900 dark:bg-rose-500/30 dark:text-rose-200";
      case "mismatch_warn":
        return "bg-amber-500/15 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200";
      case "invalid":
        return "bg-rose-500/15 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300";
      case "checking":
        return "bg-slate-200/60 text-slate-700 dark:bg-white/10 dark:text-slate-300";
      case "header":
        return "text-slate-400 dark:text-slate-500 italic";
      default:
        return "text-transparent";
    }
  };

  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition-colors focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20 dark:border-white/10 dark:bg-[#0d1424]",
        disabled && "opacity-60"
      )}
    >
      {/* Synchronized Highlighted Backdrop + Transparent Textarea */}
      <div className="relative min-h-[200px] w-full">
        <div
          ref={backdropRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-auto whitespace-pre-wrap break-words px-4 py-3 font-mono text-sm leading-6"
        >
          {hasContent &&
            analyzed.map((line, i) => (
              <div
                key={i}
                className={cn(
                  "min-h-[1.5rem] rounded-[4px] px-1 -mx-1",
                  lineBg(line.status)
                )}
              >
                {line.raw || "\u200b"}
              </div>
            ))}
        </div>

        <textarea
          ref={textareaRef}
          rows={8}
          value={value}
          disabled={disabled}
          spellCheck={false}
          placeholder={placeholder}
          onScroll={syncScroll}
          onChange={(e) => onChange(e.target.value)}
          onPaste={(e) => {
            if (disabled) {
              e.preventDefault();
              return;
            }
            const pasted = e.clipboardData?.getData("text");
            if (pasted) {
              e.preventDefault();
              const converted = normalizeTextNumbers(pasted);
              const target = e.currentTarget;
              const start = target.selectionStart ?? 0;
              const end = target.selectionEnd ?? 0;
              const val = target.value;
              onChange(val.slice(0, start) + converted + val.slice(end));
            }
          }}
          onBlur={() => {
            if (value && !disabled) {
              onChange(normalizeTextNumbers(value));
            }
          }}
          className={cn(
            "relative z-10 min-h-[200px] w-full resize-y bg-transparent px-4 py-3 font-mono text-sm leading-6 outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500",
            hasContent
              ? "text-transparent caret-slate-900 selection:bg-blue-500/30 dark:caret-white"
              : "text-slate-900 dark:text-slate-100"
          )}
        />
      </div>

      {/* Inside-the-box Status Legend & One-Click Cleanup Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 bg-slate-50/90 px-3 py-2 text-xs dark:border-white/10 dark:bg-white/[0.03]">
        <div className="flex flex-wrap items-center gap-2">
          {!hasContent ? (
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Lines highlight live as you paste:{" "}
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">Green = Verified</span>{" "}
              ·{" "}
              <span className="font-semibold text-orange-600 dark:text-orange-400">Orange = Unverified</span>{" "}
              ·{" "}
              <span className="font-semibold text-rose-600 dark:text-rose-400">Red = Blocked/Invalid</span>
            </span>
          ) : (
            <>
              {counts.verified > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" /> {counts.verified} Verified
                </span>
              )}
              {counts.unverified > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-orange-500/20 px-2 py-0.5 text-[11px] font-bold text-orange-800 dark:text-orange-300">
                  <AlertTriangle className="h-3 w-3" /> {counts.unverified} Unverified
                </span>
              )}
              {counts.duplicate > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                  {counts.duplicate} Duplicate
                </span>
              )}
              {counts.mismatchBlocked > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2 py-0.5 text-[11px] font-bold text-rose-800 dark:text-rose-300">
                  <ShieldBan className="h-3 w-3" /> {counts.mismatchBlocked} Network OFF
                </span>
              )}
              {counts.mismatchWarn > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-3 w-3" /> {counts.mismatchWarn} Wrong Prefix
                </span>
              )}
              {counts.invalid > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                  <XCircle className="h-3 w-3" /> {counts.invalid} Invalid
                </span>
              )}
              {checkingVerification && (
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                  <Loader2 className="h-3 w-3 animate-spin" /> Checking...
                </span>
              )}
            </>
          )}
        </div>

        {hasContent && !disabled && (
          <div className="flex flex-wrap items-center gap-1.5">
            {counts.mismatchBlocked > 0 && (
              <button
                type="button"
                onClick={() => onRemoveByStatuses(["mismatch_blocked"])}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-rose-300 bg-rose-50 px-2 text-[11px] font-bold text-rose-800 transition hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200"
              >
                <Trash2 className="h-3 w-3" /> Remove Blocked ({counts.mismatchBlocked})
              </button>
            )}
            {counts.unverified > 0 && (
              <button
                type="button"
                onClick={() => onRemoveByStatuses(["unverified"])}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-orange-300 bg-orange-50 px-2 text-[11px] font-bold text-orange-900 transition hover:bg-orange-100 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-200"
              >
                <Trash2 className="h-3 w-3" /> Remove Unverified ({counts.unverified})
              </button>
            )}
            {counts.duplicate > 0 && (
              <button
                type="button"
                onClick={() => onRemoveByStatuses(["duplicate"])}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 text-[11px] font-bold text-amber-900 transition hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200"
              >
                <Trash2 className="h-3 w-3" /> Remove Duplicates ({counts.duplicate})
              </button>
            )}
            {counts.invalid > 0 && (
              <button
                type="button"
                onClick={() => onRemoveByStatuses(["invalid"])}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-rose-200 bg-rose-50/70 px-2 text-[11px] font-bold text-rose-700 transition hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
              >
                <Trash2 className="h-3 w-3" /> Remove Invalid ({counts.invalid})
              </button>
            )}
            <button
              type="button"
              onClick={onClear}
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
            >
              Clear
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

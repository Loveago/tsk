"use client";

import * as React from "react";
import Link from "next/link";
import { useToast } from "@/components/toast";
import { QueueList, SendSummary, type Line } from "@/components/send/queue-list";
import { NETWORKS, formatGHS } from "@/lib/types";
import {
  NETWORK_LABELS,
  parseOrderLine,
  normalizeTextNumbers,
  splitOrderLines,
  isHeaderLine,
  removePhoneNumbersFromRawText,
} from "@/lib/order-parse";
import { isMtnPrefix, detectNetworkNameByPrefix } from "@/lib/phone-utils";
import { cn } from "@/lib/utils";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { LiveDeliverySpeedCard } from "@/components/send/live-delivery-speed-card";
import { WhatsAppChannelWidget, type WhatsAppChannelConfig } from "@/components/whatsapp-channel-widget";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Copy,
  Download,
  FileUp,
  Loader2,
  X,
  Send,
  ShieldAlert,
  Trash2,
  UploadCloud,
  Wallet,
} from "lucide-react";

interface Pkg {
  id: string;
  network: string;
  name: string;
  gbAmount: number;
  price: number | null;
}

interface PortedNumberItem {
  phoneNumber: string;
  detectedNetwork: string;
  gbAmount: number;
}

const DRAFT_STORAGE_KEY = "tsk_send_orders_draft_v1";

export default function SendOrderPage() {
  const { toast } = useToast();
  const [packages, setPackages] = React.useState<Pkg[]>([]);
  const [submissionEnabled, setSubmissionEnabled] = React.useState(true);
  const [networkStatus, setNetworkStatus] = React.useState<Record<string, boolean>>({
    MTN: true,
    TELECEL: true,
    AIRTELTIGO: true,
    AIRTELTIGO_BIGTIME: true,
  });
  const [isHalted, setIsHalted] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [network, setNetwork] = React.useState<string>("MTN");
  const isCurrentNetworkPaused = networkStatus[network] === false || isHalted;
  const [tab, setTab] = React.useState<"upload" | "paste">("paste");
  const [bulkText, setBulkText] = React.useState("");
  const [fileName, setFileName] = React.useState<string | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);
  const [lines, setLines] = React.useState<Line[]>([]);
  const [submitting, setSubmitting] = React.useState(false);
  const [result, setResult] = React.useState<string | null>(null);
  const [userBalance, setUserBalance] = React.useState<number | null>(null);
  const [overdraftEnabled, setOverdraftEnabled] = React.useState<boolean>(false);
  const [overdraftLimit, setOverdraftLimit] = React.useState<number>(0);
  const [draftLoaded, setDraftLoaded] = React.useState(false);
  const [copiedBulkText, setCopiedBulkText] = React.useState(false);
  const [copiedFromModal, setCopiedFromModal] = React.useState(false);
  const [whatsappChannel, setWhatsappChannel] = React.useState<WhatsAppChannelConfig | null>(null);
  const [pricingProfileDisabled, setPricingProfileDisabled] = React.useState(false);
  const [pricingProfileDisabledMessage, setPricingProfileDisabledMessage] = React.useState<string | null>(null);

  // Insufficient balance dialog state
  const [insufficientBalanceModal, setInsufficientBalanceModal] = React.useState<{
    needed: number;
    balance: number;
    deficit: number;
    orders: Line[];
    message?: string;
  } | null>(null);

  const fileRef = React.useRef<HTMLInputElement>(null);
  const isSubmittingRef = React.useRef(false);

  // State for confirming active orders (pending or processing)
  const [pendingActiveOrders, setPendingActiveOrders] = React.useState<{
    allOrders: Line[];
    activeOrders: Array<{ phoneNumber: string; status: string; network?: string; gbAmount?: number }>;
    activeNumbers: string[];
    cleanOrders: Line[];
    mode: "add" | "submit";
    rawText: string | null;
    skipped?: number;
  } | null>(null);
  const [copiedActiveNumbers, setCopiedActiveNumbers] = React.useState(false);

  // State for confirming unverified MTN numbers
  const [pendingUnverified, setPendingUnverified] = React.useState<{
    toAdd: Line[];
    unverifiedNumbers: string[];
    verifiedItems: Line[];
    verificationEnabled: boolean;
    rawText: string | null;
    mode: "add" | "submit";
  } | null>(null);

  // State for confirming ported numbers
  const [pendingPorted, setPendingPorted] = React.useState<{
    toAdd: Line[];
    portedItems: PortedNumberItem[];
    nonPortedItems: Line[];
    rawText: string | null;
  } | null>(null);

  // State for duplicate confirmation modal when sending orders
  const [pendingDuplicates, setPendingDuplicates] = React.useState<{
    duplicateNumbers: string[];
    totalDuplicateCount: number;
    uniqueOrders: Line[];
    skipped: number;
    rawText: string | null;
    mode: "add" | "submit";
  } | null>(null);

  // Live auto-parse verification cache
  const [verificationMap, setVerificationMap] = React.useState<
    Record<string, "verified" | "unverified">
  >({});
  const [mtnVerifyEnabled, setMtnVerifyEnabled] = React.useState<boolean>(true);
  const [checkingLiveVerification, setCheckingLiveVerification] = React.useState(false);

  const fetchBalance = React.useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me");
      if (res.ok) {
        const d = await res.json();
        if (d.user && typeof d.user.balance === "number") {
          setUserBalance(d.user.balance);
        }
        if (d.user && typeof d.user.overdraftEnabled === "boolean") {
          setOverdraftEnabled(d.user.overdraftEnabled);
        }
        if (d.user && typeof d.user.overdraftLimit === "number") {
          setOverdraftLimit(d.user.overdraftLimit);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  React.useEffect(() => {
    const onBalanceUpdate = (e: Event) => {
      const customEvent = e as CustomEvent<{ balance?: number }>;
      if (customEvent.detail && typeof customEvent.detail.balance === "number") {
        setUserBalance(customEvent.detail.balance);
      } else {
        void fetchBalance();
      }
    };
    window.addEventListener("balance-update", onBalanceUpdate);
    return () => {
      window.removeEventListener("balance-update", onBalanceUpdate);
    };
  }, [fetchBalance]);

  React.useEffect(() => {
    fetch("/api/packages")
      .then((r) => r.json())
      .then((d) => {
        setPackages(d.packages ?? []);
        if (d.submissionEnabled !== undefined) {
          setSubmissionEnabled(d.submissionEnabled);
        }
        if (d.networkStatus) {
          setNetworkStatus(d.networkStatus);
          setNetwork((currentNet) => {
            if (d.networkStatus[currentNet] === false || d.isHalted) {
              const activeNet = NETWORKS.find((net) => d.networkStatus[net] !== false) || "TELECEL";
              return activeNet;
            }
            return currentNet;
          });
        }
        if (d.isHalted !== undefined) {
          setIsHalted(d.isHalted);
        }
        if (typeof d.userBalance === "number") {
          setUserBalance(d.userBalance);
        }
        if (typeof d.overdraftEnabled === "boolean") {
          setOverdraftEnabled(d.overdraftEnabled);
        }
        if (typeof d.overdraftLimit === "number") {
          setOverdraftLimit(d.overdraftLimit);
        }
        if (d.whatsappChannel) {
          setWhatsappChannel(d.whatsappChannel);
        }
        if (d.pricingProfileDisabled !== undefined) {
          setPricingProfileDisabled(Boolean(d.pricingProfileDisabled));
        }
        if (d.pricingProfileDisabledMessage) {
          setPricingProfileDisabledMessage(d.pricingProfileDisabledMessage);
        }
      })
      .catch(() => toast("Failed to load packages", "error"))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ensure selected network is never a deactivated network
  React.useEffect(() => {
    if (networkStatus && networkStatus[network] === false) {
      const activeNet = NETWORKS.find((net) => networkStatus[net] !== false) || "TELECEL";
      setNetwork(activeNet);
    }
  }, [networkStatus, network]);


  // Restore draft from localStorage on mount
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.bulkText) {
          setBulkText(parsed.bulkText);
          setTab("paste");
        }
        if (Array.isArray(parsed.lines) && parsed.lines.length > 0) {
          setLines(parsed.lines);
        }
        if (parsed.network && NETWORKS.includes(parsed.network)) {
          setNetwork(parsed.network);
        }
      }
    } catch {
      // ignore
    }
    setDraftLoaded(true);
  }, []);

  // Save draft to localStorage when bulkText or lines changes
  React.useEffect(() => {
    if (!draftLoaded || typeof window === "undefined") return;
    try {
      if (bulkText.trim() || lines.length > 0) {
        localStorage.setItem(
          DRAFT_STORAGE_KEY,
          JSON.stringify({ bulkText, lines, network })
        );
      } else {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }, [bulkText, lines, network, draftLoaded]);

  // If the selected network has no packages, fall back to the first one that does.
  React.useEffect(() => {
    if (loading || !packages.length) return;
    if (packages.some((p) => p.network === network)) return;
    const first = NETWORKS.find((n) => packages.some((p) => p.network === n));
    if (first) setNetwork(first);
  }, [packages, loading, network]);

  const checkPortedAndAdd = (items: Line[], skipped = 0) => {
    // Check for non-standard MTN prefixes (potentially ported numbers)
    const portedItems: PortedNumberItem[] = [];
    for (const item of items) {
      if (item.network === "MTN" && !isMtnPrefix(item.phoneNumber)) {
        portedItems.push({
          phoneNumber: item.phoneNumber,
          detectedNetwork: detectNetworkNameByPrefix(item.phoneNumber),
          gbAmount: item.gbAmount,
        });
      }
    }

    if (portedItems.length > 0) {
      setPendingPorted({
        toAdd: items,
        portedItems,
        nonPortedItems: items.filter(
          (item) => !(item.network === "MTN" && !isMtnPrefix(item.phoneNumber))
        ),
        rawText: null,
      });
      return;
    }

    setLines((l) => [...l, ...items]);
    toast(
      `${items.length} order(s) added${skipped > 0 ? ` — ${skipped} invalid line(s) skipped` : ""}`,
      "success"
    );
  };

  const checkActiveOrders = async (
    phoneNumbers: string[]
  ): Promise<{
    hasActiveOrders: boolean;
    activeNumbers: string[];
    activeOrders: Array<{ phoneNumber: string; status: string; network?: string; gbAmount?: number }>;
  }> => {
    if (!phoneNumbers.length) {
      return { hasActiveOrders: false, activeNumbers: [], activeOrders: [] };
    }
    try {
      const res = await fetch("/api/orders/check-active", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phoneNumbers }),
      });
      if (res.ok) {
        return await res.json();
      }
    } catch (err) {
      console.error("Failed to check active orders:", err);
    }
    return { hasActiveOrders: false, activeNumbers: [], activeOrders: [] };
  };

  const proceedWithMtnVerification = async (
    itemsToAdd: Line[],
    skipped = 0,
    source?: string,
    rawText?: string
  ) => {
    const mtnItems = itemsToAdd.filter((item) => item.network === "MTN");
    if (mtnItems.length > 0) {
      try {
        const checkRes = await fetch("/api/mtn-verification/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phoneNumbers: mtnItems.map((item) => item.phoneNumber) }),
        });
        if (checkRes.ok) {
          const checkData = await checkRes.json();
          const unverifiedList: string[] = checkData.unverifiedNumbers ?? [];
          if (Boolean(checkData.verificationEnabled) && unverifiedList.length > 0) {
            const unverifiedSet = new Set(unverifiedList);
            setPendingUnverified({
              toAdd: itemsToAdd,
              unverifiedNumbers: unverifiedList,
              verifiedItems: itemsToAdd.filter((item) => !unverifiedSet.has(item.phoneNumber)),
              verificationEnabled: true,
              rawText: source === "pasted text" ? (rawText ?? null) : null,
              mode: "add",
            });
            return;
          }
        } else {
          const errorData = await checkRes.json().catch(() => null);
          toast(errorData?.message || "Failed to verify MTN numbers. Please try again.", "error");
          return;
        }
      } catch {
        toast("Network error verifying MTN numbers. Please try again.", "error");
        return;
      }
    }

    checkPortedAndAdd(itemsToAdd, skipped);
  };

  const confirmActiveOrdersRemoval = async () => {
    if (!pendingActiveOrders) return;
    const modal = pendingActiveOrders;
    setPendingActiveOrders(null);

    const activeSet = new Set(modal.activeNumbers);
    const cleanOrders = modal.cleanOrders;
    const activeCount = modal.activeNumbers.length;

    // Remove matching numbers from textarea if rawText or bulkText is present
    if (modal.rawText || bulkText.trim()) {
      const sourceText = modal.rawText || bulkText;
      const updatedText = removePhoneNumbersFromRawText(sourceText, activeSet);
      setBulkText(updatedText);
    }

    if (modal.mode === "submit") {
      setLines(cleanOrders);

      if (cleanOrders.length === 0) {
        isSubmittingRef.current = false;
        setSubmitting(false);
        toast("All entered orders have active orders in progress. Queue cleared.", "info");
        return;
      }

      toast(
        `Removed ${activeCount} active order(s). Continuing with remaining ${cleanOrders.length} order(s)...`,
        "info"
      );

      await proceedSubmitFlow(cleanOrders);
      return;
    }

    // modal.mode === "add"
    if (cleanOrders.length === 0) {
      toast("All entered numbers currently have active orders in progress. No orders added.", "info");
      return;
    }

    toast(
      `Removed ${activeCount} active number(s). Adding remaining ${cleanOrders.length} order(s)...`,
      "info"
    );

    await proceedWithMtnVerification(
      cleanOrders,
      modal.skipped ?? 0,
      "pasted text",
      modal.rawText ?? undefined
    );
  };

  const cancelActiveOrdersModal = () => {
    isSubmittingRef.current = false;
    setSubmitting(false);
    setPendingActiveOrders(null);
    toast("Action cancelled — active orders were not removed", "info");
  };

  const copyActiveNumbers = async () => {
    if (!pendingActiveOrders) return;
    const textToCopy = pendingActiveOrders.activeOrders
      .map((item) => {
        const orderLine = pendingActiveOrders.allOrders.find((l) => l.phoneNumber === item.phoneNumber);
        const gb = orderLine?.gbAmount ? ` ${orderLine.gbAmount}GB` : "";
        return `${item.phoneNumber}${gb} (${item.status})`;
      })
      .join("\n");

    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = textToCopy;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      setCopiedActiveNumbers(true);
      toast(`Copied ${pendingActiveOrders.activeOrders.length} active numbers to clipboard`, "success");
      setTimeout(() => setCopiedActiveNumbers(false), 2000);
    } catch {
      toast("Failed to copy to clipboard", "error");
    }
  };

    const parsedFromText = React.useMemo(() => {
    if (!bulkText.trim() || tab !== "paste" || isCurrentNetworkPaused || !packages.length) {
      return { items: [] as Line[], duplicateFlags: [] as boolean[], duplicateNumbers: [] as string[], skipped: 0 };
    }
    const rawLines = splitOrderLines(bulkText);
    const items: Line[] = [];
    const seen = new Set<string>();
    const dupFlags: boolean[] = [];
    const dupSet = new Set<string>();
    let skipped = 0;

    rawLines.forEach((line) => {
      if (isHeaderLine(line)) return;
      const parsedLine = parseOrderLine(line, packages, network);
      if (parsedLine) {
        const isDup = seen.has(parsedLine.phoneNumber);
        seen.add(parsedLine.phoneNumber);
        if (isDup) dupSet.add(parsedLine.phoneNumber);
        items.push(parsedLine);
        dupFlags.push(isDup);
      } else {
        skipped++;
      }
    });

    return {
      items,
      duplicateFlags: dupFlags,
      duplicateNumbers: Array.from(dupSet),
      skipped,
    };
  }, [bulkText, tab, isCurrentNetworkPaused, packages, network]);

  // Auto-verify parsed MTN numbers whenever text is pasted/changed (debounced)
  React.useEffect(() => {
    if (tab !== "paste" || isCurrentNetworkPaused || parsedFromText.items.length === 0) {
      setCheckingLiveVerification(false);
      return;
    }

    const mtnPhones = Array.from(
      new Set(
        parsedFromText.items
          .filter((item) => item.network === "MTN")
          .map((item) => item.phoneNumber)
      )
    );
    const unchecked = mtnPhones.filter((p) => !verificationMap[p]);
    if (unchecked.length === 0) {
      setCheckingLiveVerification(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setCheckingLiveVerification(true);
      try {
        const res = await fetch("/api/mtn-verification/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phoneNumbers: unchecked }),
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled) return;
        const enabled = Boolean(data.verificationEnabled);
        setMtnVerifyEnabled(enabled);
        const unverifiedSet = new Set<string>(data.unverifiedNumbers ?? []);
        setVerificationMap((prev) => {
          const next = { ...prev };
          for (const num of unchecked) {
            next[num] = enabled && unverifiedSet.has(num) ? "unverified" : "verified";
          }
          return next;
        });
      } catch {
        // Ignore transient network errors during live preview
      } finally {
        if (!cancelled) setCheckingLiveVerification(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [parsedFromText.items, tab, isCurrentNetworkPaused, verificationMap]);

  const livePreviewStats = React.useMemo(() => {
    let verified = 0;
    let unverified = 0;
    const unverifiedNums: string[] = [];
    const seen = new Set<string>();
    parsedFromText.items.forEach((item, idx) => {
      if (parsedFromText.duplicateFlags[idx]) return;
      if (item.network !== "MTN" || !mtnVerifyEnabled) {
        verified++;
        return;
      }
      const st = verificationMap[item.phoneNumber];
      if (st === "unverified") {
        unverified++;
        if (!seen.has(item.phoneNumber)) {
          seen.add(item.phoneNumber);
          unverifiedNums.push(item.phoneNumber);
        }
      } else if (st === "verified") {
        verified++;
      }
    });
    return {
      verified,
      unverified,
      unverifiedNums,
      duplicates: parsedFromText.duplicateNumbers.length,
    };
  }, [parsedFromText, verificationMap, mtnVerifyEnabled]);

  const removeUnverifiedFromBulkText = () => {
    if (livePreviewStats.unverifiedNums.length === 0) return;
    const unverifiedSet = new Set(livePreviewStats.unverifiedNums);
    const cleaned = removePhoneNumbersFromRawText(bulkText, unverifiedSet);
    setBulkText(cleaned);
    toast(`Removed ${livePreviewStats.unverifiedNums.length} unverified number(s)`, "info");
  };

  const removeSingleFromBulkText = (phone: string) => {
    const cleaned = removePhoneNumbersFromRawText(bulkText, new Set([phone]));
    setBulkText(cleaned);
    toast(`Removed ${phone}`, "info");
  };

  const confirmRemoveDuplicatesAndContinue = async () => {
    if (!pendingDuplicates) return;
    const modal = pendingDuplicates;
    setPendingDuplicates(null);

    if (modal.rawText) {
      // Rebuild deduplicated text cleanly preserving first occurrence of each number
      const dedupedText = modal.uniqueOrders
        .map((o) => `${o.phoneNumber} ${o.gbAmount}GB`)
        .join("\n");
      setBulkText(dedupedText);
    }

    toast(
      `Removed ${modal.totalDuplicateCount} duplicate order(s). Continuing with ${modal.uniqueOrders.length} unique order(s)...`,
      "info"
    );

    if (modal.mode === "submit") {
      setLines(modal.uniqueOrders);
      if (modal.uniqueOrders.length > 0) {
        isSubmittingRef.current = true;
        setSubmitting(true);
        await proceedSubmitFlow(modal.uniqueOrders);
      }
      return;
    }

    const activeCheck = await checkActiveOrders(
      modal.uniqueOrders.map((item) => item.phoneNumber)
    );
    if (activeCheck.hasActiveOrders && activeCheck.activeNumbers.length > 0) {
      const activeSet = new Set(activeCheck.activeNumbers);
      const cleanOrders = modal.uniqueOrders.filter((item) => !activeSet.has(item.phoneNumber));
      setPendingActiveOrders({
        allOrders: modal.uniqueOrders,
        activeOrders: activeCheck.activeOrders,
        activeNumbers: activeCheck.activeNumbers,
        cleanOrders,
        mode: "add",
        rawText: modal.rawText,
        skipped: modal.skipped,
      });
      return;
    }

    await proceedWithMtnVerification(
      modal.uniqueOrders,
      modal.skipped,
      "pasted text",
      modal.rawText ?? undefined
    );
  };

  const sendLivePreviewOrders = async () => {
    if (parsedFromText.items.length === 0) return;

    // 1. If duplicates exist, show duplicate popup first
    const seen = new Set<string>();
    const uniqueOrders: Line[] = [];
    const dupSet = new Set<string>();
    let dupCount = 0;
    for (const item of parsedFromText.items) {
      if (seen.has(item.phoneNumber)) {
        dupCount++;
        dupSet.add(item.phoneNumber);
      } else {
        seen.add(item.phoneNumber);
        uniqueOrders.push(item);
      }
    }

    if (dupCount > 0) {
      setPendingDuplicates({
        duplicateNumbers: Array.from(dupSet),
        totalDuplicateCount: dupCount,
        uniqueOrders,
        skipped: parsedFromText.skipped,
        rawText: bulkText,
        mode: "submit",
      });
      return;
    }

    setLines(uniqueOrders);
    isSubmittingRef.current = true;
    setSubmitting(true);
    await proceedSubmitFlow(uniqueOrders);
  };

  const addParsed = async (parsed: Line[], skipped: number, source: string, rawText?: string) => {
    if (!parsed.length) {
      toast(
        skipped > 0
          ? `${skipped} invalid line(s) skipped`
          : `No valid orders found in ${source}`,
        "error"
      );
      return;
    }

    // 1. Deduplicate within the newly parsed items (keep first occurrence)
    const seenNew = new Set<string>();
    const uniqueFromInput: Line[] = [];
    const duplicateNumbersSet = new Set<string>();
    let duplicatesInInput = 0;
    for (const p of parsed) {
      if (seenNew.has(p.phoneNumber)) {
        duplicatesInInput++;
        duplicateNumbersSet.add(p.phoneNumber);
      } else {
        seenNew.add(p.phoneNumber);
        uniqueFromInput.push(p);
      }
    }

    // 2. Deduplicate against existing queue
    const existingPhones = new Set(lines.map((l) => l.phoneNumber));
    const toAdd: Line[] = [];
    let duplicatesAgainstQueue = 0;
    for (const p of uniqueFromInput) {
      if (existingPhones.has(p.phoneNumber)) {
        duplicatesAgainstQueue++;
        duplicateNumbersSet.add(p.phoneNumber);
      } else {
        toAdd.push(p);
      }
    }

    const totalDuplicates = duplicatesInInput + duplicatesAgainstQueue;
    if (totalDuplicates > 0) {
      setPendingDuplicates({
        duplicateNumbers: Array.from(duplicateNumbersSet),
        totalDuplicateCount: totalDuplicates,
        uniqueOrders: toAdd,
        skipped,
        rawText: source === "pasted text" ? (rawText ?? null) : null,
        mode: "add",
      });
      return;
    }

    if (!toAdd.length) {
      if (totalDuplicates > 0) {
        toast("All entered numbers are already in the queue", "error");
      }
      return;
    }

    // 3. Check for active orders in PENDING or PROCESSING status
    const activeCheck = await checkActiveOrders(toAdd.map((item) => item.phoneNumber));
    if (activeCheck.hasActiveOrders && activeCheck.activeNumbers.length > 0) {
      const activeSet = new Set(activeCheck.activeNumbers);
      const cleanOrders = toAdd.filter((item) => !activeSet.has(item.phoneNumber));
      setPendingActiveOrders({
        allOrders: toAdd,
        activeOrders: activeCheck.activeOrders,
        activeNumbers: activeCheck.activeNumbers,
        cleanOrders,
        mode: "add",
        rawText: source === "pasted text" ? (rawText ?? bulkText ?? null) : null,
        skipped,
      });
      return;
    }

    await proceedWithMtnVerification(toAdd, skipped, source, rawText);
  };

  const confirmUnverifiedAddition = (includeUnverified: boolean) => {
    if (!pendingUnverified) return;
    if (isSubmittingRef.current || submitting) return;
    const mode = pendingUnverified.mode;
    const items = includeUnverified ? pendingUnverified.toAdd : pendingUnverified.verifiedItems;
    const unverifiedCount = pendingUnverified.unverifiedNumbers.length;
    setPendingUnverified(null);

    if (mode === "submit") {
      if (pricingProfileDisabled) {
        toast(pricingProfileDisabledMessage || "Your pricing plan is currently disabled by administrator. You cannot purchase data.", "error");
        return;
      }
      if (items.length > 0) {
        setLines(items);
        isSubmittingRef.current = true;
        setSubmitting(true);
        void executeOrderSubmission(items);
      } else {
        toast("No orders to send — unverified number(s) were removed", "info");
      }
    } else {
      if (items.length > 0) {
        if (!includeUnverified && unverifiedCount > 0) {
          toast(`${unverifiedCount} unverified number(s) removed`, "info");
        }
        checkPortedAndAdd(items, 0);
      } else {
        toast("No orders added — unverified number(s) were excluded", "info");
      }
    }
  };

  const [copiedUnverified, setCopiedUnverified] = React.useState(false);

  const copyUnverifiedNumbers = async () => {
    if (!pendingUnverified) return;

    const unverifiedSet = new Set(pendingUnverified.unverifiedNumbers);
    const unverifiedItems = pendingUnverified.toAdd.filter((item) =>
      unverifiedSet.has(item.phoneNumber)
    );

    const linesToFormat =
      unverifiedItems.length > 0
        ? unverifiedItems
        : pendingUnverified.unverifiedNumbers.map((num) => {
            const l = pendingUnverified.toAdd.find((item) => item.phoneNumber === num);
            return { phoneNumber: num, gbAmount: l?.gbAmount ?? "" };
          });

    const textToCopy = linesToFormat
      .map((item) => `${item.phoneNumber} ${item.gbAmount}`.trim())
      .join("\n");

    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = textToCopy;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      setCopiedUnverified(true);
      toast("Copied unverified numbers to clipboard", "success");
      setTimeout(() => setCopiedUnverified(false), 2000);
    } catch {
      toast("Failed to copy to clipboard", "error");
    }
  };

  const cancelUnverifiedAddition = () => {
    if (pendingUnverified?.rawText) {
      setBulkText(pendingUnverified.rawText);
      toast("Order addition cancelled — input restored for review", "info");
    }
    setPendingUnverified(null);
  };

  const confirmPortedAddition = (includePorted: boolean) => {
    if (!pendingPorted) return;
    const itemsToAdd = includePorted ? pendingPorted.toAdd : pendingPorted.nonPortedItems;
    if (itemsToAdd.length > 0) {
      setLines((l) => [...l, ...itemsToAdd]);
      toast(
        includePorted
          ? `${itemsToAdd.length} order(s) added (including ported numbers)`
          : `${itemsToAdd.length} order(s) added (${pendingPorted.portedItems.length} ported number(s) excluded)`,
        "success"
      );
    } else {
      toast("No orders added — ported number(s) were excluded", "info");
    }
    setPendingPorted(null);
  };

  const cancelPortedAddition = () => {
    if (pendingPorted?.rawText) {
      setBulkText(pendingPorted.rawText);
      toast("Ported order addition cancelled — input restored for review", "info");
    }
    setPendingPorted(null);
  };

  const handleText = (text: string, source: string) => {
    const rawLines = splitOrderLines(text);
    const parsed: Line[] = [];
    let skipped = 0;
    rawLines.forEach((line) => {
      if (isHeaderLine(line)) return;
      const parsedLine = parseOrderLine(line, packages, network);
      if (parsedLine) parsed.push(parsedLine);
      else skipped++;
    });
    addParsed(parsed, skipped, source, text);
  };

  const handleFile = async (file: File) => {
    setFileName(file.name);
    if (!/\.xlsx$/i.test(file.name)) {
      toast("Please upload an Excel (.xlsx) file — one row per order: number, then GB", "error");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast("File is too large — maximum 5MB", "error");
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/orders/parse-excel", { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) {
        toast(json.error ?? "Failed to read the Excel file", "error");
        return;
      }
      const rows: string[][] = json.rows ?? [];
      const parsed: Line[] = [];
      let skipped = 0;
      for (const row of rows) {
        const rawLine = row.join(",").trim();
        if (!rawLine) continue;
        const line = normalizeTextNumbers(rawLine);
        if (isHeaderLine(line)) continue;
        const parsedLine = parseOrderLine(line, packages, network);
        if (parsedLine) parsed.push(parsedLine);
        else skipped++;
      }
      addParsed(parsed, skipped, file.name);
    } catch {
      toast("Failed to read the Excel file", "error");
    } finally {
      setUploading(false);
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  const total = lines.reduce((s, l) => s + (l.price ?? 0), 0);

  const copyBulkText = async () => {
    if (!bulkText.trim()) return;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(bulkText);
      } else {
        const ta = document.createElement("textarea");
        ta.value = bulkText;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopiedBulkText(true);
      toast("Pasted text copied to clipboard", "success");
      setTimeout(() => setCopiedBulkText(false), 2000);
    } catch {
      toast("Failed to copy text", "error");
    }
  };

  const copyInsufficientBalanceOrders = async () => {
    if (!insufficientBalanceModal?.orders.length) return;
    const text = insufficientBalanceModal.orders
      .map((o) => `${o.phoneNumber} ${o.gbAmount}gb`)
      .join("\n");
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopiedFromModal(true);
      toast(`Copied ${insufficientBalanceModal.orders.length} order numbers to clipboard`, "success");
      setTimeout(() => setCopiedFromModal(false), 2000);
    } catch {
      toast("Failed to copy numbers", "error");
    }
  };

  const executeOrderSubmission = async (ordersToSend: Line[]) => {
    if (!ordersToSend.length) {
      isSubmittingRef.current = false;
      setSubmitting(false);
      toast("Add at least one order", "error");
      return;
    }
    if (isHalted) {
      isSubmittingRef.current = false;
      setSubmitting(false);
      toast("Order processing is currently paused for scheduled system maintenance.", "error");
      return;
    }
    const pausedOrder = ordersToSend.find((o) => networkStatus[o.network] === false);
    if (pausedOrder) {
      isSubmittingRef.current = false;
      setSubmitting(false);
      toast(
        `${NETWORK_LABELS[pausedOrder.network] || pausedOrder.network} orders are currently paused for maintenance.`,
        "error"
      );
      return;
    }
    isSubmittingRef.current = true;
    setSubmitting(true);
    setResult(null);

    const orderCost = ordersToSend.reduce((s, l) => s + (l.price ?? 0), 0);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orders: ordersToSend.map(({ phoneNumber, network: n, gbAmount: gb }) => ({
            phoneNumber,
            network: n,
            gbAmount: gb,
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        if (json.code === "ACTIVE_ORDERS_EXIST" || json.activeNumbers?.length) {
          const activeNums: string[] = json.activeNumbers || [];
          const activeSet = new Set(activeNums);
          setPendingActiveOrders({
            allOrders: ordersToSend,
            activeNumbers: activeNums,
            activeOrders:
              json.activeOrders ||
              activeNums.map((num: string) => ({
                phoneNumber: num,
                status: "PROCESSING",
              })),
            cleanOrders: ordersToSend.filter((l) => !activeSet.has(l.phoneNumber)),
            mode: "submit",
            rawText: bulkText || null,
          });
          return;
        }
        if (res.status === 402 || json.error?.toLowerCase().includes("insufficient balance")) {
          const currentBal = userBalance ?? 0;
          const deficit = Math.max(0, orderCost - currentBal);
          setInsufficientBalanceModal({
            needed: orderCost,
            balance: currentBal,
            deficit: deficit > 0 ? deficit : orderCost,
            orders: ordersToSend,
            message: json.error,
          });
        } else {
          toast(json.error ?? "Failed to send orders", "error");
        }
        return;
      }
      setResult(`${json.count} order(s) sent — total ${formatGHS(json.total)}. Now processing.`);
      setLines([]);
      setBulkText("");
      setFileName(null);
      if (typeof window !== "undefined") {
        try {
          localStorage.removeItem(DRAFT_STORAGE_KEY);
        } catch {}
        if (typeof json.newBalance === "number") {
          setUserBalance(json.newBalance);
          window.dispatchEvent(
            new CustomEvent("balance-update", { detail: { balance: json.newBalance } })
          );
        } else {
          window.dispatchEvent(new Event("balance-update"));
        }
      }
      toast("Orders sent!", "success");
    } finally {
      isSubmittingRef.current = false;
      setSubmitting(false);
    }
  };

  const submit = async () => {
    if (pricingProfileDisabled) {
      toast(pricingProfileDisabledMessage || "Your pricing plan is currently disabled by administrator. You cannot purchase data.", "error");
      return;
    }
    if (isSubmittingRef.current || submitting) return;
    isSubmittingRef.current = true;
    setSubmitting(true);

    try {
      let ordersToSubmit = lines;
      if (!ordersToSubmit.length && tab === "paste" && bulkText.trim()) {
        const rawLines = splitOrderLines(bulkText);
        const parsed: Line[] = [];
        let skipped = 0;
        rawLines.forEach((line) => {
          if (isHeaderLine(line)) return;
          const parsedLine = parseOrderLine(line, packages, network);
          if (parsedLine) parsed.push(parsedLine);
          else skipped++;
        });
        if (parsed.length > 0) {
          const seen = new Set<string>();
          const uniqueOrders: Line[] = [];
          const dupSet = new Set<string>();
          let dupCount = 0;
          for (const p of parsed) {
            if (seen.has(p.phoneNumber)) {
              dupCount++;
              dupSet.add(p.phoneNumber);
            } else {
              seen.add(p.phoneNumber);
              uniqueOrders.push(p);
            }
          }
          isSubmittingRef.current = false;
          setSubmitting(false);
          if (dupCount > 0) {
            setPendingDuplicates({
              duplicateNumbers: Array.from(dupSet),
              totalDuplicateCount: dupCount,
              uniqueOrders,
              skipped,
              rawText: bulkText,
              mode: "submit",
            });
            return;
          }
          addParsed(parsed, skipped, "pasted text", bulkText);
          return;
        }
      }

      if (!ordersToSubmit.length) {
        isSubmittingRef.current = false;
        setSubmitting(false);
        toast("Add at least one order", "error");
        return;
      }

      const currentTotal = ordersToSubmit.reduce((s, l) => s + (l.price ?? 0), 0);

      // Pre-check balance if known (accounting for user's overdraft setting and limit)
      const effectiveMaxSpend = overdraftEnabled
        ? overdraftLimit > 0
          ? (userBalance ?? 0) + overdraftLimit
          : Infinity
        : (userBalance ?? 0);
      if (userBalance !== null && currentTotal > effectiveMaxSpend + 0.0001) {
        isSubmittingRef.current = false;
        setSubmitting(false);
        const deficit = Math.max(0, currentTotal - effectiveMaxSpend);
        setInsufficientBalanceModal({
          needed: currentTotal,
          balance: userBalance,
          deficit,
          orders: ordersToSubmit,
          message:
            overdraftEnabled && overdraftLimit > 0
              ? `Insufficient balance. Order requires GHS ${currentTotal.toFixed(2)}, which exceeds your overdraft limit of GHS ${overdraftLimit.toFixed(2)} (available with overdraft: GHS ${Math.max(0, effectiveMaxSpend).toFixed(2)}).`
              : `Insufficient balance. You need GHS ${currentTotal.toFixed(2)} but have GHS ${userBalance.toFixed(2)}.`,
        });
        return;
      }

      // Pre-submission check for numbers with active orders (pending or processing)
      const activeCheck = await checkActiveOrders(ordersToSubmit.map((l) => l.phoneNumber));
      if (activeCheck.hasActiveOrders && activeCheck.activeNumbers.length > 0) {
        isSubmittingRef.current = false;
        setSubmitting(false);
        const activeSet = new Set(activeCheck.activeNumbers);
        setPendingActiveOrders({
          allOrders: ordersToSubmit,
          activeOrders: activeCheck.activeOrders,
          activeNumbers: activeCheck.activeNumbers,
          cleanOrders: ordersToSubmit.filter((l) => !activeSet.has(l.phoneNumber)),
          mode: "submit",
          rawText: bulkText || null,
        });
        return;
      }

      await proceedSubmitFlow(ordersToSubmit);
    } catch (err) {
      isSubmittingRef.current = false;
      setSubmitting(false);
      toast("An unexpected error occurred while submitting orders", "error");
    }
  };

  const proceedSubmitFlow = async (ordersToSubmit: Line[]) => {
    // Pre-submission check for any unverified MTN numbers
    const mtnLines = ordersToSubmit.filter((l) => l.network === "MTN");
    if (mtnLines.length > 0) {
      try {
        const checkRes = await fetch("/api/mtn-verification/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phoneNumbers: mtnLines.map((l) => l.phoneNumber) }),
        });
        if (checkRes.ok) {
          const checkData = await checkRes.json();
          const unverifiedList: string[] = checkData.unverifiedNumbers ?? [];
          if (Boolean(checkData.verificationEnabled) && unverifiedList.length > 0) {
            isSubmittingRef.current = false;
            setSubmitting(false);
            const unverifiedSet = new Set(unverifiedList);
            setPendingUnverified({
              toAdd: ordersToSubmit,
              unverifiedNumbers: unverifiedList,
              verifiedItems: ordersToSubmit.filter((l) => !unverifiedSet.has(l.phoneNumber)),
              verificationEnabled: true,
              rawText: null,
              mode: "submit",
            });
            return;
          }
        } else {
          isSubmittingRef.current = false;
          setSubmitting(false);
          const errorData = await checkRes.json().catch(() => null);
          toast(errorData?.message || "Failed to verify MTN numbers. Please try again.", "error");
          return;
        }
      } catch {
        isSubmittingRef.current = false;
        setSubmitting(false);
        toast("Network error verifying MTN numbers. Please try again.", "error");
        return;
      }
    }

    await executeOrderSubmission(ordersToSubmit);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      {!submissionEnabled && (
        <div className="flex items-center gap-3 rounded-2xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300">
          <ShieldAlert className="h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
          <p>
            <strong>Number Submission Paused:</strong> Order submission has been temporarily turned
            off by the administrator. Please try again later.
          </p>
        </div>
      )}

      {pricingProfileDisabled && (
        <div className="flex items-center gap-3 rounded-2xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-300 shadow-sm">
          <ShieldAlert className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
          <div>
            <p className="font-bold">Pricing Plan Disabled</p>
            <p className="mt-0.5 text-xs text-rose-700 dark:text-rose-300">
              {pricingProfileDisabledMessage || "Your pricing profile has been disabled by the administrator. Purchasing data is currently blocked for your account. Please contact support."}
            </p>
          </div>
        </div>
      )}

      {result && (
        <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-400">
          <Send className="h-4 w-4 shrink-0" /> {result}
        </div>
      )}

      {/* WhatsApp Channel Widget */}
      {whatsappChannel && whatsappChannel.enabled && Boolean(whatsappChannel.url) && (
        <WhatsAppChannelWidget {...whatsappChannel} />
      )}

      {/* Upload card */}
      <div className="rounded-2xl border border-slate-200/70 bg-white shadow-sm dark:border-white/5 dark:bg-[#0d1526]">
        <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 dark:border-white/5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-violet-600 text-white shadow-md shadow-blue-600/25">
            <FileUp className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-sm font-bold">Send Orders</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Upload and process order files for sending
            </p>
          </div>
        </div>
        {/* Network + method */}
        <div className="space-y-4 px-5 pt-4">
          <div>
            <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Network
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-xl bg-slate-100 p-1.5 dark:bg-white/5">
              {NETWORKS.map((n) => {
                const isPaused = networkStatus[n] === false || isHalted;
                const unavailable =
                  !loading && packages.length > 0 && !packages.some((p) => p.network === n);
                const isSelected = network === n;
                let activeStyle = "";
                let inactiveStyle = "";
                if (n === "MTN") {
                  activeStyle = "bg-amber-400 text-slate-950 font-bold shadow-md shadow-amber-400/30 ring-2 ring-amber-400 border border-amber-500";
                  inactiveStyle = "text-amber-800 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-amber-500/10";
                } else if (n === "TELECEL") {
                  activeStyle = "bg-red-600 text-white font-bold shadow-md shadow-red-600/30 ring-2 ring-red-500 border border-red-700";
                  inactiveStyle = "text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10";
                } else if (n === "AIRTELTIGO_BIGTIME") {
                  activeStyle = "bg-cyan-600 text-white font-bold shadow-md shadow-cyan-600/30 ring-2 ring-cyan-500 border border-cyan-700";
                  inactiveStyle = "text-cyan-700 hover:bg-cyan-50 dark:text-cyan-400 dark:hover:bg-cyan-500/10";
                } else {
                  activeStyle = "bg-blue-600 text-white font-bold shadow-md shadow-blue-600/30 ring-2 ring-blue-500 border border-blue-700";
                  inactiveStyle = "text-blue-700 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/10";
                }

                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      if (!isPaused && !unavailable && submissionEnabled) {
                        setNetwork(n);
                      }
                    }}
                    disabled={unavailable || !submissionEnabled || isPaused}
                    title={
                      isPaused
                        ? `${NETWORK_LABELS[n]} is deactivated`
                        : unavailable
                        ? "No packages available for this network"
                        : undefined
                    }
                    className={cn(
                      "flex h-10 items-center justify-center gap-1.5 rounded-lg text-xs sm:text-sm font-bold transition-all duration-150 relative",
                      isPaused
                        ? "cursor-not-allowed opacity-40 bg-slate-200/60 text-slate-400 dark:bg-white/5 dark:text-slate-500 border border-dashed border-slate-300 dark:border-white/10 pointer-events-none select-none shadow-none"
                        : isSelected
                        ? activeStyle
                        : inactiveStyle,
                      unavailable && !isPaused &&
                        "cursor-not-allowed opacity-40 hover:text-slate-500 dark:hover:text-slate-400"
                    )}
                  >
                    <span>{NETWORK_LABELS[n]}</span>
                    {isPaused && (
                      <span className="text-[9px] uppercase font-bold tracking-wider rounded px-1.5 py-0.5 bg-slate-900/10 dark:bg-white/10 text-slate-600 dark:text-slate-400">
                        Deactivated
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {networkStatus[network] === false && (
              <div className="mt-3 flex items-center gap-2.5 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-900 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                <span>
                  <strong>{NETWORK_LABELS[network]} is currently deactivated.</strong> Ordering for this network is disabled. Please select an active network above.
                </span>
              </div>
            )}
          </div>



          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-white/5">
            {(
              [
                { key: "paste", label: "Paste Text", icon: ClipboardPaste },
                { key: "upload", label: "Upload File", icon: UploadCloud },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                disabled={!submissionEnabled}
                className={cn(
                  "flex h-9 items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-all",
                  tab === t.key
                    ? "bg-white text-brand-600 shadow-sm dark:bg-[#1a2438] dark:text-brand-400"
                    : "text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                )}
              >
                <t.icon className="h-4 w-4" /> {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-5">
          {loading ? (
            <p className="py-8 text-center text-sm text-slate-500">Loading packages…</p>
          ) : !submissionEnabled ? (
            <div className="py-8 text-center text-sm text-slate-500">
              Order submission is disabled.
            </div>
          ) : tab === "upload" ? (
            <div className="space-y-3">
              <div
                onClick={() => !isCurrentNetworkPaused && !uploading && fileRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!isCurrentNetworkPaused) setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={isCurrentNetworkPaused ? undefined : onDrop}
                className={cn(
                  "flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors",
                  isCurrentNetworkPaused
                    ? "cursor-not-allowed opacity-50 border-slate-200 bg-slate-100/60 dark:border-white/5 dark:bg-white/[0.02] pointer-events-none"
                    : dragging
                    ? "border-brand-500 bg-brand-50/60 dark:bg-brand-500/10"
                    : "border-brand-400/50 hover:border-brand-500 hover:bg-brand-50/40 dark:hover:bg-brand-500/5",
                  uploading && "pointer-events-none opacity-60"
                )}
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-violet-600 text-white shadow-lg shadow-blue-600/25">
                  {uploading ? (
                    <Loader2 className="h-6 w-6 animate-spin" />
                  ) : (
                    <UploadCloud className="h-6 w-6" />
                  )}
                </span>
                <p className="text-sm font-semibold">
                  {uploading ? (
                    "Reading your file…"
                  ) : isCurrentNetworkPaused ? (
                    `${NETWORK_LABELS[network]} is Deactivated`
                  ) : (
                    <>
                      Drag &amp; drop your Excel file or{" "}
                      <span className="text-brand-600 dark:text-brand-400">click to browse</span>
                    </>
                  )}
                </p>
                <p className="max-w-sm text-xs text-slate-500 dark:text-slate-400">
                  {isCurrentNetworkPaused ? (
                    <span className="font-semibold text-red-500 dark:text-red-400">
                      Orders for {NETWORK_LABELS[network]} are currently deactivated. Please select an active network above.
                    </span>
                  ) : (
                    <>
                      Upload an Excel (.xlsx) file with one order per row — phone number first, then
                      GB. Every row is sent to{" "}
                      <span className="font-semibold">{NETWORK_LABELS[network]}</span>.
                    </>
                  )}
                </p>
                {fileName && !isCurrentNetworkPaused && (
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    Selected: {fileName}
                  </p>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFile(f);
                    e.target.value = "";
                  }}
                />
              </div>
              <a
                href="/api/orders/template"
                download="tskconnect-order-template.xlsx"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400"
              >
                <Download className="h-3.5 w-3.5" /> Download Excel template
              </a>
            </div>
          ) : (
            <div className="space-y-3">
              <textarea
                rows={6}
                placeholder={
                  isCurrentNetworkPaused
                    ? `${NETWORK_LABELS[network]} is currently deactivated. You cannot paste numbers here. Please select an active network above.`
                    : "0535308873 1gb\n0241234567,2\n0270890079\n15gb"
                }
                value={isCurrentNetworkPaused ? "" : bulkText}
                disabled={!submissionEnabled || isCurrentNetworkPaused}
                onChange={(e) => !isCurrentNetworkPaused && setBulkText(e.target.value)}
                onPaste={(e) => {
                  if (isCurrentNetworkPaused) {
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
                    const next = val.slice(0, start) + converted + val.slice(end);
                    setBulkText(next);
                  }
                }}
                onBlur={() => {
                  if (bulkText && !isCurrentNetworkPaused) setBulkText(normalizeTextNumbers(bulkText));
                }}
                className={cn(
                  "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 caret-brand-600 focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100 dark:placeholder:text-slate-500 dark:caret-brand-400",
                  isCurrentNetworkPaused &&
                    "cursor-not-allowed opacity-50 bg-slate-100/80 dark:bg-white/[0.02] text-slate-400 pointer-events-none select-none"
                )}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    One order per line or multi-line:{" "}
                    <span className="font-mono font-semibold">number, gb</span> (e.g.{" "}
                    <span className="font-mono font-semibold">0535308873 1gb</span>,{" "}
                    <span className="font-mono font-semibold">0241234567, 2</span>, or number on one line and gb on the next). All orders go
                    to <span className="font-semibold">{NETWORK_LABELS[network]}</span>
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      ✓ Duplicate numbers are automatically filtered so only one order per number is sent.
                    </p>
                    {bulkText.trim() && !isCurrentNetworkPaused && (
                      <span className="rounded-full bg-brand-500/10 px-2 py-0.5 text-[11px] font-bold text-brand-600 dark:text-brand-400">
                        {splitOrderLines(bulkText).filter((l) => !isHeaderLine(l)).length} order(s) entered
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {bulkText.trim() && !isCurrentNetworkPaused && (
                    <>
                      <button
                        type="button"
                        onClick={copyBulkText}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10"
                        title="Copy text to clipboard"
                      >
                        {copiedBulkText ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-500" />
                            <span className="text-emerald-600 dark:text-emerald-400">Copied!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5 text-slate-400" />
                            <span>Copy Text</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const formatted = splitOrderLines(bulkText).join("\n");
                          setBulkText(formatted);
                        }}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10"
                      >
                        Format Numbers
                      </button>
                      <button
                        type="button"
                        onClick={() => setBulkText("")}
                        className="inline-flex h-9 items-center gap-1 rounded-lg border border-transparent px-2.5 text-xs font-semibold text-red-500 transition hover:bg-red-50 dark:hover:bg-red-500/10"
                        title="Clear textarea"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Clear</span>
                      </button>
                    </>
                  )}
                  <button
                    onClick={() => {
                      if (!isCurrentNetworkPaused) {
                        handleText(bulkText, "pasted text");
                      }
                    }}
                    disabled={!bulkText.trim() || !submissionEnabled || isCurrentNetworkPaused}
                    className={cn(
                      "inline-flex h-9 items-center gap-2 rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-700 disabled:opacity-50",
                      isCurrentNetworkPaused && "cursor-not-allowed opacity-50 pointer-events-none"
                    )}
                  >
                    <ClipboardPaste className="h-4 w-4" /> Parse &amp; add
                  </button>
                </div>
              </div>

              {/* Live Auto-Parsed Verification Preview */}
              {parsedFromText.items.length > 0 && !isCurrentNetworkPaused && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5 dark:border-white/10 dark:bg-white/[0.03]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold text-slate-700 dark:text-slate-200">
                        Auto-parsed ({parsedFromText.items.length})
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" /> {livePreviewStats.verified} Verified
                      </span>
                      {livePreviewStats.unverified > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 font-semibold text-amber-800 dark:text-amber-300">
                          <AlertTriangle className="h-3 w-3" /> {livePreviewStats.unverified} Unverified
                        </span>
                      )}
                      {livePreviewStats.duplicates > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-orange-500/20 px-2.5 py-0.5 font-semibold text-orange-800 dark:text-orange-300">
                          {livePreviewStats.duplicates} Duplicate(s)
                        </span>
                      )}
                      {checkingLiveVerification && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                          <Loader2 className="h-3 w-3 animate-spin" /> Checking...
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {livePreviewStats.unverified > 0 && (
                        <button
                          type="button"
                          onClick={removeUnverifiedFromBulkText}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-bold text-amber-900 transition hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200 dark:hover:bg-amber-500/25"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Remove Unverified ({livePreviewStats.unverified})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={sendLivePreviewOrders}
                        disabled={submitting}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {submitting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        Send Order
                      </button>
                    </div>
                  </div>

                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-200/70 rounded-lg border border-slate-200/70 bg-white dark:divide-white/5 dark:border-white/10 dark:bg-slate-950/40">
                    {parsedFromText.items.map((item, idx) => {
                      const isDup = parsedFromText.duplicateFlags[idx];
                      const verifyStatus =
                        item.network !== "MTN" || !mtnVerifyEnabled
                          ? "verified"
                          : verificationMap[item.phoneNumber];
                      const isUnverified = !isDup && verifyStatus === "unverified";
                      const isVerified = !isDup && verifyStatus === "verified";

                      return (
                        <div
                          key={`${item.phoneNumber}-${idx}`}
                          className={cn(
                            "flex items-center justify-between gap-2 px-3 py-2 text-xs",
                            isUnverified && "bg-amber-50/70 dark:bg-amber-500/10",
                            isVerified && "bg-emerald-50/40 dark:bg-emerald-500/5",
                            isDup && "bg-orange-50/70 dark:bg-orange-500/10"
                          )}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={cn(
                                "font-mono font-bold",
                                isUnverified
                                  ? "text-amber-800 dark:text-amber-300"
                                  : isVerified
                                  ? "text-emerald-800 dark:text-emerald-300"
                                  : isDup
                                  ? "text-orange-800 dark:text-orange-300"
                                  : "text-slate-800 dark:text-slate-200"
                              )}
                            >
                              {item.phoneNumber}
                            </span>
                            <span className="font-semibold text-slate-600 dark:text-slate-400">
                              {item.gbAmount} GB
                            </span>
                            {item.price != null && (
                              <span className="text-slate-400 hidden sm:inline">
                                {formatGHS(item.price)}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {isDup ? (
                              <span className="rounded-full bg-orange-500/20 px-2 py-0.5 text-[10px] font-bold text-orange-800 dark:text-orange-300">
                                Duplicate
                              </span>
                            ) : isUnverified ? (
                              <span className="rounded-full bg-amber-400/30 px-2 py-0.5 text-[10px] font-bold text-amber-900 dark:text-amber-200">
                                Unverified
                              </span>
                            ) : isVerified ? (
                              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                                Verified
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-400">Checking...</span>
                            )}
                            {isUnverified && (
                              <button
                                type="button"
                                onClick={() => removeSingleFromBulkText(item.phoneNumber)}
                                className="rounded p-0.5 text-amber-700 hover:bg-amber-200/60 dark:text-amber-300 dark:hover:bg-amber-500/20"
                                title="Remove unverified number"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

        </div>
      </div>

      {lines.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-blue-600 via-blue-600 to-violet-600 p-3.5 sm:p-4 text-white shadow-md shadow-blue-600/20">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15 backdrop-blur">
              <Send className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-bold">
                Ready to Send ({lines.length} order{lines.length === 1 ? "" : "s"})
              </p>
              <p className="text-xs text-blue-100">
                Total: <span className="font-semibold">{Math.round(lines.reduce((s, l) => s + (Number(l.gbAmount) || 0), 0) * 100) / 100} GB</span> · Total cost: <span className="font-semibold">{formatGHS(total)}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={submit}
            disabled={
              submitting ||
              !submissionEnabled ||
              isHalted ||
              pricingProfileDisabled ||
              lines.some((l) => networkStatus[l.network] === false)
            }
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-white px-6 text-sm font-bold text-blue-700 shadow-md transition hover:bg-blue-50 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
                <span>Sending orders…</span>
              </>
            ) : pricingProfileDisabled ? (
              <>
                <ShieldAlert className="h-4 w-4 text-rose-600" />
                <span>Pricing Plan Disabled</span>
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                <span>Send {lines.length} order{lines.length === 1 ? "" : "s"}</span>
              </>
            )}
          </button>
        </div>
      )}

      {lines.length > 0 && (
        <QueueList
          lines={lines}
          onRemove={(i) => setLines((ls) => ls.filter((_, j) => j !== i))}
          onClear={() => setLines([])}
          onSubmit={submit}
          submitting={submitting}
          isSubmitDisabled={
            submitting ||
            !submissionEnabled ||
            isHalted ||
            pricingProfileDisabled ||
            lines.some((l) => networkStatus[l.network] === false)
          }
        />
      )}

      <SendSummary
        count={lines.length}
        total={total}
        submitting={
          submitting ||
          !submissionEnabled ||
          isHalted ||
          pricingProfileDisabled ||
          lines.some((l) => networkStatus[l.network] === false)
        }
        onSubmit={submit}
      />


      {/* Live Delivery Turnaround & Network Speed (Bottom) */}
      <LiveDeliverySpeedCard network={network} />

      {/* Confirmation modal for Ported numbers */}
      <Dialog
        open={!!pendingPorted}
        onClose={() => setPendingPorted(null)}
        title="Ported MTN Number Detected"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <div className="text-xs space-y-1">
              <p className="font-semibold">
                Your MTN order list contains number(s) with non-MTN prefixes:
              </p>
              <p>
                Normal MTN Ghana prefixes are:{" "}
                <span className="font-mono font-bold">024, 025, 053, 054, 055, 059</span>.
              </p>
            </div>
          </div>

          <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/50">
            <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
              Detected Ported Number(s):
            </p>
            <ul className="space-y-1.5 text-xs font-mono">
              {pendingPorted?.portedItems.map((item) => (
                <li
                  key={item.phoneNumber}
                  className="flex items-center justify-between rounded-lg bg-white px-3 py-1.5 shadow-sm dark:bg-[#111c30]"
                >
                  <span className="font-bold text-slate-800 dark:text-slate-100">
                    {item.phoneNumber}
                  </span>
                  <span className="rounded-md bg-amber-100 px-2 py-0.5 font-sans text-[11px] font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                    {item.detectedNetwork} prefix ({item.gbAmount} GB)
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300">
            If this recipient ported their number to <strong>MTN</strong>, they will receive the bundle
            normally. If the number has NOT been ported to MTN, the order may fail.
          </p>
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            Do you want to proceed and add these orders to the queue?
          </p>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={cancelPortedAddition}
            >
              Cancel / Edit
            </Button>
            {pendingPorted && pendingPorted.nonPortedItems.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => confirmPortedAddition(false)}
                className="border-amber-300 text-amber-800 hover:bg-amber-50 dark:border-amber-600/40 dark:text-amber-300 dark:hover:bg-amber-500/10"
              >
                Skip Ported &amp; Add Remaining ({pendingPorted.nonPortedItems.length})
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              onClick={() => confirmPortedAddition(true)}
              className="bg-brand-600 hover:bg-brand-700 text-white"
            >
              Proceed with All ({pendingPorted?.toAdd.length ?? 0})
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Confirmation modal for numbers with Pending/Processing orders */}
      <Dialog
        open={!!pendingActiveOrders}
        onClose={cancelActiveOrdersModal}
        title="Active Order(s) Detected"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            <Clock className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <div className="text-xs space-y-1">
              <p className="font-semibold text-sm">
                {pendingActiveOrders?.activeNumbers.length} number(s) have orders currently pending or processing.
              </p>
              <p className="text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
                Our system does not permit new orders for numbers with active orders in progress.
                Click <strong>&quot;Remove and continue&quot;</strong> to exclude these numbers and proceed with the remaining orders.
              </p>
            </div>
          </div>

          <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/50">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Active Order(s) ({pendingActiveOrders?.activeNumbers.length ?? 0}):
              </p>
              <span className="text-[11px] text-slate-400">
                {pendingActiveOrders?.cleanOrders.length ?? 0} order(s) will continue
              </span>
            </div>
            <ul className="space-y-1.5 text-xs font-mono">
              {pendingActiveOrders?.activeOrders.map((item) => {
                const line = pendingActiveOrders.allOrders.find((l) => l.phoneNumber === item.phoneNumber);
                const isProcessing = item.status?.toUpperCase() === "PROCESSING";
                return (
                  <li
                    key={item.phoneNumber}
                    className="flex items-center justify-between rounded-lg bg-white px-3 py-1.5 shadow-sm border border-slate-100 dark:border-slate-800 dark:bg-[#111c30]"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900 dark:text-slate-100">
                        {item.phoneNumber}
                      </span>
                      {(line?.gbAmount || item.gbAmount) && (
                        <span className="text-[11px] font-sans text-slate-500 dark:text-slate-400">
                          ({line?.gbAmount || item.gbAmount} GB)
                        </span>
                      )}
                    </div>
                    <span
                      className={cn(
                        "rounded-md px-2 py-0.5 font-sans text-[11px] font-bold tracking-wide uppercase",
                        isProcessing
                          ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                          : "bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300"
                      )}
                    >
                      {item.status || "PROCESSING"}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="text-xs text-slate-600 dark:text-slate-300">
            {pendingActiveOrders && pendingActiveOrders.cleanOrders.length > 0 ? (
              <p>
                You can remove these active numbers and proceed with the remaining <strong>{pendingActiveOrders.cleanOrders.length}</strong> order(s).
              </p>
            ) : (
              <p className="text-amber-600 dark:text-amber-400 font-medium">
                All numbers entered currently have active orders in progress.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={copyActiveNumbers}
              className="gap-1.5"
            >
              {copiedActiveNumbers ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-slate-500" />
                  <span>Copy list</span>
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={cancelActiveOrdersModal}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={confirmActiveOrdersRemoval}
              className="bg-brand-600 hover:bg-brand-700 text-white font-semibold"
            >
              {pendingActiveOrders && pendingActiveOrders.cleanOrders.length > 0
                ? `Remove and continue (${pendingActiveOrders.cleanOrders.length})`
                : "Remove and continue"}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Confirmation modal for Unverified numbers */}
      <Dialog
        open={!!pendingUnverified}
        onClose={() => setPendingUnverified(null)}
        title="Unverified MTN Number(s) Detected"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <div className="text-xs space-y-1">
              <p className="font-semibold">
                {pendingUnverified?.unverifiedNumbers.length} MTN number(s) have not been verified yet.
              </p>
              <p>
                MTN Number Verification is currently enforced on the platform. Orders for unverified numbers cannot be placed.
              </p>
            </div>
          </div>

          <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/50">
            <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Unverified Number(s) ({pendingUnverified?.unverifiedNumbers.length}):
            </p>
            <ul className="space-y-1.5 text-xs font-mono">
              {pendingUnverified?.unverifiedNumbers.map((num) => {
                const line = pendingUnverified.toAdd.find((l) => l.phoneNumber === num);
                return (
                  <li
                    key={num}
                    className="flex items-center justify-between rounded-lg bg-white px-3 py-1.5 shadow-sm dark:bg-[#111c30]"
                  >
                    <span className="font-bold text-slate-800 dark:text-slate-100">{num}</span>
                    <span className="rounded-md bg-amber-100 px-2 py-0.5 font-sans text-[11px] font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                      Unverified {line ? `(${line.gbAmount} GB)` : ""}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300">
            You can remove these unverified numbers and proceed with the remaining verified orders.
          </p>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={copyUnverifiedNumbers}
              className="gap-1.5"
            >
              {copiedUnverified ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-slate-500" />
                  <span>Copy</span>
                </>
              )}
            </Button>
            {pendingUnverified && pendingUnverified.verifiedItems.length > 0 && (
              <Button
                type="button"
                size="sm"
                onClick={() => confirmUnverifiedAddition(false)}
                className="bg-brand-600 hover:bg-brand-700 text-white"
              >
                Remove Unverified &amp; Proceed ({pendingUnverified.verifiedItems.length})
              </Button>
            )}
          </div>
        </div>
      </Dialog>

      {/* Insufficient Balance Prompt Dialog */}
      <Dialog
        open={!!pendingDuplicates}
        onClose={() => setPendingDuplicates(null)}
        title="Duplicate Numbers Detected"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <div className="text-xs space-y-1">
              <p className="font-semibold text-sm">
                There are {pendingDuplicates?.totalDuplicateCount ?? 0} duplicate order(s) in your list.
              </p>
              <p>
                Only one order per number is allowed. Review the duplicate number(s) below and click{" "}
                <strong>Remove Duplicates &amp; Continue</strong> to proceed.
              </p>
            </div>
          </div>

          <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/50">
            <div className="flex flex-wrap gap-2">
              {pendingDuplicates?.duplicateNumbers.map((num) => (
                <span
                  key={num}
                  className="inline-flex items-center rounded-lg border border-orange-300 bg-orange-100 px-2.5 py-1 font-mono text-xs font-bold text-orange-900 dark:border-orange-500/40 dark:bg-orange-500/20 dark:text-orange-200"
                >
                  {num}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPendingDuplicates(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={confirmRemoveDuplicatesAndContinue}
              className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove Duplicates &amp; Continue ({pendingDuplicates?.uniqueOrders.length ?? 0})
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={!!insufficientBalanceModal}
        onClose={() => setInsufficientBalanceModal(null)}
        title="Insufficient Wallet Balance"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-3.5 text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
            <AlertTriangle className="h-5 w-5 shrink-0 text-red-600 dark:text-red-400 mt-0.5" />
            <div className="text-xs space-y-1">
              <p className="font-semibold text-sm">
                You do not have enough wallet balance to send these orders.
              </p>
              <p className="text-red-700 dark:text-red-300">
                {insufficientBalanceModal?.message || "Please top up your wallet to proceed."}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-center dark:border-slate-800 dark:bg-slate-900/50">
            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total Required</p>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {formatGHS(insufficientBalanceModal?.needed ?? 0)}
              </p>
            </div>
            <div className="border-x border-slate-200 dark:border-slate-800">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Current Balance</p>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {formatGHS(insufficientBalanceModal?.balance ?? 0)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-red-500 dark:text-red-400">Top-Up Needed</p>
              <p className="text-sm font-bold text-red-600 dark:text-red-400">
                {formatGHS(insufficientBalanceModal?.deficit ?? 0)}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300">
            <p className="font-semibold">✓ Your numbers have NOT been cleared</p>
            <p className="mt-0.5 text-emerald-700 dark:text-emerald-400">
              All {insufficientBalanceModal?.orders.length ?? 0} order(s) remain safely preserved in your queue and paste box. You can copy them below, or top up your wallet and return anytime — your orders will still be here.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={copyInsufficientBalanceOrders}
              className="gap-1.5"
            >
              {copiedFromModal ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Copied {insufficientBalanceModal?.orders.length} orders!</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-slate-500" />
                  <span>Copy Numbers ({insufficientBalanceModal?.orders.length})</span>
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setInsufficientBalanceModal(null)}
            >
              Keep &amp; Close
            </Button>
            <Link href="/dashboard/billing">
              <Button
                type="button"
                size="sm"
                className="bg-brand-600 hover:bg-brand-700 text-white gap-1.5"
              >
                <Wallet className="h-3.5 w-3.5" />
                <span>Top Up Wallet</span>
              </Button>
            </Link>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

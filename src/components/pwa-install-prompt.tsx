"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { Download, Share, X, PlusSquare } from "lucide-react";
import { useBrand } from "@/components/brand-context";

const DISMISS_KEY = "tsk_pwa_install_dismissed_at";
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

// Module-level store so both the floating banner and persistent dashboard button share state
let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

export function isAppStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function isIosDevice(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  return /iphone|ipad|ipod/i.test(ua);
}

export function isIosSafari(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const isIos = /iphone|ipad|ipod/i.test(ua);
  const isWebkit = /webkit/i.test(ua);
  const isOtherBrowser = /crios|fxios|edgios|opios/i.test(ua);
  return isIos && isWebkit && !isOtherBrowser;
}

/**
 * Shared hook used by the floating banner AND the persistent "Install App" button.
 */
export function usePwaInstall() {
  const [standalone, setStandalone] = React.useState(false);
  const [canPrompt, setCanPrompt] = React.useState(false);
  const [ios, setIos] = React.useState(false);
  const [showIosGuide, setShowIosGuide] = React.useState(false);

  React.useEffect(() => {
    const update = () => {
      setStandalone(isAppStandalone());
      setCanPrompt(Boolean(deferredInstallPrompt));
      setIos(isIosSafari());
    };
    update();
    listeners.add(update);
    return () => {
      listeners.delete(update);
    };
  }, []);

  const triggerInstall = async (): Promise<"accepted" | "dismissed" | "ios" | "unavailable"> => {
    if (deferredInstallPrompt) {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === "accepted") {
        deferredInstallPrompt = null;
        notifyListeners();
      }
      return choice.outcome;
    }
    if (isIosDevice()) {
      setShowIosGuide(true);
      return "ios";
    }
    return "unavailable";
  };

  return {
    standalone,
    canPrompt,
    ios,
    showIosGuide,
    setShowIosGuide,
    triggerInstall,
    canInstall: !standalone && (canPrompt || ios),
  };
}

export function PwaInstallPrompt() {
  const pathname = usePathname();
  const brand = useBrand();
  const { standalone, canPrompt, ios, showIosGuide, setShowIosGuide, triggerInstall } =
    usePwaInstall();
  const [dismissed, setDismissed] = React.useState(true);

  React.useEffect(() => {
    if (typeof window === "undefined") return;

    // Register lightweight service worker (required for installability)
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Ignore registration errors in unsupported environments
      });
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      deferredInstallPrompt = e as BeforeInstallPromptEvent;
      notifyListeners();
    };

    const onAppInstalled = () => {
      deferredInstallPrompt = null;
      setDismissed(true);
      notifyListeners();
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);

    try {
      const saved = Number(localStorage.getItem(DISMISS_KEY) || 0);
      setDismissed(saved > 0 && Date.now() - saved < DISMISS_TTL_MS);
    } catch {
      setDismissed(false);
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const handleDismiss = () => {
    setDismissed(true);
    setShowIosGuide(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore
    }
  };

  // Never show on customer storefronts, results checker, or if already installed
  if (
    pathname?.startsWith("/store") ||
    pathname?.startsWith("/results") ||
    standalone
  ) {
    return null;
  }

  const isAffiliate = brand.isAffiliatePortal;
  const appName = brand.brandName || (isAffiliate ? "PartnerConnect" : "Tskconnect");
  const accentBg = isAffiliate
    ? "bg-emerald-600 hover:bg-emerald-700 text-white"
    : "bg-blue-600 hover:bg-blue-700 text-white";
  const accentIconBg = isAffiliate
    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
    : "bg-blue-500/15 text-blue-600 dark:text-blue-400";

  // Dedicated iOS modal when triggered from the persistent menu button
  if (showIosGuide && dismissed) {
    return (
      <div className="fixed inset-x-0 bottom-4 z-50 mx-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-white/10 dark:bg-slate-900">
        <div className="flex items-start gap-3">
          <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${accentIconBg}`}>
            <Share className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              Install {appName}
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Tap the <strong>Share</strong> button in Safari, then choose{" "}
              <strong className="inline-flex items-center gap-0.5">
                <PlusSquare className="inline h-3.5 w-3.5" /> Add to Home Screen
              </strong>
              .
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowIosGuide(false)}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    );
  }

  if (dismissed || (!canPrompt && !ios)) return null;

  return (
    <div className="fixed inset-x-0 bottom-4 z-50 mx-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-slate-200 bg-white/95 p-3.5 shadow-2xl backdrop-blur-md dark:border-white/10 dark:bg-slate-900/95">
      <div className="flex items-center gap-3">
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${accentIconBg}`}>
          {ios && !canPrompt ? (
            <Share className="h-5 w-5" />
          ) : (
            <Download className="h-5 w-5" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
            Install {appName}
          </p>
          {canPrompt ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Add to your home screen for instant access.
            </p>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tap <strong>Share</strong> then <strong>Add to Home Screen</strong>.
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {canPrompt ? (
            <button
              type="button"
              onClick={async () => {
                const outcome = await triggerInstall();
                if (outcome === "accepted") {
                  setDismissed(true);
                }
              }}
              className={`h-8 rounded-lg px-3 text-xs font-bold transition cursor-pointer ${accentBg}`}
            >
              Install
            </button>
          ) : (
            <button
              type="button"
              onClick={handleDismiss}
              className={`h-8 rounded-lg px-3 text-xs font-bold transition cursor-pointer ${accentBg}`}
            >
              Got it
            </button>
          )}
          <button
            type="button"
            onClick={handleDismiss}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10"
            aria-label="Dismiss"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Persistent "Install App" button for the dashboard menu/sidebar.
 * Always visible when the app isn't already installed in standalone mode.
 */
export function PersistentInstallAppButton({
  className = "",
  label = "Install App",
}: {
  className?: string;
  label?: string;
}) {
  const { standalone, canPrompt, ios, triggerInstall } = usePwaInstall();

  if (standalone) return null;

  return (
    <button
      type="button"
      onClick={async () => {
        const result = await triggerInstall();
        if (result === "unavailable") {
          window.alert(
            "To install this app, open your browser menu (⋮ or Share) and select \"Add to Home Screen\" or \"Install App\"."
          );
        }
      }}
      className={
        className ||
        "inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
      }
      title={canPrompt ? "Install app to home screen" : ios ? "Add to Home Screen (Safari)" : "Install app"}
    >
      <Download className="h-4 w-4 shrink-0" />
      <span>{label}</span>
    </button>
  );
}

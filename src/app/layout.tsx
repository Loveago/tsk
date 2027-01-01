import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider";
import { ToastProvider } from "@/components/toast";
import { NavigationProgress } from "@/components/navigation-progress";
import { BrandProvider } from "@/components/brand-context";
import { PwaInstallPrompt } from "@/components/pwa-install-prompt";
import { headers } from "next/headers";
import { getRequestBranding, normalizeHost } from "@/lib/whitelabel";

export async function generateViewport(): Promise<Viewport> {
  const brand = await getRequestBranding();
  return {
    themeColor: brand.isAffiliatePortal ? "#059669" : "#2563eb",
  };
}

export async function generateMetadata(): Promise<Metadata> {
  const brand = await getRequestBranding();
  return {
    title: `${brand.brandName} — Data Bundle Distribution`,
    description: `${brand.brandName} reseller and API management platform for MTN, Telecel and AirtelTigo data bundles.`,
    appleWebApp: {
      capable: true,
      statusBarStyle: "black-translucent",
      title: brand.brandName,
    },
    icons: brand.isAffiliatePortal
      ? {
          icon: [{ url: "/partner-icon.svg", type: "image/svg+xml" }],
          shortcut: "/partner-icon.svg",
          apple: "/partner-icon.svg",
        }
      : {
          icon: [
            { url: "/favicon.ico" },
            { url: "/icon.svg", type: "image/svg+xml" },
          ],
          apple: "/apple-icon.png",
        },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const brand = await getRequestBranding();
  const h = await headers();
  const host = normalizeHost(h.get("x-forwarded-host") || h.get("host"));
  const mainDomain = normalizeHost(process.env.MAIN_DOMAIN || "tsk05.net");
  const isMainOrLocal =
    !host ||
    host === mainDomain ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.endsWith(".vercel.app");
  const showPwaPrompt = brand.isAffiliatePortal || isMainOrLocal;

  return (
    <html lang="en" suppressHydrationWarning className="scroll-smooth">
      <body className="min-h-screen">
        <NavigationProgress />
        <BrandProvider brand={brand}>
          <ThemeProvider>
            <ToastProvider>
              {children}
              {showPwaPrompt && <PwaInstallPrompt />}
            </ToastProvider>
          </ThemeProvider>
        </BrandProvider>
      </body>
    </html>
  );
}

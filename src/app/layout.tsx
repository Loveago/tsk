import type { Metadata } from "next";
import "./globals.css";
import { ThemeProvider } from "@/components/theme-provider";
import { ToastProvider } from "@/components/toast";
import { NavigationProgress } from "@/components/navigation-progress";
import { BrandProvider } from "@/components/brand-context";
import { getRequestBranding } from "@/lib/whitelabel";

export async function generateMetadata(): Promise<Metadata> {
  const brand = await getRequestBranding();
  return {
    title: `${brand.brandName} — Data Bundle Distribution`,
    description: `${brand.brandName} reseller and API management platform for MTN, Telecel and AirtelTigo data bundles.`,
    icons: brand.isAffiliatePortal
      ? {
          icon: [{ url: "/partner-icon.svg", type: "image/svg+xml" }],
          shortcut: "/partner-icon.svg",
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
  return (
    <html lang="en" suppressHydrationWarning className="scroll-smooth">
      <body className="min-h-screen">
        <NavigationProgress />
        <BrandProvider brand={brand}>
          <ThemeProvider>
            <ToastProvider>{children}</ToastProvider>
          </ThemeProvider>
        </BrandProvider>
      </body>
    </html>
  );
}

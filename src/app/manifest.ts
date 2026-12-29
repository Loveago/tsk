import type { MetadataRoute } from "next";
import { getRequestBranding } from "@/lib/whitelabel";

export const dynamic = "force-dynamic";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const brand = await getRequestBranding();
  const isAffiliate = brand.isAffiliatePortal;
  const appName = brand.brandName || (isAffiliate ? "PartnerConnect" : "Tskconnect");
  const shortName = isAffiliate
    ? appName.replace(/\s+/g, "").slice(0, 12)
    : "TSK";

  return {
    name: `${appName} — ${brand.brandTagline || "Data Bundle Distribution"}`,
    short_name: shortName,
    description: `${appName} reseller and order management portal.`,
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: isAffiliate ? "#07110e" : "#0f172a",
    theme_color: isAffiliate ? "#059669" : "#2563eb",
    icons: isAffiliate
      ? [
          {
            src: "/partner-icon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
        ]
      : [
          {
            src: "/icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
        ],
  };
}

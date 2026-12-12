import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";

export interface BrandConfig {
  isAffiliatePortal: boolean;
  brandName: string;
  brandPrimary: string;
  brandAccent: string;
  brandTagline: string;
  supportEmail: string;
  footerText: string;
  portalDomain: string | null;
}

export const DEFAULT_BRAND: BrandConfig = {
  isAffiliatePortal: false,
  brandName: "Tskconnect",
  brandPrimary: "tsk05",
  brandAccent: "connect",
  brandTagline: "bundle solutions",
  supportEmail: "support@tskconnect.com",
  footerText: "Tskconnect © 2026",
  portalDomain: null,
};

export function normalizeHost(raw: string | null | undefined): string {
  return (raw || "")
    .split(",")[0]
    .trim()
    .split(":")[0]
    .replace(/^www\./, "")
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
}

export function splitBrandWords(fullName: string): { primary: string; accent: string } {
  const cleaned = fullName.trim() || "PartnerConnect";
  const parts = cleaned.split(/\s+/);
  if (parts.length >= 2) {
    return {
      primary: parts[0].toLowerCase(),
      accent: parts.slice(1).join(" ").toLowerCase(),
    };
  }
  // Split CamelCase or default
  const camelMatch = cleaned.match(/^([A-Z][a-z]+)([A-Z][a-zA-Z0-9]+)$/);
  if (camelMatch) {
    return {
      primary: camelMatch[1].toLowerCase(),
      accent: camelMatch[2].toLowerCase(),
    };
  }
  return { primary: cleaned.toLowerCase(), accent: "hub" };
}

export async function getAffiliateWhiteLabelSettings() {
  const keys = [
    "affiliate_portal_domain",
    "affiliate_brand_name",
    "affiliate_brand_tagline",
    "affiliate_support_email",
    "affiliate_brevo_sender_name",
    "affiliate_brevo_sender_email",
  ];
  const rows = await prisma.systemSetting.findMany({
    where: { key: { in: keys } },
  });
  const map = new Map(rows.map((r) => [r.key, r.value.trim()]));

  const envDomains = (process.env.AFFILIATE_PORTAL_DOMAINS || "")
    .split(",")
    .map((d) => normalizeHost(d))
    .filter(Boolean);
  const dbDomain = normalizeHost(map.get("affiliate_portal_domain"));
  const domains = Array.from(new Set([...(dbDomain ? [dbDomain] : []), ...envDomains]));

  return {
    portalDomain: dbDomain || envDomains[0] || "",
    domains,
    brandName: map.get("affiliate_brand_name") || "PartnerConnect",
    brandTagline: map.get("affiliate_brand_tagline") || "data solutions",
    supportEmail:
      map.get("affiliate_support_email") ||
      (dbDomain ? `support@${dbDomain}` : "support@partnerconnect.com"),
    brevoSenderName: map.get("affiliate_brevo_sender_name") || "",
    brevoSenderEmail: map.get("affiliate_brevo_sender_email") || "",
  };
}

export async function getRequestBranding(): Promise<BrandConfig> {
  try {
    const h = await headers();
    const headerFlag = h.get("x-affiliate-portal") === "1";
    const host = normalizeHost(h.get("x-forwarded-host") || h.get("host"));
    const settings = await getAffiliateWhiteLabelSettings();

    const isAffiliate =
      headerFlag || (Boolean(host) && settings.domains.includes(host));

    if (!isAffiliate) {
      return {
        ...DEFAULT_BRAND,
        portalDomain: settings.portalDomain || null,
      };
    }

    const { primary, accent } = splitBrandWords(settings.brandName);
    return {
      isAffiliatePortal: true,
      brandName: settings.brandName,
      brandPrimary: primary,
      brandAccent: accent,
      brandTagline: settings.brandTagline,
      supportEmail: settings.supportEmail,
      footerText: `${settings.brandName} © ${new Date().getFullYear()}`,
      portalDomain: settings.portalDomain || host || null,
    };
  } catch {
    return DEFAULT_BRAND;
  }
}

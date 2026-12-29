import { requireUser } from "@/lib/auth";
import {
  requireActiveStorefront,
  resolveStorefrontDnsConfig,
  getStorefrontUrls,
} from "@/lib/storefront";
import { DomainManager } from "./domain-manager";

export const dynamic = "force-dynamic";

export default async function StorefrontCustomDomainPage() {
  const user = await requireUser();
  const storefront = await requireActiveStorefront(user.id);
  const dnsConfig = await resolveStorefrontDnsConfig();
  const urls = getStorefrontUrls(storefront);

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
      <DomainManager
        initial={{
          slug: storefront.slug,
          storeName: storefront.name,
          customDomain: storefront.customDomain ?? "",
          customDomainStatus: storefront.customDomainStatus ?? "NONE",
          customDomainVerifiedAt: storefront.customDomainVerifiedAt
            ? storefront.customDomainVerifiedAt.toISOString()
            : null,
          customDomainError: storefront.customDomainError ?? null,
          preferredDomainMode:
            storefront.preferredDomainMode === "CUSTOM" ? "CUSTOM" : "DEFAULT",
          defaultUrl: urls.defaultUrl,
          customUrl: urls.customUrl,
          primaryUrl: urls.primaryUrl,
        }}
        dnsTargets={{
          vpsIp: dnsConfig.vpsIp || "2.28.97.253",
          storefrontDomain: dnsConfig.storefrontDomain,
          cnameTarget: dnsConfig.cnameTarget,
        }}
      />
    </div>
  );
}

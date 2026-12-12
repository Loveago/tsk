"use client";

import React, { createContext, useContext } from "react";
import type { BrandConfig } from "@/lib/whitelabel";

const DEFAULT_CLIENT_BRAND: BrandConfig = {
  isAffiliatePortal: false,
  brandName: "Tskconnect",
  brandPrimary: "tsk05",
  brandAccent: "connect",
  brandTagline: "bundle solutions",
  supportEmail: "support@tskconnect.com",
  footerText: "Tskconnect © 2026",
  portalDomain: null,
};

const BrandContext = createContext<BrandConfig>(DEFAULT_CLIENT_BRAND);

export function BrandProvider({
  brand,
  children,
}: {
  brand: BrandConfig;
  children: React.ReactNode;
}) {
  return <BrandContext.Provider value={brand}>{children}</BrandContext.Provider>;
}

export function useBrand(): BrandConfig {
  return useContext(BrandContext);
}

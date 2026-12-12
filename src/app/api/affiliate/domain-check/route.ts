import { NextRequest, NextResponse } from "next/server";
import { getAffiliateWhiteLabelSettings, normalizeHost } from "@/lib/whitelabel";

export async function GET(request: NextRequest) {
  try {
    const host = normalizeHost(request.nextUrl.searchParams.get("host"));
    if (!host) {
      return NextResponse.json({ isAffiliate: false });
    }
    const settings = await getAffiliateWhiteLabelSettings();
    return NextResponse.json({
      isAffiliate: settings.domains.includes(host),
    });
  } catch {
    return NextResponse.json({ isAffiliate: false });
  }
}

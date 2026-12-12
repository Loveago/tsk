import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { handleRouteError } from "@/lib/api-helpers";
import { getAffiliateWhiteLabelSettings, normalizeHost } from "@/lib/whitelabel";

export async function GET() {
  try {
    await requireAdmin();
    const settings = await getAffiliateWhiteLabelSettings();
    return NextResponse.json({ settings });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PUT(request: NextRequest) {
  try {
    await requireAdmin();
    const body = await request.json();

    const entries: Array<[string, string]> = [
      ["affiliate_portal_domain", normalizeHost(body?.portalDomain)],
      ["affiliate_brand_name", String(body?.brandName || "PartnerConnect").trim()],
      ["affiliate_brand_tagline", String(body?.brandTagline || "data solutions").trim()],
      ["affiliate_support_email", String(body?.supportEmail || "").trim()],
      ["affiliate_brevo_sender_name", String(body?.brevoSenderName || "").trim()],
      ["affiliate_brevo_sender_email", String(body?.brevoSenderEmail || "").trim()],
    ];

    for (const [key, value] of entries) {
      await prisma.systemSetting.upsert({
        where: { key },
        create: { key, value },
        update: { value },
      });
    }

    const settings = await getAffiliateWhiteLabelSettings();
    return NextResponse.json({ settings });
  } catch (err) {
    return handleRouteError(err);
  }
}

import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { handleRouteError, apiError } from "@/lib/api-helpers";
import { getAgentAffiliateOverview } from "@/lib/affiliate";

export async function GET() {
  try {
    const user = await requireUser();
    const overview = await getAgentAffiliateOverview(user.id);
    return NextResponse.json(overview);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await requireUser();
    const body = await request.json();
    const raw = typeof body?.affiliateCode === "string" ? body.affiliateCode : "";
    const normalized = raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "");

    if (normalized.length < 3 || normalized.length > 24) {
      return apiError(400, "Affiliate code must be 3 to 24 alphanumeric/hyphen characters.");
    }

    const existing = await prisma.user.findFirst({
      where: {
        affiliateCode: { equals: normalized, mode: "insensitive" },
        NOT: { id: user.id },
      },
      select: { id: true },
    });

    if (existing) {
      return apiError(409, "This affiliate code is already taken. Please choose another.");
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { affiliateCode: normalized },
    });

    return NextResponse.json({ affiliateCode: normalized });
  } catch (err) {
    return handleRouteError(err);
  }
}

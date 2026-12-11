import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/api-helpers";
import { getAdminAffiliatesSummary } from "@/lib/affiliate";

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
    const search = request.nextUrl.searchParams.get("search") || "";
    const affiliates = await getAdminAffiliatesSummary({ search });
    return NextResponse.json({ affiliates });
  } catch (err) {
    return handleRouteError(err);
  }
}

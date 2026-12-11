import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { handleRouteError, apiError } from "@/lib/api-helpers";
import { getAdminAffiliateDetail } from "@/lib/affiliate";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin();
    const { id } = await context.params;
    const detail = await getAdminAffiliateDetail(id);
    return NextResponse.json(detail);
  } catch (err: any) {
    if (err?.message === "Agent not found") {
      return apiError(404, "Agent not found");
    }
    return handleRouteError(err);
  }
}

import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { handleRouteError, apiError } from "@/lib/api-helpers";
import { assignAffiliateProfileToSubAgent } from "@/lib/affiliate";

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser();
    const body = await request.json();
    const subAgentId = typeof body?.subAgentId === "string" ? body.subAgentId.trim() : "";
    const profileId =
      typeof body?.profileId === "string" && body.profileId.trim()
        ? body.profileId.trim()
        : null;

    if (!subAgentId) {
      return apiError(400, "subAgentId is required");
    }

    const result = await assignAffiliateProfileToSubAgent(user.id, subAgentId, profileId);
    return NextResponse.json(result);
  } catch (err: any) {
    if (err?.message?.includes("not found")) {
      return apiError(404, err.message);
    }
    return handleRouteError(err);
  }
}

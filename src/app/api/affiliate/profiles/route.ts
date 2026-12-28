import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { handleRouteError, apiError } from "@/lib/api-helpers";
import {
  getAgentAffiliateProfiles,
  createAgentAffiliateProfile,
} from "@/lib/affiliate";

export async function GET() {
  try {
    const user = await requireUser();
    const profiles = await getAgentAffiliateProfiles(user.id);
    return NextResponse.json({ profiles });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser();
    const body = await request.json();
    const name = typeof body?.name === "string" ? body.name : "";
    const cloneFromProfileId =
      typeof body?.cloneFromProfileId === "string" && body.cloneFromProfileId.trim()
        ? body.cloneFromProfileId.trim()
        : null;

    const profile = await createAgentAffiliateProfile(user.id, {
      name,
      cloneFromProfileId,
    });
    const profiles = await getAgentAffiliateProfiles(user.id);
    return NextResponse.json({ profile, profiles }, { status: 201 });
  } catch (err: any) {
    if (
      err?.message?.includes("must be between") ||
      err?.message?.includes("already have a pricing profile")
    ) {
      return apiError(400, err.message);
    }
    return handleRouteError(err);
  }
}

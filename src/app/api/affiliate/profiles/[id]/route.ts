import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { handleRouteError, apiError } from "@/lib/api-helpers";
import {
  getAgentAffiliateProfiles,
  updateAgentAffiliateProfile,
  deleteAgentAffiliateProfile,
} from "@/lib/affiliate";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const body = await request.json();

    const profile = await updateAgentAffiliateProfile(user.id, id, {
      name: typeof body?.name === "string" ? body.name : undefined,
      isDefault: body?.isDefault === true ? true : undefined,
    });
    const profiles = await getAgentAffiliateProfiles(user.id);
    return NextResponse.json({ profile, profiles });
  } catch (err: any) {
    if (
      err?.message?.includes("not found") ||
      err?.message?.includes("must be between") ||
      err?.message?.includes("already have a pricing profile")
    ) {
      return apiError(err.message.includes("not found") ? 404 : 400, err.message);
    }
    return handleRouteError(err);
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireUser();
    const { id } = await params;
    await deleteAgentAffiliateProfile(user.id, id);
    const profiles = await getAgentAffiliateProfiles(user.id);
    return NextResponse.json({ deleted: true, profiles });
  } catch (err: any) {
    if (
      err?.message?.includes("not found") ||
      err?.message?.includes("Cannot delete")
    ) {
      return apiError(err.message.includes("not found") ? 404 : 400, err.message);
    }
    return handleRouteError(err);
  }
}

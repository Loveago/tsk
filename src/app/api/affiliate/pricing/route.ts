import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { handleRouteError, apiError } from "@/lib/api-helpers";
import {
  getAgentAffiliatePricingSheet,
  saveAgentAffiliatePricingSheet,
} from "@/lib/affiliate";

export async function GET() {
  try {
    const user = await requireUser();
    const packages = await getAgentAffiliatePricingSheet(user.id);
    return NextResponse.json({ packages });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await requireUser();
    const body = await request.json();
    const items = Array.isArray(body?.items) ? body.items : null;
    if (!items) {
      return apiError(400, "Invalid payload: items array is required");
    }

    const result = await saveAgentAffiliatePricingSheet(user.id, items);
    const packages = await getAgentAffiliatePricingSheet(user.id);
    return NextResponse.json({ ...result, packages });
  } catch (err: any) {
    if (err?.message?.includes("cannot be below")) {
      return apiError(400, err.message);
    }
    return handleRouteError(err);
  }
}

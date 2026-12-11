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
    const sheet = await getAgentAffiliatePricingSheet(user.id);
    return NextResponse.json({ sheet, packages: sheet });
  } catch (err) {
    return handleRouteError(err);
  }
}

async function handleSave(request: NextRequest) {
  try {
    const user = await requireUser();
    const body = await request.json();
    const items = Array.isArray(body?.prices)
      ? body.prices
      : Array.isArray(body?.items)
      ? body.items
      : null;

    if (!items) {
      return apiError(400, "Invalid payload: prices array is required");
    }

    const result = await saveAgentAffiliatePricingSheet(user.id, items);
    const sheet = await getAgentAffiliatePricingSheet(user.id);
    return NextResponse.json({ ...result, sheet, packages: sheet });
  } catch (err: any) {
    if (err?.message?.includes("cannot be below")) {
      return apiError(400, err.message);
    }
    return handleRouteError(err);
  }
}

export async function POST(request: NextRequest) {
  return handleSave(request);
}

export async function PUT(request: NextRequest) {
  return handleSave(request);
}

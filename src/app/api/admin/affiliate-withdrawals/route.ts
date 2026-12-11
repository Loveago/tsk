import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { handleRouteError, apiError } from "@/lib/api-helpers";
import {
  getAdminAffiliateWithdrawals,
  processAdminAffiliateWithdrawal,
} from "@/lib/affiliate";

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
    const status = request.nextUrl.searchParams.get("status") || "ALL";
    const withdrawals = await getAdminAffiliateWithdrawals({ status });
    return NextResponse.json({ withdrawals });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const admin = await requireAdmin();
    const body = await request.json();
    const withdrawalId = body?.withdrawalId;
    const action = body?.action;

    if (!withdrawalId || (action !== "APPROVE" && action !== "REJECT")) {
      return apiError(400, "withdrawalId and action (APPROVE or REJECT) are required");
    }

    const updated = await processAdminAffiliateWithdrawal(withdrawalId, action, {
      adminId: admin.id,
      adminNote: body?.adminNote ?? null,
      reference: body?.reference ?? null,
    });

    return NextResponse.json({ withdrawal: updated });
  } catch (err: any) {
    if (
      err?.message?.includes("not found") ||
      err?.message?.includes("already")
    ) {
      return apiError(400, err.message);
    }
    return handleRouteError(err);
  }
}

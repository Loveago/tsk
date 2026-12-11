import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { handleRouteError, apiError } from "@/lib/api-helpers";
import { requestAffiliateWithdrawal } from "@/lib/affiliate";

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser();
    const body = await request.json();

    const withdrawal = await requestAffiliateWithdrawal(user.id, {
      amount: Number(body?.amount),
      payoutMethod: body?.payoutMethod,
      network: body?.network ?? null,
      momoNumber: body?.momoNumber ?? null,
      accountName: body?.accountName ?? null,
    });

    return NextResponse.json({ withdrawal });
  } catch (err: any) {
    if (
      err?.message?.includes("Minimum") ||
      err?.message?.includes("Insufficient") ||
      err?.message?.includes("already have a pending") ||
      err?.message?.includes("required") ||
      err?.message?.includes("Invalid payout")
    ) {
      return apiError(400, err.message);
    }
    return handleRouteError(err);
  }
}

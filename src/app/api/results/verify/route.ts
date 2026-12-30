import { NextRequest, NextResponse } from "next/server";
import { isResultsCheckerReference, verifyAndSettleResultsOrder } from "@/lib/results-checker";

export async function GET(request: NextRequest) {
  const reference = request.nextUrl.searchParams.get("reference")?.trim().toUpperCase() || "";
  if (!reference || !isResultsCheckerReference(reference)) {
    return NextResponse.json({ error: "Valid receipt reference is required." }, { status: 400 });
  }

  const result = await verifyAndSettleResultsOrder(reference);
  if (!result.order) {
    return NextResponse.json({ error: "Receipt not found." }, { status: 404 });
  }

  return NextResponse.json({
    order: result.order,
    settled: result.settled,
  });
}

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  formatResultsReceipt,
  isResultsCheckerReference,
  normalizeGhanaPhone,
  verifyAndSettleResultsOrder,
} from "@/lib/results-checker";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const query = typeof body?.query === "string" ? body.query.trim() : "";

    if (!query) {
      return NextResponse.json(
        { error: "Enter your receipt reference or phone number." },
        { status: 400 }
      );
    }

    const upper = query.toUpperCase();
    if (isResultsCheckerReference(upper)) {
      const result = await verifyAndSettleResultsOrder(upper);
      if (!result.order) {
        return NextResponse.json({ error: "No receipt found for that reference." }, { status: 404 });
      }
      return NextResponse.json({ orders: [result.order] });
    }

    const phone = normalizeGhanaPhone(query);
    if (!phone) {
      return NextResponse.json(
        { error: "Enter a receipt reference (RES-...) or a 10-digit phone number." },
        { status: 400 }
      );
    }

    const rows = await prisma.resultsCheckerOrder.findMany({
      where: { phoneNumber: phone },
      orderBy: { createdAt: "desc" },
      take: 10,
    });

    if (rows.length === 0) {
      return NextResponse.json({ error: "No orders found for that phone number." }, { status: 404 });
    }

    return NextResponse.json({ orders: rows.map(formatResultsReceipt) });
  } catch (err) {
    console.error("[results lookup]", err);
    return NextResponse.json({ error: "Unable to look up receipt right now." }, { status: 500 });
  }
}

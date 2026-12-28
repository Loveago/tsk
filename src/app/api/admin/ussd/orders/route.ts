import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { handleRouteError } from "@/lib/api-helpers";
import { USSD_NETWORK_META, type UssdNetworkCode } from "@/lib/ussd";

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
    const q = (request.nextUrl.searchParams.get("q") || "").trim();

    const where = q
      ? {
          OR: [
            { reference: { contains: q, mode: "insensitive" as const } },
            { msisdn: { contains: q } },
            { payerPhone: { contains: q } },
            { recipientPhone: { contains: q } },
            { displayLabel: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : undefined;

    const orders = await prisma.ussdOrder.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        order: {
          select: { id: true, status: true },
        },
      },
    });

    return NextResponse.json({
      orders: orders.map((o) => ({
        id: o.id,
        reference: o.reference,
        msisdn: o.msisdn,
        payerPhone: o.payerPhone,
        payerProvider: o.payerProvider,
        recipientPhone: o.recipientPhone,
        network: o.network,
        colorLabel: USSD_NETWORK_META[o.network as UssdNetworkCode]?.color ?? o.network,
        displayLabel: o.displayLabel,
        gbAmount: o.gbAmount,
        amountGHS: o.amountGHS,
        feeGHS: o.feeGHS,
        totalGHS: o.totalGHS,
        paymentStatus: o.paymentStatus,
        orderId: o.orderId,
        orderStatus: o.order?.status ?? null,
        createdAt: o.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

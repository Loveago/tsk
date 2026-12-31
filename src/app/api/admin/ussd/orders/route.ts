import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { handleRouteError } from "@/lib/api-helpers";
import { USSD_NETWORK_META, type UssdNetworkCode } from "@/lib/ussd";

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
    const { searchParams } = request.nextUrl;
    const q = (searchParams.get("q") || "").trim();
    const status = (searchParams.get("status") || "").trim().toUpperCase();
    const page = Math.max(1, Number(searchParams.get("page") ?? 1) || 1);
    const pageSize = Math.min(100, Math.max(5, Number(searchParams.get("pageSize") ?? 20) || 20));

    const where: Record<string, unknown> = {};
    if (status && ["PAID", "PENDING", "FAILED"].includes(status)) {
      where.paymentStatus = status;
    }
    if (q) {
      where.OR = [
        { reference: { contains: q, mode: "insensitive" as const } },
        { msisdn: { contains: q } },
        { payerPhone: { contains: q } },
        { recipientPhone: { contains: q } },
        { displayLabel: { contains: q, mode: "insensitive" as const } },
      ];
    }

    const [total, orders] = await Promise.all([
      prisma.ussdOrder.count({ where }),
      prisma.ussdOrder.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          order: {
            select: { id: true, status: true },
          },
        },
      }),
    ]);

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
      total,
      page,
      pageSize,
      pages: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

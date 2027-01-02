import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
    const url = new URL(request.url);
    const search = (url.searchParams.get("search") || "").trim();
    const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1);
    const pageSize = Math.min(100, Math.max(10, parseInt(url.searchParams.get("pageSize") || "20", 10) || 20));

    const where = search
      ? {
          OR: [
            { reference: { contains: search, mode: "insensitive" as const } },
            { recipientPhone: { contains: search } },
            { chatId: { contains: search } },
            { telegramUsername: { contains: search, mode: "insensitive" as const } },
            ...(/^\d+$/.test(search.replace(/^#/, ""))
              ? [{ orderId: Number(search.replace(/^#/, "")) }]
              : []),
          ],
        }
      : {};

    const [total, orders] = await Promise.all([
      prisma.telegramOrder.count({ where }),
      prisma.telegramOrder.findMany({
        where,
        include: { order: { select: { id: true, status: true } } },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return NextResponse.json({ orders, total, page, pageSize });
  } catch (err) {
    return handleRouteError(err);
  }
}

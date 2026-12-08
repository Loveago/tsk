import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/auth";
import {
  buildBatchWhere,
  getBatchAggregates,
  statsFromCounts,
  batchProgress,
  quickDateRange,
} from "@/lib/batches";
import { handleRouteError } from "@/lib/api-helpers";

/** Admin batch ops-center list (§4 filters + aggregates). */
export async function GET(request: NextRequest) {
  try {
    await requireStaff();
    const { searchParams } = new URL(request.url);
    const page = Math.max(1, Number(searchParams.get("page") ?? 1));
    const pageSizeRaw = searchParams.get("pageSize");
    const isAll = pageSizeRaw === "all" || pageSizeRaw === "0" || Number(pageSizeRaw) >= 10000;
    const pageSize = isAll
      ? 10000
      : Math.min(500, Math.max(1, Number(pageSizeRaw ?? 15)));
    const quick = searchParams.get("quick");
    const range = quick ? quickDateRange(quick) : {};
    const from = searchParams.get("from") ?? range.from ?? null;
    const to = searchParams.get("to") ?? range.to ?? null;

    const where = buildBatchWhere({
      network: searchParams.get("network"),
      status: searchParams.get("status"),
      userId: searchParams.get("userId"),
      packageId: searchParams.get("packageId"),
      q: searchParams.get("q"),
      from,
      to,
    });

    // Split any batches that contain orders across multiple distinct Clickyfied dispatches
    try {
      const { splitMultiDispatchBatches } = await import("@/lib/provider-apis/router");
      await splitMultiDispatchBatches();
    } catch {}

    const [data, total] = await Promise.all([
      prisma.orderBatch.findMany({
        where,
        orderBy: { createdAt: "desc" },
        ...(isAll ? {} : { skip: (page - 1) * pageSize, take: pageSize }),
        include: { user: { select: { id: true, name: true, email: true } } },
      }),
      prisma.orderBatch.count({ where }),
    ]);

    // On-demand sync for in-flight Clickyfied orders belonging to these batches
    const inFlightBatchIds = data
      .filter((b) => b.status === "PROCESSING" || b.status === "PENDING")
      .map((b) => b.id);

    const pollerSetting = await prisma.systemSetting.findUnique({
      where: { key: "provider_sync_poller_enabled" },
    });
    const pollerEnabled = pollerSetting?.value !== "false";

    if (pollerEnabled && inFlightBatchIds.length > 0) {
      try {
        const twoMinutesAgo = new Date(Date.now() - 120 * 1000);
        const inFlightOrders = await prisma.order.findMany({
          where: {
            batchId: { in: inFlightBatchIds },
            status: { in: ["PENDING", "PROCESSING"] },
            providerReference: { startsWith: "CLICKYFIED:" },
            updatedAt: { lte: twoMinutesAgo },
          },
          take: 20,
          select: { id: true, status: true, providerReference: true, updatedAt: true },
        });

        if (inFlightOrders.length > 0) {
          const { syncClickyfiedOrder } = await import("@/lib/provider-apis/router");
          await Promise.allSettled(
            inFlightOrders.map((o) => syncClickyfiedOrder(o, "Admin Batches View Sync"))
          );
          // Refresh batch status if any orders transitioned
          const refreshedBatches = await prisma.orderBatch.findMany({
            where: { id: { in: inFlightBatchIds } },
            include: { user: { select: { id: true, name: true, email: true } } },
          });
          const freshMap = new Map(refreshedBatches.map((b) => [b.id, b]));
          for (let i = 0; i < data.length; i++) {
            const fresh = freshMap.get(data[i].id);
            if (fresh) data[i] = fresh;
          }
        }
      } catch (syncErr) {
        console.error("Admin batches view sync error:", syncErr);
      }
    }

    const aggregates = await getBatchAggregates(data.map((b) => b.id));
    const rows = data.map((b) => {
      const stats = statsFromCounts(aggregates.get(b.id)?.counts);
      return { ...b, stats, progress: batchProgress(stats) };
    });

    return NextResponse.json({
      data: rows,
      total,
      page,
      pageSize,
      pages: isAll ? 1 : Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
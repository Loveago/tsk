import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/auth";
import { exportOrdersSchema } from "@/lib/validation";
import { exportOrdersToExcel, buildOrderSearchOr } from "@/lib/order-export";
import { computeExportStatusFromCounts } from "@/lib/orders";
import { quickDateRange } from "@/lib/batches";
import { handleRouteError, apiError } from "@/lib/api-helpers";

/** Export history list (§29). */
export async function GET(request: NextRequest) {
  try {
    await requireStaff();
    const { searchParams } = new URL(request.url);
    const page = Math.max(1, Number(searchParams.get("page") ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(searchParams.get("pageSize") ?? 15)));
    const network = searchParams.get("network");
    const status = searchParams.get("status");
    const q = searchParams.get("q");
    const quick = searchParams.get("quick");
    const range = quick ? quickDateRange(quick) : {};
    const from = searchParams.get("from") ?? range.from ?? null;
    const to = searchParams.get("to") ?? range.to ?? null;

    const where: Record<string, unknown> = {};
    if (network) where.network = network;
    if (status) where.status = status;
    if (q) {
      where.OR = [
        { exportCode: { contains: q } },
        { adminLabel: { contains: q } },
      ];
    }
    if (from || to) {
      where.createdAt = {};
      if (from) (where.createdAt as Record<string, Date>).gte = new Date(from);
      if (to) (where.createdAt as Record<string, Date>).lte = new Date(to);
    }

    // Self-heal: recover any orders exported to TXT before ExportBatch tracking was added
    try {
      const orphanedTxtOrders = await prisma.order.findMany({
        where: {
          exportBatchId: null,
          status: { in: ["PROCESSING", "SUCCESS", "FAILED"] },
          OR: [
            {
              history: {
                some: { note: { contains: "Exported to TXT" } },
              },
            },
            {
              lastExportedBy: { not: null },
              lastExportedAt: { gte: new Date(Date.now() - 48 * 60 * 60 * 1000) },
            },
          ],
        },
        include: {
          history: {
            where: { note: { contains: "Exported to TXT" } },
            orderBy: { createdAt: "desc" },
            take: 1,
          },
        },
        orderBy: { createdAt: "asc" },
      });

      if (orphanedTxtOrders.length > 0) {
        const netGroups = new Map<string, typeof orphanedTxtOrders>();
        for (const o of orphanedTxtOrders) {
          const net = o.network || "MTN";
          if (!netGroups.has(net)) netGroups.set(net, []);
          netGroups.get(net)!.push(o);
        }

        for (const [net, orders] of netGroups.entries()) {
          const { nextExportCode } = await import("@/lib/batches");
          const exportCode = await nextExportCode();
          const firstHistory = orders[0].history[0];
          const adminEmail = firstHistory?.changedBy || orders[0].lastExportedBy || "admin@tskconnect.com";
          const createdAt = firstHistory?.createdAt || orders[0].lastExportedAt || new Date();
          const totalGb = orders.reduce((s, o) => s + o.gbAmount, 0);
          const totalAmount = orders.reduce((s, o) => s + o.amount, 0);
          const fileName = `${net}_${exportCode}.txt`;
          const batchIds = [...new Set(orders.map((o) => o.batchId).filter(Boolean))] as string[];

          const adminUser = await prisma.user.findFirst({
            where: { email: adminEmail },
            select: { id: true },
          });

          const created = await prisma.exportBatch.create({
            data: {
              exportCode,
              network: net,
              adminId: adminUser?.id || orders[0].userId,
              adminLabel: adminEmail,
              totalRecipients: orders.length,
              totalGb,
              totalAmount,
              status: "PROCESSING",
              fileName,
              createdAt,
              note: "Recovered TXT export batch",
            },
          });

          await prisma.order.updateMany({
            where: { id: { in: orders.map((o) => o.id) } },
            data: {
              exportBatchId: created.id,
              providerReference: `MANUAL_EXPORT:${exportCode}`,
            },
          });

          if (batchIds.length > 0) {
            await prisma.exportBatch.update({
              where: { id: created.id },
              data: { batches: { set: batchIds.map((id) => ({ id })) } },
            });
          }
        }
      }
    } catch (recoverErr) {
      console.error("Error during orphaned TXT exports recovery:", recoverErr);
    }

    const [data, total] = await Promise.all([
      prisma.exportBatch.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          admin: { select: { name: true, email: true } },
          _count: { select: { orders: true } },
        },
      }),
      prisma.exportBatch.count({ where }),
    ]);

    // Self-heal: recompute export statuses from their orders so rows completed
    // outside the export flow (batch actions, delivery reports) never go stale.
    const exportIds = data.map((row) => row.id);
    if (exportIds.length > 0) {
      const grouped = await prisma.order.groupBy({
        by: ["exportBatchId", "status"],
        where: { exportBatchId: { in: exportIds } },
        _count: { _all: true },
      });
      const countsByExport = new Map<string, Record<string, number>>();
      for (const row of grouped) {
        if (!row.exportBatchId) continue;
        const entry = countsByExport.get(row.exportBatchId) ?? {};
        entry[row.status] = row._count._all;
        countsByExport.set(row.exportBatchId, entry);
      }
      const updates: Promise<unknown>[] = [];
      for (const row of data) {
        const counts = countsByExport.get(row.id);
        if (!counts) continue;
        const next = computeExportStatusFromCounts(counts);
        if (next && next !== row.status) {
          updates.push(
            prisma.exportBatch.update({ where: { id: row.id }, data: { status: next } })
          );
          row.status = next;
        }
      }
      await Promise.all(updates);
    }

    return NextResponse.json({
      data,
      total,
      page,
      pageSize,
      pages: Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

/**
 * Create a network export (§27/§28/§31): generates the Excel file, then moves
 * the included PENDING orders to PROCESSING inside one transaction. The file
 * is returned base64-encoded so the UI can trigger the download immediately.
 */
export async function POST(request: NextRequest) {
  try {
    const actor = await requireStaff();
    const input = exportOrdersSchema.parse(await request.json());

    // If network was not specified, but specific orderIds, batchIds, or status="REFUNDED" were provided,
    // determine the network(s) of the matching orders and export each network.
    if (!input.network && (input.orderIds?.length || input.batchIds?.length || input.status === "REFUNDED")) {
      const orderWhere: Record<string, unknown> = { isSandbox: false };
      if (input.orderIds?.length) orderWhere.id = { in: input.orderIds };
      if (input.batchIds?.length) orderWhere.batchId = { in: input.batchIds };
      if (input.status === "REFUNDED" && !input.orderIds?.length) {
        orderWhere.status = "REFUNDED";
      }
      if (input.from || input.to) {
        orderWhere.createdAt = {} as Record<string, Date>;
        if (input.from) (orderWhere.createdAt as Record<string, Date>).gte = new Date(input.from);
        if (input.to) (orderWhere.createdAt as Record<string, Date>).lte = new Date(input.to);
      }
      if (input.q?.trim()) {
        orderWhere.OR = buildOrderSearchOr(input.q);
      }

      const matchingOrders = await prisma.order.findMany({
        where: orderWhere,
        select: { id: true, network: true },
      });

      if (matchingOrders.length === 0) {
        return apiError(400, "No eligible orders found for the selected items.");
      }

      const networkGroups = new Map<string, number[]>();
      for (const o of matchingOrders) {
        if (!networkGroups.has(o.network)) networkGroups.set(o.network, []);
        networkGroups.get(o.network)!.push(o.id);
      }

      const results = [];
      for (const [net, ids] of networkGroups.entries()) {
        const res = await exportOrdersToExcel({
          network: net,
          actor: { id: actor.id, label: actor.email },
          orderIds: ids,
          isReexport: input.isReexport,
          reason: input.reason || undefined,
          targetStatus: input.targetStatus || "PROCESSING",
          format: input.format,
          status: input.status,
          q: input.q || undefined,
        });
        results.push({
          exportBatchId: res.exportBatchId,
          exportCode: res.exportCode,
          network: net,
          count: res.count,
          totalGb: res.totalGb,
          totalAmount: res.totalAmount,
          fileName: res.fileName,
          fileBase64: res.buffer.toString("base64"),
          statusPreserved: res.statusPreserved ?? false,
        });
      }

      if (results.length === 1) {
        return NextResponse.json({
          ...results[0],
          exports: results,
        });
      }

      return NextResponse.json({
        exportBatchId: results[0].exportBatchId,
        exportCode: results.map((r) => r.exportCode).filter(Boolean).join(", "),
        count: results.reduce((sum, r) => sum + r.count, 0),
        totalGb: results.reduce((sum, r) => sum + r.totalGb, 0),
        totalAmount: results.reduce((sum, r) => sum + r.totalAmount, 0),
        fileName: results.map((r) => r.fileName).join(", "),
        fileBase64: results[0].fileBase64,
        statusPreserved: results.every((r) => r.statusPreserved),
        exports: results,
      });
    }

    // Default flow when network is provided
    const result = await exportOrdersToExcel({
      network: input.network!,
      actor: { id: actor.id, label: actor.email },
      orderIds: input.orderIds,
      batchIds: input.batchIds,
      userId: input.userId || undefined,
      packageId: input.packageId || undefined,
      from: input.from || undefined,
      to: input.to || undefined,
      isReexport: input.isReexport,
      reason: input.reason || undefined,
      targetStatus: input.targetStatus || undefined,
      volumeExactMb: input.volumeExactMb,
      volumeMinMb: input.volumeMinMb,
      volumeMaxMb: input.volumeMaxMb,
      format: input.format,
      status: input.status,
      q: input.q || undefined,
    });

    return NextResponse.json({
      exportBatchId: result.exportBatchId,
      exportCode: result.exportCode,
      count: result.count,
      totalGb: result.totalGb,
      totalAmount: result.totalAmount,
      fileName: result.fileName,
      fileBase64: result.buffer.toString("base64"),
      statusPreserved: result.statusPreserved ?? false,
      remainingCount: result.remainingCount ?? 0,
      cappedAtGb: result.cappedAtGb ?? null,
      exports: [
        {
          exportBatchId: result.exportBatchId,
          exportCode: result.exportCode,
          network: input.network!,
          count: result.count,
          totalGb: result.totalGb,
          totalAmount: result.totalAmount,
          fileName: result.fileName,
          fileBase64: result.buffer.toString("base64"),
          statusPreserved: result.statusPreserved ?? false,
        },
      ],
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
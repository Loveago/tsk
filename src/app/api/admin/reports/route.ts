import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/auth";
import { handleRouteError, apiError } from "@/lib/api-helpers";
import { getSetting } from "@/lib/orders";

function parseDateParam(str: string | null, endOfDay = false): Date | null {
  if (!str) return null;
  const d = new Date(str.length === 10 && endOfDay ? `${str}T23:59:59.999Z` : str);
  return isNaN(d.getTime()) ? null : d;
}

export async function GET(request: NextRequest) {
  try {
    await requireStaff();
    const { searchParams } = new URL(request.url);
    const fromDateParam = parseDateParam(searchParams.get("from"), false);
    const toDateParam = parseDateParam(searchParams.get("to"), true);
    const requestedGranularity = searchParams.get("granularity");
    const networkFilter = (searchParams.get("network") || "").trim().toUpperCase();
    const sourceFilter = (searchParams.get("source") || "").trim().toUpperCase();
    const statusFilter = (searchParams.get("status") || "").trim().toUpperCase();
    const userIdFilter = (searchParams.get("userId") || "").trim();
    const userSearch = (searchParams.get("userSearch") || "").trim();

    let fromDate = fromDateParam;
    const toDate = toDateParam || new Date();

    const configuredMax = parseInt(await getSetting("reports_max_date_range_days", "730"), 10);
    const maxDays = isNaN(configuredMax) || configuredMax < 730 ? 730 : configuredMax;
    const maxMs = maxDays * 24 * 60 * 60 * 1000;

    if (!fromDate) {
      fromDate = new Date(toDate.getTime() - 90 * 24 * 60 * 60 * 1000);
    } else if (toDate.getTime() - fromDate.getTime() > maxMs + 172800000) {
      return apiError(400, `Date range cannot exceed ${maxDays} days`);
    }

    const baseWhere: Record<string, unknown> = {
      isSandbox: false,
      createdAt: {
        gte: fromDate,
        lte: toDate,
      },
    };
    if (networkFilter && networkFilter !== "ALL") {
      baseWhere.network = networkFilter;
    }
    if (sourceFilter && sourceFilter !== "ALL") {
      baseWhere.source = sourceFilter;
    }
    if (userIdFilter) {
      baseWhere.userId = userIdFilter;
    } else if (userSearch) {
      const digits = userSearch.replace(/\D/g, "");
      baseWhere.user = {
        OR: [
          { name: { contains: userSearch, mode: "insensitive" } },
          { email: { contains: userSearch, mode: "insensitive" } },
          { phone: { contains: userSearch, mode: "insensitive" } },
          ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : []),
        ],
      };
    }

    const where: Record<string, unknown> = { ...baseWhere };
    if (statusFilter && statusFilter !== "ALL") {
      where.status = statusFilter;
    }

    const revenueStatusFilter =
      statusFilter && statusFilter !== "ALL"
        ? statusFilter
        : { in: ["SUCCESS", "PROCESSING", "PENDING"] };

    const [
      statusCounts,
      revenueAgg,
      dailyOrders,
      byPackage,
      byNetworkStatus,
      bySourceRaw,
      userStatusGroups,
    ] = await Promise.all([
      prisma.order.groupBy({
        by: ["status"],
        where,
        _count: { _all: true },
      }),
      prisma.order.aggregate({
        where: { ...baseWhere, status: revenueStatusFilter },
        _sum: { amount: true, gbAmount: true },
        _count: { _all: true },
      }),
      prisma.order.findMany({
        where,
        select: { createdAt: true, amount: true, gbAmount: true },
        orderBy: { createdAt: "asc" },
      }),
      prisma.order.groupBy({
        by: ["network", "gbAmount"],
        where,
        _count: { _all: true },
        _sum: { amount: true },
        orderBy: [{ network: "asc" }, { gbAmount: "asc" }],
      }),
      prisma.order.groupBy({
        by: ["network", "status"],
        where,
        _count: { _all: true },
        _sum: { amount: true, gbAmount: true },
      }),
      prisma.order.groupBy({
        by: ["source"],
        where,
        _count: { _all: true },
        _sum: { amount: true, gbAmount: true },
      }),
      prisma.order.groupBy({
        by: ["userId", "status"],
        where,
        _count: { _all: true },
        _sum: { amount: true, gbAmount: true },
      }),
    ]);

    const counts: Record<string, number> = {};
    let totalAllStatuses = 0;
    for (const s of statusCounts) {
      counts[s.status] = s._count._all;
      totalAllStatuses += s._count._all;
    }

    const diffMs = toDate.getTime() - fromDate.getTime();
    const isSingleDay = diffMs <= 26 * 60 * 60 * 1000;
    const isMultiMonth = diffMs > 95 * 24 * 60 * 60 * 1000;

    let granularity: "hourly" | "daily" | "monthly";
    if (
      requestedGranularity === "hourly" ||
      requestedGranularity === "daily" ||
      requestedGranularity === "monthly"
    ) {
      granularity = requestedGranularity;
    } else if (isSingleDay) {
      granularity = "hourly";
    } else if (isMultiMonth) {
      granularity = "monthly";
    } else {
      granularity = "daily";
    }

    const dailyMap = new Map<string, { count: number; amount: number; gb: number }>();
    for (const o of dailyOrders) {
      let key: string;
      if (granularity === "hourly") {
        key = `${o.createdAt.toISOString().slice(11, 13)}:00`;
      } else if (granularity === "monthly") {
        key = o.createdAt.toISOString().slice(0, 7);
      } else {
        key = o.createdAt.toISOString().slice(0, 10);
      }
      const entry = dailyMap.get(key) ?? { count: 0, amount: 0, gb: 0 };
      entry.count += 1;
      entry.amount += o.amount;
      entry.gb += o.gbAmount;
      dailyMap.set(key, entry);
    }
    const daily = Array.from(dailyMap.entries()).map(([day, val]) => ({
      day,
      count: val.count,
      amount: Math.round(val.amount * 100) / 100,
      gb: Math.round(val.gb * 100) / 100,
    }));

    // Per-network breakdown
    const netMap = new Map<
      string,
      {
        network: string;
        totalOrders: number;
        successOrders: number;
        failedOrders: number;
        pendingOrders: number;
        totalGb: number;
        revenue: number;
      }
    >();
    for (const row of byNetworkStatus) {
      const entry = netMap.get(row.network) ?? {
        network: row.network,
        totalOrders: 0,
        successOrders: 0,
        failedOrders: 0,
        pendingOrders: 0,
        totalGb: 0,
        revenue: 0,
      };
      const c = row._count._all;
      const amt = row._sum.amount ?? 0;
      const gb = row._sum.gbAmount ?? 0;
      entry.totalOrders += c;
      if (row.status === "SUCCESS") {
        entry.successOrders += c;
        entry.revenue += amt;
        entry.totalGb += gb;
      } else if (row.status === "PROCESSING" || row.status === "PENDING") {
        entry.pendingOrders += c;
        entry.revenue += amt;
        entry.totalGb += gb;
      } else if (row.status === "FAILED" || row.status === "CANCELLED" || row.status === "REFUNDED") {
        entry.failedOrders += c;
      }
      netMap.set(row.network, entry);
    }

    const byNetwork = Array.from(netMap.values())
      .map((n) => ({
        ...n,
        revenue: Math.round(n.revenue * 100) / 100,
        totalGb: Math.round(n.totalGb * 100) / 100,
        successRate: n.totalOrders > 0 ? Math.round((n.successOrders / n.totalOrders) * 100) : 0,
      }))
      .sort((a, b) => b.revenue - a.revenue);

    // Per-source breakdown
    const bySource = bySourceRaw
      .map((s) => ({
        source: s.source,
        count: s._count._all,
        revenue: Math.round((s._sum.amount ?? 0) * 100) / 100,
        totalGb: Math.round((s._sum.gbAmount ?? 0) * 100) / 100,
      }))
      .sort((a, b) => b.revenue - a.revenue);

    // Per-user performance aggregation
    const userAggMap = new Map<
      string,
      {
        totalOrders: number;
        successOrders: number;
        failedOrders: number;
        pendingOrders: number;
        totalGb: number;
        spend: number;
      }
    >();
    for (const row of userStatusGroups) {
      const entry = userAggMap.get(row.userId) ?? {
        totalOrders: 0,
        successOrders: 0,
        failedOrders: 0,
        pendingOrders: 0,
        totalGb: 0,
        spend: 0,
      };
      const c = row._count._all;
      const amt = row._sum.amount ?? 0;
      const gb = row._sum.gbAmount ?? 0;
      entry.totalOrders += c;
      if (row.status === "SUCCESS") {
        entry.successOrders += c;
        entry.spend += amt;
        entry.totalGb += gb;
      } else if (row.status === "PROCESSING" || row.status === "PENDING") {
        entry.pendingOrders += c;
        entry.spend += amt;
        entry.totalGb += gb;
      } else if (row.status === "FAILED" || row.status === "CANCELLED" || row.status === "REFUNDED") {
        entry.failedOrders += c;
      }
      userAggMap.set(row.userId, entry);
    }

    const sortedUserIds = Array.from(userAggMap.entries())
      .sort((a, b) => b[1].spend - a[1].spend)
      .slice(0, 50)
      .map(([uid]) => uid);

    const userRecords =
      sortedUserIds.length > 0
        ? await prisma.user.findMany({
            where: { id: { in: sortedUserIds } },
            select: { id: true, name: true, email: true, phone: true, role: true },
          })
        : [];
    const userMetaMap = new Map(userRecords.map((u) => [u.id, u]));

    const userPerformance = sortedUserIds
      .map((uid) => {
        const stats = userAggMap.get(uid)!;
        const meta = userMetaMap.get(uid);
        return {
          id: uid,
          name: meta?.name || "Unknown User",
          email: meta?.email || "",
          phone: meta?.phone || null,
          role: meta?.role || "USER",
          orders: stats.totalOrders,
          successOrders: stats.successOrders,
          failedOrders: stats.failedOrders,
          pendingOrders: stats.pendingOrders,
          totalGb: Math.round(stats.totalGb * 100) / 100,
          spend: Math.round(stats.spend * 100) / 100,
          avgOrderValue:
            stats.successOrders + stats.pendingOrders > 0
              ? Math.round((stats.spend / (stats.successOrders + stats.pendingOrders)) * 100) / 100
              : 0,
          successRate:
            stats.totalOrders > 0 ? Math.round((stats.successOrders / stats.totalOrders) * 100) : 0,
        };
      });

    // Selected user metadata if userIdFilter is active
    const selectedUser = userIdFilter
      ? await prisma.user.findUnique({
          where: { id: userIdFilter },
          select: { id: true, name: true, email: true, phone: true, role: true },
        })
      : null;

    return NextResponse.json({
      granularity,
      fromDate: fromDate.toISOString(),
      toDate: toDate.toISOString(),
      statusCounts: counts,
      totalAllOrders: totalAllStatuses,
      totalOrders: revenueAgg._count._all,
      totalRevenue: Math.round((revenueAgg._sum.amount ?? 0) * 100) / 100,
      totalGb: Math.round((revenueAgg._sum.gbAmount ?? 0) * 100) / 100,
      daily,
      byNetwork,
      bySource,
      byPackage: byPackage.map((b) => ({
        network: b.network,
        gbAmount: b.gbAmount,
        count: b._count._all,
        amount: Math.round((b._sum.amount ?? 0) * 100) / 100,
      })),
      topUsers: userPerformance.slice(0, 10),
      userPerformance,
      activeBuyersCount: userAggMap.size,
      selectedUser,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

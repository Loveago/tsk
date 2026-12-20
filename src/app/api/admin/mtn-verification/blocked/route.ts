import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { handleRouteError, apiError } from "@/lib/api-helpers";
import {
  bulkRemoveBlockedMtnNumbers,
  clearAllBlockedMtnNumbers,
} from "@/lib/mtn-verification";

export async function GET(request: NextRequest) {
  try {
    await requireAdmin();
    const { searchParams } = new URL(request.url);
    const page = Math.max(1, Number(searchParams.get("page") ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(searchParams.get("pageSize") ?? 20)));
    const q = searchParams.get("q")?.trim();
    const status = searchParams.get("status");
    const userId = searchParams.get("userId");
    const userIdsParam = searchParams.get("userIds");
    const filterUserIds = userIdsParam
      ? userIdsParam
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean)
      : userId
      ? [userId.trim()].filter(Boolean)
      : [];

    // User list mode: return users who have unverified/blocked numbers (with counts)
    if (searchParams.get("listUsers") === "true") {
      const statusWhere = status && status !== "ALL" ? { status } : {};
      const grouped = await prisma.blockedMtnNumber.groupBy({
        by: ["lastUserId", "firstUserId"],
        where: statusWhere,
        _count: { id: true },
      });

      const countMap = new Map<string, number>();
      for (const g of grouped) {
        const effectiveUserId = g.lastUserId || g.firstUserId;
        if (!effectiveUserId) continue;
        countMap.set(effectiveUserId, (countMap.get(effectiveUserId) ?? 0) + g._count.id);
      }

      if (countMap.size === 0) {
        return NextResponse.json({ data: [] });
      }

      const users = await prisma.user.findMany({
        where: { id: { in: Array.from(countMap.keys()) } },
        select: { id: true, name: true, email: true, phone: true },
      });

      const data = users
        .map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          phone: u.phone,
          count: countMap.get(u.id) ?? 0,
        }))
        .sort(
          (a, b) =>
            b.count - a.count ||
            (a.name || a.email || "").localeCompare(b.name || b.email || "")
        );

      return NextResponse.json({ data });
    }

    const where: Record<string, unknown> = {};
    if (status && status !== "ALL") {
      where.status = status;
    }
    if (q) {
      where.normalizedNumber = { contains: q };
    }
    if (filterUserIds.length > 0) {
      where.OR = [
        { lastUserId: { in: filterUserIds } },
        { AND: [{ lastUserId: null }, { firstUserId: { in: filterUserIds } }] },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.blockedMtnNumber.findMany({
        where,
        orderBy: { lastSeenAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.blockedMtnNumber.count({ where }),
    ]);

    // Fetch user details for lastUserId if present
    const userIds = Array.from(
      new Set(items.map((i) => i.lastUserId || i.firstUserId).filter(Boolean) as string[])
    );
    const users = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, name: true, email: true },
    });
    const userMap = new Map(users.map((u) => [u.id, u]));

    const enrichedItems = items.map((item) => {
      const user = (item.lastUserId && userMap.get(item.lastUserId)) ||
        (item.firstUserId && userMap.get(item.firstUserId)) || null;
      return {
        ...item,
        user,
      };
    });

    return NextResponse.json({
      data: enrichedItems,
      total,
      page,
      pageSize,
      pages: Math.ceil(total / pageSize),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const admin = await requireAdmin();
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    const clearAll = searchParams.get("all") === "true";

    if (clearAll) {
      const count = await clearAllBlockedMtnNumbers(admin.email);
      return NextResponse.json({ success: true, count, clearedAll: true });
    }

    if (id) {
      const count = await bulkRemoveBlockedMtnNumbers([id], admin.email);
      return NextResponse.json({ success: true, count: 1 });
    }

    const body = await request.json().catch(() => ({}));
    if (body.all === true) {
      const count = await clearAllBlockedMtnNumbers(admin.email);
      return NextResponse.json({ success: true, count, clearedAll: true });
    }

    if (Array.isArray(body.ids) && body.ids.length > 0) {
      const count = await bulkRemoveBlockedMtnNumbers(body.ids, admin.email);
      return NextResponse.json({ success: true, count });
    }

    return apiError(400, "Either 'all: true' or a list of 'ids' is required");
  } catch (err) {
    return handleRouteError(err);
  }
}

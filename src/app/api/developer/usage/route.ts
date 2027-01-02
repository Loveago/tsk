import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/api-helpers";

export async function GET() {
  try {
    const user = await requireUser();
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(now.getTime() - 7 * 86400000);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const windowStart = startOfMonth < startOfWeek ? startOfMonth : startOfWeek;

    const [
      reqAggRows,
      orderAggRows,
      userWebhooks,
      recentRequests,
      recentOrders,
      application,
      credentials,
    ] = await Promise.all([
      prisma.$queryRaw<
        Array<{
          requestsToday: bigint;
          requestsWeek: bigint;
          requestsMonth: bigint;
          successfulRequests: bigint;
          failedRequests: bigint;
        }>
      >`
        SELECT
          COUNT(*) FILTER (WHERE "createdAt" >= ${startOfToday}) AS "requestsToday",
          COUNT(*) FILTER (WHERE "createdAt" >= ${startOfWeek}) AS "requestsWeek",
          COUNT(*) FILTER (WHERE "createdAt" >= ${startOfMonth}) AS "requestsMonth",
          COUNT(*) FILTER (WHERE "success" = true) AS "successfulRequests",
          COUNT(*) FILTER (WHERE "success" = false) AS "failedRequests"
        FROM "ApiRequestLog"
        WHERE "userId" = ${user.id}
          AND "createdAt" >= ${windowStart}
      `,
      prisma.$queryRaw<
        Array<{
          ordersToday: bigint;
          ordersTotal: bigint;
          ordersCompleted: bigint;
          ordersFailed: bigint;
        }>
      >`
        SELECT
          COUNT(*) FILTER (WHERE "createdAt" >= ${startOfToday}) AS "ordersToday",
          COUNT(*) AS "ordersTotal",
          COUNT(*) FILTER (WHERE "status" = 'SUCCESS') AS "ordersCompleted",
          COUNT(*) FILTER (WHERE "status" = 'FAILED') AS "ordersFailed"
        FROM "Order"
        WHERE "userId" = ${user.id}
          AND "source" = 'API'
      `,
      prisma.apiWebhook.findMany({
        where: { userId: user.id },
        select: { id: true },
      }),
      prisma.apiRequestLog.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          endpoint: true,
          method: true,
          status: true,
          success: true,
          ip: true,
          responseTimeMs: true,
          requestId: true,
          createdAt: true,
        },
      }),
      prisma.order.findMany({
        where: { userId: user.id, source: "API" },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          id: true,
          phoneNumber: true,
          network: true,
          gbAmount: true,
          amount: true,
          status: true,
          externalReference: true,
          isSandbox: true,
          createdAt: true,
        },
      }),
      prisma.apiApplication.findUnique({
        where: { userId: user.id },
      }),
      prisma.apiCredential.findMany({
        where: { userId: user.id },
      }),
    ]);

    const webhookIds = userWebhooks.map((w) => w.id);
    const [webhookStats, recentWebhooks] = webhookIds.length
      ? await Promise.all([
          prisma.apiWebhookDelivery.groupBy({
            by: ["status"],
            where: { webhookId: { in: webhookIds }, createdAt: { gte: windowStart } },
            _count: { _all: true },
          }),
          prisma.apiWebhookDelivery.findMany({
            where: { webhookId: { in: webhookIds } },
            orderBy: { createdAt: "desc" },
            take: 10,
            select: {
              id: true,
              event: true,
              orderId: true,
              status: true,
              statusCode: true,
              responseTimeMs: true,
              attempt: true,
              error: true,
              createdAt: true,
            },
          }),
        ])
      : [[], []];

    const reqAgg = reqAggRows[0];
    const orderAgg = orderAggRows[0];

    let webhookSuccessCount = 0;
    let webhookFailedCount = 0;
    for (const row of webhookStats) {
      if (row.status === "SUCCESS") webhookSuccessCount = row._count._all;
      if (row.status === "FAILED") webhookFailedCount = row._count._all;
    }
    const totalWebhooks = webhookSuccessCount + webhookFailedCount;
    const webhookSuccessRate = totalWebhooks > 0 ? (webhookSuccessCount / totalWebhooks) * 100 : 100;

    const rateLimit = application?.rateLimitPerMin || 120;

    return NextResponse.json({
      success: true,
      apiStatus: application ? application.status : "NOT_APPLIED",
      rateLimit,
      metrics: {
        requestsToday: Number(reqAgg?.requestsToday ?? 0),
        requestsWeek: Number(reqAgg?.requestsWeek ?? 0),
        requestsMonth: Number(reqAgg?.requestsMonth ?? 0),
        successfulRequests: Number(reqAgg?.successfulRequests ?? 0),
        failedRequests: Number(reqAgg?.failedRequests ?? 0),
        ordersToday: Number(orderAgg?.ordersToday ?? 0),
        ordersTotal: Number(orderAgg?.ordersTotal ?? 0),
        ordersCompleted: Number(orderAgg?.ordersCompleted ?? 0),
        ordersFailed: Number(orderAgg?.ordersFailed ?? 0),
        webhookFailures: webhookFailedCount,
        webhookSuccessRate: Number(webhookSuccessRate.toFixed(1)),
      },
      recentRequests,
      recentOrders: recentOrders.map((o) => ({
        ...o,
        orderId: `API-${o.id}`,
        status: o.isSandbox
          ? o.status === "SUCCESS"
            ? "TEST_COMPLETED"
            : o.status
          : o.status === "SUCCESS"
          ? "COMPLETED"
          : o.status,
      })),
      recentWebhooks: recentWebhooks.map((w) => ({
        ...w,
        orderId: w.orderId ? `API-${w.orderId}` : null,
      })),
      credentialCount: credentials.length,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

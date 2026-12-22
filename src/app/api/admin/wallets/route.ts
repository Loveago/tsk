import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/auth";
import { handleRouteError, apiError } from "@/lib/api-helpers";

export async function GET(request: NextRequest) {
  try {
    await requireStaff();
    const { searchParams } = new URL(request.url);

    // 1. Live search suggestions (e.g., combobox or fast lookup)
    const search = searchParams.get("search")?.trim();
    if (search) {
      const suggestions = await prisma.user.findMany({
        where: {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { email: { contains: search, mode: "insensitive" } },
            { phone: { contains: search, mode: "insensitive" } },
          ],
        },
        take: 8,
        orderBy: { balance: "desc" },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          status: true,
          balance: true,
          overdraftEnabled: true,
        },
      });
      return NextResponse.json({ suggestions });
    }

    // 2. Single User Detail Mode: tracking a specific user's wallet & activities
    const userId = searchParams.get("userId")?.trim();
    if (userId) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          status: true,
          balance: true,
          overdraftEnabled: true,
          overdraftLimit: true,
          createdAt: true,
          lastLoginAt: true,
          pricingProfile: { select: { id: true, name: true, type: true } },
        },
      });

      if (!user) {
        return apiError(404, "User not found");
      }

      // Financial stats aggregation
      const [
        topupsAgg,
        debitsAgg,
        refundsAgg,
        walletOrdersAgg,
        storefrontOrdersAgg,
        successOrdersCount,
        failedOrdersCount,
      ] = await Promise.all([
        prisma.walletTransaction.aggregate({
          where: {
            userId,
            type: { in: ["TOPUP", "ADJUSTMENT", "SIGNUP_FEE"] },
            status: "APPROVED",
            amount: { gt: 0 },
          },
          _sum: { amount: true },
          _count: { _all: true },
        }),
        prisma.walletTransaction.aggregate({
          where: {
            userId,
            type: "DEBIT",
            status: "APPROVED",
          },
          _sum: { amount: true },
          _count: { _all: true },
        }),
        prisma.walletTransaction.aggregate({
          where: {
            userId,
            type: "REFUND",
            status: "APPROVED",
          },
          _sum: { amount: true },
          _count: { _all: true },
        }),
        prisma.order.aggregate({
          where: { userId, source: { not: "STOREFRONT" } },
          _sum: { amount: true },
          _count: { _all: true },
        }),
        prisma.order.aggregate({
          where: { userId, source: "STOREFRONT" },
          _sum: { amount: true },
          _count: { _all: true },
        }),
        prisma.order.count({
          where: { userId, status: "SUCCESS" },
        }),
        prisma.order.count({
          where: { userId, status: "FAILED" },
        }),
      ]);

      // Helper to compute delta for running balance
      const computeDelta = (type: string, amount: number, status: string): number => {
        if (status !== "APPROVED") return 0;
        switch (type) {
          case "TOPUP":
          case "REFUND":
            return Math.abs(amount);
          case "DEBIT":
          case "SIGNUP_FEE":
            return -Math.abs(amount);
          case "ADJUSTMENT":
            return amount;
          default:
            return 0;
        }
      };

      // Fetch all wallet transactions for this user oldest first to compute running balance
      const allUserTxs = await prisma.walletTransaction.findMany({
        where: { userId },
        orderBy: { createdAt: "asc" },
        include: {
          sendClaim: {
            select: {
              id: true,
              transactionReference: true,
              senderPhone: true,
              status: true,
            },
          },
        },
      });

      let sumDeltas = 0;
      for (const tx of allUserTxs) {
        sumDeltas += computeDelta(tx.type, tx.amount, tx.status);
      }
      const baseline = user.balance - sumDeltas;

      let running = baseline;
      const enrichedAllTxs = allUserTxs.map((tx) => {
        const balanceBefore = running;
        running += computeDelta(tx.type, tx.amount, tx.status);
        const balanceAfter = running;
        return {
          ...tx,
          balanceBefore: Math.round(balanceBefore * 100) / 100,
          balanceAfter: Math.round(balanceAfter * 100) / 100,
        };
      });

      // Pagination & filters for transactions
      const txPage = Math.max(1, Number(searchParams.get("txPage") ?? 1));
      const txPageSize = Math.min(100, Math.max(1, Number(searchParams.get("txPageSize") ?? 15)));
      const txType = searchParams.get("txType") || undefined;
      const txStatus = searchParams.get("txStatus") || undefined;
      const txPeriod = searchParams.get("txPeriod") || "all";
      const txStartDate = searchParams.get("txStartDate");
      const txEndDate = searchParams.get("txEndDate");
      const txQuery = searchParams.get("txQuery")?.trim().toLowerCase();

      // Period boundaries
      const now = new Date();
      let pStart: Date | null = null;
      let pEnd: Date | null = null;
      if (txPeriod === "today") {
        pStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
        pEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      } else if (txPeriod === "yesterday") {
        const y = new Date(now);
        y.setDate(y.getDate() - 1);
        pStart = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 0, 0, 0, 0);
        pEnd = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 23, 59, 59, 999);
      } else if (txPeriod === "7days") {
        pStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        pEnd = now;
      } else if (txPeriod === "month") {
        pStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
        pEnd = now;
      } else if (txPeriod === "custom" && txStartDate) {
        pStart = new Date(txStartDate);
        pEnd = txEndDate ? new Date(txEndDate) : new Date();
        if (txEndDate && txEndDate.length <= 10) {
          pEnd.setHours(23, 59, 59, 999);
        }
      }

      // Period starting and ending balance
      let periodStartingBalance = baseline;
      let periodEndingBalance = user.balance;

      if (pStart) {
        const prior = enrichedAllTxs.filter((t) => new Date(t.createdAt) < pStart!);
        if (prior.length > 0) {
          periodStartingBalance = prior[prior.length - 1].balanceAfter;
        }
      }
      if (pEnd) {
        const withinOrPrior = enrichedAllTxs.filter((t) => new Date(t.createdAt) <= pEnd!);
        if (withinOrPrior.length > 0) {
          periodEndingBalance = withinOrPrior[withinOrPrior.length - 1].balanceAfter;
        } else {
          periodEndingBalance = periodStartingBalance;
        }
      }

      // Filter transactions
      const periodTxs = enrichedAllTxs.filter((tx) => {
        const d = new Date(tx.createdAt);
        if (pStart && d < pStart) return false;
        if (pEnd && d > pEnd) return false;
        return true;
      });

      let periodCredits = 0;
      let periodDebits = 0;
      for (const tx of periodTxs) {
        if (tx.status !== "APPROVED") continue;
        const d = computeDelta(tx.type, tx.amount, tx.status);
        if (d > 0) periodCredits += d;
        else if (d < 0) periodDebits += Math.abs(d);
      }

      // Helper to extract order ID from transaction reference or note
      const extractOrderIdFromTx = (tx: { reference?: string | null; note?: string | null }): number | null => {
        if (tx.reference) {
          const refMatch = tx.reference.match(/(?:api_order:|order:|REF-ORDER-|order-)(\d+)/i);
          if (refMatch && refMatch[1]) {
            const id = parseInt(refMatch[1], 10);
            if (!isNaN(id) && id > 0) return id;
          }
        }
        if (tx.note) {
          const noteMatch = tx.note.match(/(?:API Order API-|Order\s*#)(\d+)/i);
          if (noteMatch && noteMatch[1]) {
            const id = parseInt(noteMatch[1], 10);
            if (!isNaN(id) && id > 0) return id;
          }
        }
        return null;
      };

      const extractPhoneFromNote = (note?: string | null): string | null => {
        if (!note) return null;
        const match = note.match(/(?:(?:\+?233)|0)[25]\d{8}/);
        return match ? match[0] : null;
      };

      // If search query is provided, find any orders for this user matching the phone number
      let matchingOrderIds: Set<number> | null = null;
      if (txQuery) {
        const matchedOrders = await prisma.order.findMany({
          where: {
            userId,
            phoneNumber: { contains: txQuery },
          },
          select: { id: true },
          take: 1000,
        });
        if (matchedOrders.length > 0) {
          matchingOrderIds = new Set(matchedOrders.map((o) => o.id));
        }
      }

      // Helper to classify transaction source/channel
      const classifyTxSource = (tx: {
        type: string;
        reference?: string | null;
        note?: string | null;
        sendClaim?: { id: string } | null;
      }): "SEND_CLAIM" | "CASHOUT" | "PAYSTACK" | "ORDER" | null => {
        const ref = tx.reference || "";
        const note = (tx.note || "").toLowerCase();
        if (tx.sendClaim || ref.startsWith("MOMO-CLAIM-") || note.includes("send & claim")) {
          return "SEND_CLAIM";
        }
        if (ref.startsWith("CASHOUT-") || note.includes("cash-out momo")) {
          return "CASHOUT";
        }
        if (ref.startsWith("PSK-") || note.includes("paystack")) {
          return "PAYSTACK";
        }
        if (
          tx.type === "DEBIT" &&
          (ref.startsWith("order:") || ref.startsWith("api_order:") || note.includes("order #") || note.includes("api order"))
        ) {
          return "ORDER";
        }
        return null;
      };

      // Filter by type, status, and search query
      const filteredTxs = [...periodTxs].reverse().filter((tx) => {
        if (txType) {
          if (txType === "SEND_CLAIM" || txType === "CASHOUT" || txType === "PAYSTACK") {
            if (classifyTxSource(tx) !== txType) return false;
          } else if (tx.type !== txType) {
            return false;
          }
        }
        if (txStatus && tx.status !== txStatus) return false;
        if (txQuery) {
          const matchNote = tx.note?.toLowerCase().includes(txQuery);
          const matchRef = tx.reference?.toLowerCase().includes(txQuery);
          const matchType = tx.type.toLowerCase().includes(txQuery);
          const matchAmount = String(tx.amount).includes(txQuery);
          const matchSender = tx.sendClaim?.senderPhone?.toLowerCase().includes(txQuery);
          const orderId = extractOrderIdFromTx(tx);
          const matchOrderPhone = orderId ? matchingOrderIds?.has(orderId) : false;
          if (!matchNote && !matchRef && !matchType && !matchAmount && !matchSender && !matchOrderPhone) return false;
        }
        return true;
      });

      const txTotal = filteredTxs.length;
      const paginatedTxs = filteredTxs.slice((txPage - 1) * txPageSize, txPage * txPageSize);

      // Collect order IDs to fetch recipient phone numbers in bulk
      const orderIdsToFetch = Array.from(
        new Set(
          paginatedTxs
            .map((tx) => extractOrderIdFromTx(tx))
            .filter((id): id is number => id !== null)
        )
      );

      const ordersMap = new Map<number, { phoneNumber: string; network: string; gbAmount: number; status: string }>();
      if (orderIdsToFetch.length > 0) {
        const foundOrders = await prisma.order.findMany({
          where: { id: { in: orderIdsToFetch } },
          select: { id: true, phoneNumber: true, network: true, gbAmount: true, status: true },
        });
        for (const fo of foundOrders) {
          ordersMap.set(fo.id, fo);
        }
      }

      const transactions = paginatedTxs.map((tx) => {
        const orderId = extractOrderIdFromTx(tx);
        const order = orderId ? ordersMap.get(orderId) : null;
        const recipientPhone =
          order?.phoneNumber ||
          extractPhoneFromNote(tx.note) ||
          (tx.sendClaim?.senderPhone ?? null);

        return {
          ...tx,
          source: classifyTxSource(tx),
          orderId: orderId ?? null,
          recipientPhone: recipientPhone ?? null,
          orderNetwork: order?.network ?? null,
          orderGbAmount: order?.gbAmount ?? null,
        };
      });

      // Pagination for orders activity, send & claim history, and momo cash-out history
      const orderPage = Math.max(1, Number(searchParams.get("orderPage") ?? 1));
      const orderPageSize = Math.min(50, Math.max(1, Number(searchParams.get("orderPageSize") ?? 10)));
      const claimPage = Math.max(1, Number(searchParams.get("claimPage") ?? 1));
      const claimPageSize = Math.min(50, Math.max(1, Number(searchParams.get("claimPageSize") ?? 15)));
      const cashoutPage = Math.max(1, Number(searchParams.get("cashoutPage") ?? 1));
      const cashoutPageSize = Math.min(50, Math.max(1, Number(searchParams.get("cashoutPageSize") ?? 15)));

      const [
        orders,
        orderTotal,
        sendClaims,
        sendClaimsTotal,
        sendClaimsApprovedAgg,
        cashouts,
        cashoutsTotal,
        cashoutsSettledAgg,
      ] = await Promise.all([
        prisma.order.findMany({
          where: { userId },
          orderBy: { createdAt: "desc" },
          skip: (orderPage - 1) * orderPageSize,
          take: orderPageSize,
          select: {
            id: true,
            network: true,
            gbAmount: true,
            amount: true,
            status: true,
            phoneNumber: true,
            createdAt: true,
            source: true,
            externalReference: true,
            batch: { select: { batchCode: true } },
          },
        }),
        prisma.order.count({ where: { userId } }),
        prisma.sendClaim.findMany({
          where: { userId },
          orderBy: { createdAt: "desc" },
          skip: (claimPage - 1) * claimPageSize,
          take: claimPageSize,
          select: {
            id: true,
            transactionReference: true,
            claimedAmount: true,
            network: true,
            senderPhone: true,
            status: true,
            rejectionReason: true,
            walletTransactionId: true,
            createdAt: true,
            processedAt: true,
          },
        }),
        prisma.sendClaim.count({ where: { userId } }),
        prisma.sendClaim.aggregate({
          where: { userId, status: "APPROVED" },
          _sum: { claimedAmount: true },
          _count: { _all: true },
        }),
        prisma.cashoutRequest.findMany({
          where: { userId },
          orderBy: { createdAt: "desc" },
          skip: (cashoutPage - 1) * cashoutPageSize,
          take: cashoutPageSize,
          select: {
            id: true,
            phone: true,
            amount: true,
            status: true,
            reportText: true,
            transactionReference: true,
            smsSender: true,
            walletTransactionId: true,
            pulledAt: true,
            reportedAt: true,
            settledAt: true,
            createdAt: true,
          },
        }),
        prisma.cashoutRequest.count({ where: { userId } }),
        prisma.cashoutRequest.aggregate({
          where: { userId, status: "SETTLED" },
          _sum: { amount: true },
          _count: { _all: true },
        }),
      ]);

      return NextResponse.json({
        user,
        stats: {
          totalTopups: topupsAgg._sum.amount ?? 0,
          totalTopupsCount: topupsAgg._count._all,
          totalDebits: debitsAgg._sum.amount ?? 0,
          totalDebitsCount: debitsAgg._count._all,
          totalRefunds: refundsAgg._sum.amount ?? 0,
          totalRefundsCount: refundsAgg._count._all,
          totalOrdersCount: walletOrdersAgg._count._all,
          totalOrderSpend: walletOrdersAgg._sum.amount ?? 0,
          storefrontOrdersCount: storefrontOrdersAgg._count._all,
          storefrontOrderSpend: storefrontOrdersAgg._sum.amount ?? 0,
          successOrdersCount,
          failedOrdersCount,
          sendClaimApprovedTotal: sendClaimsApprovedAgg._sum.claimedAmount ?? 0,
          sendClaimApprovedCount: sendClaimsApprovedAgg._count._all,
          sendClaimTotalCount: sendClaimsTotal,
          cashoutSettledTotal: cashoutsSettledAgg._sum.amount ?? 0,
          cashoutSettledCount: cashoutsSettledAgg._count._all,
          cashoutTotalCount: cashoutsTotal,
        },
        periodStats: {
          period: txPeriod,
          startingBalance: Math.round(periodStartingBalance * 100) / 100,
          endingBalance: Math.round(periodEndingBalance * 100) / 100,
          credits: Math.round(periodCredits * 100) / 100,
          debits: Math.round(periodDebits * 100) / 100,
          netChange: Math.round((periodCredits - periodDebits) * 100) / 100,
          count: periodTxs.length,
        },
        transactions: {
          items: transactions,
          total: txTotal,
          page: txPage,
          pageSize: txPageSize,
          pages: Math.ceil(txTotal / txPageSize),
        },
        orders: {
          items: orders,
          total: orderTotal,
          page: orderPage,
          pageSize: orderPageSize,
          pages: Math.ceil(orderTotal / orderPageSize),
        },
        sendClaims: {
          items: sendClaims,
          total: sendClaimsTotal,
          page: claimPage,
          pageSize: claimPageSize,
          pages: Math.ceil(sendClaimsTotal / claimPageSize),
        },
        cashouts: {
          items: cashouts,
          total: cashoutsTotal,
          page: cashoutPage,
          pageSize: cashoutPageSize,
          pages: Math.ceil(cashoutsTotal / cashoutPageSize),
        },
      });
    }

    // 3. Directory Mode: platform-wide overview & searchable users table
    const page = Math.max(1, Number(searchParams.get("page") ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(searchParams.get("pageSize") ?? 20)));
    const q = searchParams.get("q")?.trim();
    const balanceFilter = searchParams.get("balance");
    const overdraftFilter = searchParams.get("overdraft");
    const role = searchParams.get("role");

    const where: Prisma.UserWhereInput = {};
    if (role) where.role = role;
    if (balanceFilter === "positive") where.balance = { gt: 0 };
    else if (balanceFilter === "zero") where.balance = 0;
    else if (balanceFilter === "negative") where.balance = { lt: 0 };
    if (overdraftFilter === "enabled") where.overdraftEnabled = true;
    else if (overdraftFilter === "disabled") where.overdraftEnabled = false;

    if (q) {
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
      ];
    }

    const [systemBalanceAgg, activeWalletsCount, zeroBalanceCount, negativeBalanceCount, overdraftEnabledCount, users, total] =
      await Promise.all([
        prisma.user.aggregate({
          _sum: { balance: true },
        }),
        prisma.user.count({ where: { balance: { gt: 0 } } }),
        prisma.user.count({ where: { balance: 0 } }),
        prisma.user.count({ where: { balance: { lt: 0 } } }),
        prisma.user.count({ where: { overdraftEnabled: true } }),
        prisma.user.findMany({
          where,
          orderBy: { balance: "desc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            role: true,
            status: true,
            balance: true,
            overdraftEnabled: true,
            overdraftLimit: true,
            createdAt: true,
            lastLoginAt: true,
            _count: {
              select: {
                orders: true,
                walletTransactions: true,
              },
            },
          },
        }),
        prisma.user.count({ where }),
      ]);

    return NextResponse.json({
      overview: {
        totalPlatformBalance: systemBalanceAgg._sum.balance ?? 0,
        activeWalletsCount,
        zeroBalanceCount,
        negativeBalanceCount,
        overdraftEnabledCount,
      },
      users,
      total,
      page,
      pageSize,
      pages: Math.ceil(total / pageSize),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

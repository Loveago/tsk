import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/auth";
import { deliveryReportActionSchema, bulkDeliveryReportActionSchema } from "@/lib/validation";
import { changeOrderStatus } from "@/lib/orders";
import { recordAudit } from "@/lib/audit";
import { handleRouteError, apiError } from "@/lib/api-helpers";
import { deliveryReportCode } from "@/lib/types";

/** Timeline event types mirrored by the report UI (§13). */
const EVENT_FOR_ACTION: Record<string, string> = {
  START_INVESTIGATION: "INVESTIGATION_STARTED",
  KEEP_INVESTIGATING: "KEEP_INVESTIGATING",
  MARK_DELIVERED: "MARKED_DELIVERED",
  ADD_RESPONSE: "RESPONSE_ADDED",
  REJECT: "REJECTED",
  RESOLVE: "RESOLVED",
  RESOLVE_RESEND: "RESEND",
  RESOLVE_REFUND: "REFUND",
  MARK_UNDER_REVIEW: "MARKED_UNDER_REVIEW",
  RESOLVE_REFUNDED: "REFUNDED",
  RESOLVE_CONFIRM_SENT: "CONFIRM_SENT",
};

/** Admin "Not Received" reports queue (§33/§34). */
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
    const status = searchParams.get("status");
    const network = searchParams.get("network");
    const q = searchParams.get("q");
    const from = searchParams.get("from");
    const to = searchParams.get("to");

    const where: Record<string, unknown> = {};
    if (from || to) {
      const createdAt: Record<string, Date> = {};
      if (from) createdAt.gte = new Date(from);
      if (to) createdAt.lte = new Date(to);
      where.createdAt = createdAt;
    }
    if (status) {
      if (status === "CONFIRM_SENT" || status === "DELIVERED") {
        where.status = { in: ["CONFIRM_SENT", "DELIVERED"] };
      } else if (status === "UNDER_REVIEW" || status === "OPEN") {
        where.status = { in: ["UNDER_REVIEW", "OPEN", "INVESTIGATING"] };
      } else {
        where.status = status;
      }
    }
    if (network) where.order = { is: { network } };
    if (q) {
      const orderId = Number(q.replace(/^(?:TSK|CF)-/i, "")) - 10000;
      where.OR = [
        { order: { is: { phoneNumber: { contains: q } } } },
        { user: { is: { OR: [{ name: { contains: q } }, { email: { contains: q } }] } } },
        ...(Number.isFinite(orderId) && orderId > 0 ? [{ orderId }] : []),
      ];
    }

    const [data, total, byStatus] = await Promise.all([
      prisma.deliveryReport.findMany({
        where,
        orderBy: { createdAt: "desc" },
        ...(isAll ? {} : { skip: (page - 1) * pageSize, take: pageSize }),
        select: {
          id: true,
          seq: true,
          reason: true,
          message: true,
          status: true,
          adminNote: true,
          adminResponse: true,
          respondedAt: true,
          proofImageMime: true,
          proofImageUploadedAt: true,
          resolvedAt: true,
          createdAt: true,
          order: {
            select: {
              id: true,
              batchId: true,
              batch: { select: { batchCode: true } },
              phoneNumber: true,
              network: true,
              gbAmount: true,
              amount: true,
              status: true,
              createdAt: true,
              completedAt: true,
              failureReason: true,
              providerReference: true,
            },
          },
          user: { select: { id: true, name: true, email: true } },
        },
      }),
      prisma.deliveryReport.count({ where }),
      prisma.deliveryReport.groupBy({ by: ["status"], _count: { _all: true } }),
    ]);

    const stats: Record<string, number> = {};
    for (const row of byStatus) stats[row.status] = row._count._all;
    const confirmSentCombined = (stats["CONFIRM_SENT"] ?? 0) + (stats["DELIVERED"] ?? 0);
    stats["CONFIRM_SENT"] = confirmSentCombined;
    stats["DELIVERED"] = confirmSentCombined;

    // On-demand sync for open reports in the admin queue (only for genuinely dispatched Clickyfied orders when API routing is on)
    const syncableReports = data.filter((r) =>
      ["OPEN", "UNDER_REVIEW", "INVESTIGATING"].includes(r.status) &&
      Boolean(r.order?.providerReference?.startsWith("CLICKYFIED:") || r.order?.batch?.batchCode?.startsWith("CF-BATCH-"))
    );
    if (syncableReports.length > 0) {
      try {
        const { getProviderRoutingConfig, syncClickyfiedDeliveryReport } = await import("@/lib/provider-apis/router");
        const config = await getProviderRoutingConfig();
        if (config.enabled && config.clickyfied.enabled && config.clickyfied.notReceivedEnabled) {
          let anyChanged = false;
          await Promise.allSettled(
            syncableReports.slice(0, 10).map(async (rep: any) => {
              const res = await syncClickyfiedDeliveryReport(rep.id, "Admin Queue View Sync");
            if (res.changed) {
              anyChanged = true;
              const refreshed = await prisma.deliveryReport.findUnique({
                where: { id: rep.id },
                select: {
                  status: true,
                  adminNote: true,
                  adminResponse: true,
                  respondedAt: true,
                  proofImageMime: true,
                  proofImageUploadedAt: true,
                  resolvedAt: true,
                  order: { select: { status: true, failureReason: true } },
                },
              });
              if (refreshed) {
                rep.status = refreshed.status;
                rep.adminResponse = refreshed.adminResponse;
                rep.proofImageMime = refreshed.proofImageMime;
                rep.proofImageUploadedAt = refreshed.proofImageUploadedAt;
                rep.resolvedAt = refreshed.resolvedAt;
                if (refreshed.order) {
                  rep.order.status = refreshed.order.status;
                  rep.order.failureReason = refreshed.order.failureReason;
                }
              }
            }
          })
        );
          if (anyChanged) {
            const freshByStatus = await prisma.deliveryReport.groupBy({ by: ["status"], _count: { _all: true } });
            for (const k of Object.keys(stats)) delete stats[k];
            for (const row of freshByStatus) stats[row.status] = row._count._all;
          }
        }
      } catch {}
    }

    return NextResponse.json({
      data: data.map((r) => ({ ...r, code: deliveryReportCode(r.seq) })),
      stats,
      total,
      page,
      pageSize,
      pages: isAll ? 1 : Math.max(1, Math.ceil(total / pageSize)),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

/**
 * Admin report workflow (§9/§16/§20):
 *  - START_INVESTIGATION  → report OPEN → INVESTIGATING
 *  - KEEP_INVESTIGATING   → stays INVESTIGATING, adds a timeline event
 *  - MARK_DELIVERED       → report → DELIVERED (order stays SUCCESS — §17)
 *  - ADD_RESPONSE         → saves the administrative response visible to the user (§12)
 *  - RESOLVE              → report → RESOLVED
 *  - REJECT               → report → REJECTED, order untouched
 *  - RESOLVE_RESEND       → order FAILED → PROCESSING so it re-enters the export flow
 *  - RESOLVE_REFUND       → order FAILED → REFUNDED (override transition, forced)
 * Every action writes a report timeline event (§13) and an audit log entry (§20).
 */
export async function PATCH(request: NextRequest) {
  try {
    const actor = await requireStaff();
    const body = await request.json();

    // Bulk action on multiple reports
    if (Array.isArray(body.reportIds)) {
      const input = bulkDeliveryReportActionSchema.parse(body);
      const reports = await prisma.deliveryReport.findMany({
        where: { id: { in: input.reportIds } },
        include: { order: { select: { id: true, status: true } } },
      });

      const actorLabel = { id: actor.id, label: actor.email };
      let updatedCount = 0;
      const results: Array<{ id: string; status: string; ok: boolean }> = [];

      for (const report of reports) {
        try {
          const isClosed =
            report.status === "RESOLVED" ||
            report.status === "REJECTED" ||
            report.status === "REFUNDED" ||
            report.status === "CONFIRM_SENT";

          if (isClosed && input.action !== "ADD_RESPONSE" && input.action !== "MARK_UNDER_REVIEW") {
            continue;
          }

          let orderUpdated: string | null = null;
          const data: Record<string, unknown> = {};

          if (input.action === "START_INVESTIGATION") {
            data.status = "INVESTIGATING";
          } else if (input.action === "MARK_UNDER_REVIEW") {
            data.status = "UNDER_REVIEW";
            if (input.resolutionNote) data.adminNote = input.resolutionNote;
          } else if (input.action === "MARK_DELIVERED") {
            data.status = "DELIVERED";
          } else if (input.action === "ADD_RESPONSE") {
            if (input.adminResponse?.trim()) {
              data.adminResponse = input.adminResponse.trim();
              data.respondedAt = new Date();
              data.respondedBy = actor.email;
            }
          } else if (input.action === "RESOLVE") {
            data.status = "RESOLVED";
            data.resolvedAt = new Date();
            data.resolvedBy = actor.email;
            if (input.resolutionNote) data.adminNote = input.resolutionNote;
          } else if (input.action === "REJECT") {
            data.status = "REJECTED";
            data.resolvedAt = new Date();
            data.resolvedBy = actor.email;
            if (input.resolutionNote) data.adminNote = input.resolutionNote;
          } else if (input.action === "RESOLVE_RESEND") {
            if (report.order?.status === "FAILED") {
              await changeOrderStatus(
                report.orderId,
                "PROCESSING",
                `Report resolved: resend${input.resolutionNote ? ` — ${input.resolutionNote}` : ""}`,
                actorLabel
              );
              orderUpdated = "PROCESSING";
            }
            data.status = "RESOLVED";
            data.resolvedAt = new Date();
            data.resolvedBy = actor.email;
            if (input.resolutionNote) data.adminNote = input.resolutionNote;
          } else if (input.action === "RESOLVE_REFUND") {
            await changeOrderStatus(
              report.orderId,
              "FAILED",
              `Report resolved: refund${input.resolutionNote ? ` — ${input.resolutionNote}` : ""}`,
              actorLabel,
              { force: true }
            );
            orderUpdated = "FAILED";
            data.status = "RESOLVED";
            data.resolvedAt = new Date();
            data.resolvedBy = actor.email;
            if (input.resolutionNote) data.adminNote = input.resolutionNote;
          } else if (input.action === "RESOLVE_REFUNDED") {
            await changeOrderStatus(
              report.orderId,
              "REFUNDED",
              `Report closed as refunded${input.resolutionNote ? ` — ${input.resolutionNote}` : ""}`,
              actorLabel,
              { force: true }
            );
            orderUpdated = "REFUNDED";
            data.status = "REFUNDED";
            data.resolvedAt = new Date();
            data.resolvedBy = actor.email;
            if (input.resolutionNote) data.adminNote = input.resolutionNote;
          } else if (input.action === "RESOLVE_CONFIRM_SENT") {
            data.status = "CONFIRM_SENT";
            data.resolvedAt = new Date();
            data.resolvedBy = actor.email;
            if (input.resolutionNote) data.adminNote = input.resolutionNote;
          }

          if (input.adminResponse?.trim() && input.action !== "ADD_RESPONSE") {
            data.adminResponse = input.adminResponse.trim();
            data.respondedAt = new Date();
            data.respondedBy = actor.email;
          }

          await prisma.$transaction(async (tx) => {
            await tx.deliveryReport.update({
              where: { id: report.id },
              data,
            });
            await tx.deliveryReportEvent.create({
              data: {
                reportId: report.id,
                type: EVENT_FOR_ACTION[input.action] ?? input.action,
                message:
                  input.action === "ADD_RESPONSE"
                    ? "Administrative response added"
                    : input.resolutionNote || `Bulk action: ${input.action}`,
                actorLabel: actor.email,
              },
            });
          });

          // Dispatch feedback for each updated report in bulk
          try {
            const { dispatchNotReceivedFeedback } = await import("@/lib/webhooks");
            const targetStatus = String(data.status || report.status);
            const isConfirmSent = targetStatus === "CONFIRM_SENT" || targetStatus === "DELIVERED";
            const isResolved = targetStatus === "RESOLVED";
            const isRefunded = targetStatus === "REFUNDED";
            const isRejected = targetStatus === "REJECTED";

            if (isConfirmSent || isResolved || isRefunded || isRejected || input.action === "ADD_RESPONSE") {
              const mappedStatus = isConfirmSent
                ? "confirmed_sent"
                : isResolved
                ? "resolved"
                : isRefunded
                ? "refunded"
                : isRejected
                ? "cancelled"
                : "pending_resolution";

              const eventName = isConfirmSent
                ? "report.not_received.confirmed_sent"
                : "report.not_received.resolved";

              dispatchNotReceivedFeedback({
                reportId: report.id,
                eventName,
                status: mappedStatus,
                adminNotes: input.adminResponse || input.resolutionNote,
                resolutionDate: new Date(),
                actorLabel: actor.email,
              }).catch(() => {});
            }
          } catch {}

          updatedCount++;
          results.push({ id: report.id, status: String(data.status || report.status), ok: true });
        } catch (itemErr) {
          console.error(`Error in bulk report update for ${report.id}:`, itemErr);
          results.push({ id: report.id, status: report.status, ok: false });
        }
      }

      await recordAudit({
        userId: actor.id,
        actorLabel: actor.email,
        action: `delivery_report.bulk_${input.action.toLowerCase()}`,
        target: `delivery_reports:${input.reportIds.length}`,
        newValue: JSON.stringify({
          action: input.action,
          updatedCount,
          total: input.reportIds.length,
        }),
      });

      return NextResponse.json({
        ok: true,
        updatedCount,
        total: input.reportIds.length,
        results,
      });
    }

    // Single report action
    const input = deliveryReportActionSchema.parse(body);

    const report = await prisma.deliveryReport.findUnique({
      where: { id: input.reportId },
      include: { order: { select: { id: true, status: true } } },
    });
    if (!report) return apiError(404, "Report not found");

    const isClosed =
      report.status === "RESOLVED" ||
      report.status === "REJECTED" ||
      report.status === "REFUNDED" ||
      report.status === "CONFIRM_SENT";
    if (isClosed && input.action !== "ADD_RESPONSE") {
      return apiError(409, "This report has already been closed");
    }

    const actorLabel = { id: actor.id, label: actor.email };
    let orderUpdated: string | null = null;
    const data: Record<string, unknown> = {};

    if (input.action === "START_INVESTIGATION") {
      if (report.status !== "OPEN" && report.status !== "UNDER_REVIEW") {
        return apiError(409, "Only open or under-review reports can move to investigating");
      }
      data.status = "INVESTIGATING";
    } else if (input.action === "MARK_UNDER_REVIEW") {
      data.status = "UNDER_REVIEW";
      if (input.resolutionNote) data.adminNote = input.resolutionNote;
    } else if (input.action === "MARK_DELIVERED") {
      if (report.status === "DELIVERED") {
        return apiError(409, "This report is already marked as delivered");
      }
      data.status = "DELIVERED";
    } else if (input.action === "ADD_RESPONSE") {
      if (!input.adminResponse?.trim()) {
        return apiError(400, "Response text is required");
      }
      data.adminResponse = input.adminResponse.trim();
      data.respondedAt = new Date();
      data.respondedBy = actor.email;
      // A response on a closed report does not reopen it
    } else if (input.action === "RESOLVE") {
      data.status = "RESOLVED";
      data.resolvedAt = new Date();
      data.resolvedBy = actor.email;
      if (input.resolutionNote) data.adminNote = input.resolutionNote;
    } else if (input.action === "REJECT") {
      data.status = "REJECTED";
      data.resolvedAt = new Date();
      data.resolvedBy = actor.email;
      if (input.resolutionNote) data.adminNote = input.resolutionNote;
    } else if (input.action === "RESOLVE_RESEND") {
      if (report.order.status === "FAILED") {
        await changeOrderStatus(
          report.orderId,
          "PROCESSING",
          `Report resolved: resend${input.resolutionNote ? ` — ${input.resolutionNote}` : ""}`,
          actorLabel
        );
        orderUpdated = "PROCESSING";
      }
      data.status = "RESOLVED";
      data.resolvedAt = new Date();
      data.resolvedBy = actor.email;
      if (input.resolutionNote) data.adminNote = input.resolutionNote;
    } else if (input.action === "RESOLVE_REFUND") {
      await changeOrderStatus(
        report.orderId,
        "FAILED",
        `Report resolved: refund${input.resolutionNote ? ` — ${input.resolutionNote}` : ""}`,
        actorLabel,
        { force: true }
      );
      orderUpdated = "FAILED";
      data.status = "RESOLVED";
      data.resolvedAt = new Date();
      data.resolvedBy = actor.email;
      if (input.resolutionNote) data.adminNote = input.resolutionNote;
    } else if (input.action === "RESOLVE_REFUNDED") {
      // Close report as REFUNDED and mark order REFUNDED (refunds wallet for dashboard orders)
      await changeOrderStatus(
        report.orderId,
        "REFUNDED",
        `Report closed as refunded${input.resolutionNote ? ` — ${input.resolutionNote}` : ""}`,
        actorLabel,
        { force: true }
      );
      orderUpdated = "REFUNDED";
      data.status = "REFUNDED";
      data.resolvedAt = new Date();
      data.resolvedBy = actor.email;
      if (input.resolutionNote) data.adminNote = input.resolutionNote;
    } else if (input.action === "RESOLVE_CONFIRM_SENT") {
      // Close report confirming data was sent successfully
      data.status = "CONFIRM_SENT";
      data.resolvedAt = new Date();
      data.resolvedBy = actor.email;
      if (input.resolutionNote) data.adminNote = input.resolutionNote;
    }
    // KEEP_INVESTIGATING changes nothing structurally — only the timeline event below

    if (input.adminResponse?.trim() && input.action !== "ADD_RESPONSE") {
      data.adminResponse = input.adminResponse.trim();
      data.respondedAt = new Date();
      data.respondedBy = actor.email;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.deliveryReport.update({
        where: { id: report.id },
        data,
      });
      await tx.deliveryReportEvent.create({
        data: {
          reportId: report.id,
          type: EVENT_FOR_ACTION[input.action] ?? input.action,
          message:
            input.action === "ADD_RESPONSE"
              ? "Administrative response added"
              : input.resolutionNote || null,
          actorLabel: actor.email,
        },
      });
      return row;
    });

    // Dispatch real-time feedback and evidence to originating third-party site
    try {
      const { dispatchNotReceivedFeedback } = await import("@/lib/webhooks");
      const targetStatus = updated.status;
      const isConfirmSent = targetStatus === "CONFIRM_SENT" || targetStatus === "DELIVERED";
      const isResolved = targetStatus === "RESOLVED";
      const isRefunded = targetStatus === "REFUNDED";
      const isRejected = targetStatus === "REJECTED";

      if (isConfirmSent || isResolved || isRefunded || isRejected || input.action === "ADD_RESPONSE") {
        const mappedStatus = isConfirmSent
          ? "confirmed_sent"
          : isResolved
          ? "resolved"
          : isRefunded
          ? "refunded"
          : isRejected
          ? "cancelled"
          : "pending_resolution";

        const eventName = isConfirmSent
          ? "report.not_received.confirmed_sent"
          : "report.not_received.resolved";

        dispatchNotReceivedFeedback({
          reportId: report.id,
          eventName,
          status: mappedStatus,
          adminNotes: input.adminResponse || input.resolutionNote || updated.adminResponse || updated.adminNote,
          resolutionDate: updated.resolvedAt || new Date(),
          actorLabel: actor.email,
        }).catch((fbErr) => {
          console.error("Failed to dispatch not-received feedback from admin action:", fbErr);
        });
      }
    } catch (fbErr) {
      console.error("Failed to trigger not-received feedback from admin action:", fbErr);
    }

    await recordAudit({
      userId: actor.id,
      actorLabel: actor.email,
      action: `delivery_report.${input.action.toLowerCase()}`,
      target: `delivery_report:${report.id} (order:${report.orderId})`,
      previousValue: JSON.stringify({ status: report.status }),
      newValue: JSON.stringify({
        status: updated.status,
        orderUpdated,
        responseAdded: input.action === "ADD_RESPONSE" || undefined,
      }),
    });

    return NextResponse.json({ ok: true, report: updated, orderUpdated });
  } catch (err) {
    return handleRouteError(err);
  }
}
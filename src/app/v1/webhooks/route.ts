import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import {
  validateApiAuth,
  formatApiSuccess,
  formatApiError,
  logApiRequestEntry,
  ApiError,
} from "@/lib/developer-api";

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Request-ID",
      "Access-Control-Max-Age": "86400",
    },
  });
}

function formatV1Webhook(webhook: any) {
  return {
    id: webhook.id,
    name: webhook.name || null,
    credentialId: webhook.credentialId || null,
    url: webhook.url,
    events: webhook.events.split(",").map((e: string) => e.trim()),
    active: webhook.active,
    createdAt: webhook.createdAt.toISOString(),
    updatedAt: webhook.updatedAt.toISOString(),
    deliveries: (webhook.deliveries || []).map((d: any) => ({
      id: d.id,
      event: d.event,
      orderId: d.orderId ? `API-${d.orderId}` : null,
      status: d.status,
      statusCode: d.statusCode,
      attempt: d.attempt,
      maxAttempts: d.maxAttempts,
      responseTimeMs: d.responseTimeMs,
      error: d.error,
      deliveredAt: d.deliveredAt?.toISOString() || null,
      createdAt: d.createdAt.toISOString(),
    })),
  };
}

export async function GET(request: NextRequest) {
  const start = Date.now();
  const endpoint = "/v1/webhooks";
  let requestId = "req_initial";
  let authContext: any = null;

  try {
    authContext = await validateApiAuth(request, { requiredScope: "webhooks:read" });
    requestId = authContext.requestId;

    const webhooks = await prisma.apiWebhook.findMany({
      where: { userId: authContext.userId },
      orderBy: { createdAt: "asc" },
      include: {
        deliveries: {
          orderBy: { createdAt: "desc" },
          take: 20,
        },
      },
    });

    const formatted = webhooks.map(formatV1Webhook);
    const primary =
      formatted.find((w) => w.credentialId === authContext.credentialId) ||
      formatted[0] ||
      null;

    const data = primary
      ? {
          ...primary,
          webhooks: formatted,
        }
      : { webhooks: [] };

    await logApiRequestEntry({
      userId: authContext.userId,
      credentialId: authContext.credentialId,
      endpoint,
      method: "GET",
      status: 200,
      success: true,
      ip: authContext.clientIp,
      userAgent: authContext.userAgent,
      environment: authContext.environment,
      responseTimeMs: Date.now() - start,
      requestId,
    });

    return formatApiSuccess(data, requestId, 200, authContext.rateLimit);
  } catch (err: any) {
    const status = err instanceof ApiError ? err.status : 500;
    const code = err instanceof ApiError ? err.code : "SERVER_ERROR";
    const message = err.message || "An unexpected error occurred";

    await logApiRequestEntry({
      userId: authContext?.userId,
      credentialId: authContext?.credentialId,
      endpoint,
      method: "GET",
      status,
      success: false,
      ip: authContext?.clientIp,
      userAgent: authContext?.userAgent,
      environment: authContext?.environment,
      errorCode: code,
      responseTimeMs: Date.now() - start,
      requestId,
    });

    return formatApiError(code, message, status, requestId, err.rateLimitInfo);
  }
}

export async function POST(request: NextRequest) {
  const start = Date.now();
  const endpoint = "/v1/webhooks";
  let requestId = "req_initial";
  let authContext: any = null;

  try {
    authContext = await validateApiAuth(request, { requiredScope: "webhooks:manage" });
    requestId = authContext.requestId;

    let body: any = {};
    try {
      body = await request.json();
    } catch {
      throw new ApiError("INVALID_REQUEST", "Request body must be valid JSON", 400);
    }

    const rawUrl = String(body.url || "").trim();
    if (!rawUrl || (!rawUrl.startsWith("http://") && !rawUrl.startsWith("https://"))) {
      throw new ApiError("INVALID_REQUEST", "A valid http:// or https:// webhook URL is required", 400);
    }

    const eventsList = Array.isArray(body.events)
      ? body.events.join(",")
      : "order.created,order.processing,order.completed,order.failed,order.cancelled";

    const active = body.active !== undefined ? Boolean(body.active) : true;
    const rotateSecret = Boolean(body.rotateSecret);
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 60) || null : undefined;
    const requestedId = typeof body.id === "string" ? body.id.trim() : null;
    const scopeToKey = Boolean(body.scopeToKey);
    const requestedCredId =
      body.credentialId === null
        ? null
        : typeof body.credentialId === "string" && body.credentialId.trim()
        ? body.credentialId.trim()
        : scopeToKey
        ? authContext.credentialId
        : undefined;

    if (requestedCredId) {
      const cred = await prisma.apiCredential.findFirst({
        where: { id: requestedCredId, userId: authContext.userId },
        select: { id: true },
      });
      if (!cred) {
        throw new ApiError("INVALID_REQUEST", "Specified credentialId was not found on your account", 400);
      }
    }

    let webhook: any = null;
    if (requestedId) {
      webhook = await prisma.apiWebhook.findFirst({
        where: { id: requestedId, userId: authContext.userId },
      });
      if (!webhook) {
        throw new ApiError("INVALID_REQUEST", "Webhook not found", 404);
      }
    } else if (!body.createNew) {
      webhook = await prisma.apiWebhook.findFirst({
        where: {
          userId: authContext.userId,
          ...(requestedCredId !== undefined ? { credentialId: requestedCredId } : { url: rawUrl }),
        },
      });
    }

    let newSecret: string | null = null;
    if (!webhook || rotateSecret) {
      newSecret = `whsec_${randomBytes(24).toString("hex")}`;
    }

    if (webhook) {
      webhook = await prisma.apiWebhook.update({
        where: { id: webhook.id },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(requestedCredId !== undefined ? { credentialId: requestedCredId } : {}),
          url: rawUrl,
          events: eventsList,
          active,
          ...(newSecret ? { secret: newSecret } : {}),
        },
      });
    } else {
      const count = await prisma.apiWebhook.count({ where: { userId: authContext.userId } });
      if (count >= 10) {
        throw new ApiError("INVALID_REQUEST", "Maximum of 10 webhooks per account reached", 400);
      }
      webhook = await prisma.apiWebhook.create({
        data: {
          userId: authContext.userId,
          name: name ?? null,
          credentialId: requestedCredId ?? null,
          url: rawUrl,
          events: eventsList,
          active,
          secret: newSecret!,
        },
      });
    }

    await logApiRequestEntry({
      userId: authContext.userId,
      credentialId: authContext.credentialId,
      endpoint,
      method: "POST",
      status: 200,
      success: true,
      ip: authContext.clientIp,
      userAgent: authContext.userAgent,
      environment: authContext.environment,
      responseTimeMs: Date.now() - start,
      requestId,
    });

    return formatApiSuccess(
      {
        id: webhook.id,
        name: webhook.name || null,
        credentialId: webhook.credentialId || null,
        url: webhook.url,
        events: webhook.events.split(",").map((e: string) => e.trim()),
        active: webhook.active,
        // Only return secret if newly generated or rotated
        ...(newSecret ? { secret: newSecret } : {}),
        message: newSecret
          ? "Webhook secret generated. Store this secret securely — it is used to verify HMAC SHA-256 signatures."
          : "Webhook updated successfully.",
      },
      requestId,
      200,
      authContext.rateLimit
    );
  } catch (err: any) {
    const status = err instanceof ApiError ? err.status : 500;
    const code = err instanceof ApiError ? err.code : "SERVER_ERROR";
    const message = err.message || "An unexpected error occurred";

    await logApiRequestEntry({
      userId: authContext?.userId,
      credentialId: authContext?.credentialId,
      endpoint,
      method: "POST",
      status,
      success: false,
      ip: authContext?.clientIp,
      userAgent: authContext?.userAgent,
      environment: authContext?.environment,
      errorCode: code,
      responseTimeMs: Date.now() - start,
      requestId,
    });

    return formatApiError(code, message, status, requestId, err.rateLimitInfo);
  }
}

export async function DELETE(request: NextRequest) {
  const start = Date.now();
  const endpoint = "/v1/webhooks";
  let requestId = "req_initial";
  let authContext: any = null;

  try {
    authContext = await validateApiAuth(request, { requiredScope: "webhooks:manage" });
    requestId = authContext.requestId;

    const { searchParams } = new URL(request.url);
    let id = searchParams.get("id")?.trim() || "";
    if (!id) {
      const body = await request.json().catch(() => ({}));
      id = typeof body?.id === "string" ? body.id.trim() : "";
    }
    if (!id) {
      throw new ApiError("INVALID_REQUEST", "Webhook id is required (?id=... or JSON { id })", 400);
    }

    const existing = await prisma.apiWebhook.findFirst({
      where: { id, userId: authContext.userId },
    });
    if (!existing) {
      throw new ApiError("INVALID_REQUEST", "Webhook not found", 404);
    }

    await prisma.apiWebhook.delete({ where: { id: existing.id } });

    await logApiRequestEntry({
      userId: authContext.userId,
      credentialId: authContext.credentialId,
      endpoint,
      method: "DELETE",
      status: 200,
      success: true,
      ip: authContext.clientIp,
      userAgent: authContext.userAgent,
      environment: authContext.environment,
      responseTimeMs: Date.now() - start,
      requestId,
    });

    return formatApiSuccess({ deleted: true, id: existing.id }, requestId, 200, authContext.rateLimit);
  } catch (err: any) {
    const status = err instanceof ApiError ? err.status : 500;
    const code = err instanceof ApiError ? err.code : "SERVER_ERROR";
    const message = err.message || "An unexpected error occurred";

    await logApiRequestEntry({
      userId: authContext?.userId,
      credentialId: authContext?.credentialId,
      endpoint,
      method: "DELETE",
      status,
      success: false,
      ip: authContext?.clientIp,
      userAgent: authContext?.userAgent,
      environment: authContext?.environment,
      errorCode: code,
      responseTimeMs: Date.now() - start,
      requestId,
    });

    return formatApiError(code, message, status, requestId, err.rateLimitInfo);
  }
}

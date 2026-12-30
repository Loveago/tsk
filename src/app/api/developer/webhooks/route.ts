import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { handleRouteError, apiError } from "@/lib/api-helpers";
import { recordAudit } from "@/lib/audit";
import { z } from "zod";

const MAX_WEBHOOKS_PER_USER = 10;

const webhookUpdateSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().max(60).optional().nullable(),
  credentialId: z.string().optional().nullable(),
  url: z
    .string()
    .trim()
    .url("Enter a valid webhook URL (must start with http:// or https://)")
    .refine(
      (val) => /^https?:\/\//i.test(val),
      "Webhook URL must start with http:// or https://"
    ),
  events: z.array(z.string()).min(1, "Select at least one event"),
  active: z.boolean().default(true),
  rotateSecret: z.boolean().optional(),
  secret: z
    .string()
    .trim()
    .regex(/^whsec_[a-f0-9]{32,96}$/i, "Invalid webhook secret format")
    .optional(),
});

function formatWebhookRow(w: any) {
  return {
    id: w.id,
    name: w.name || null,
    credentialId: w.credentialId || null,
    credential: w.credential || null,
    url: w.url,
    events: w.events.split(",").map((e: string) => e.trim()),
    active: w.active,
    secretMasked: w.secret ? `${w.secret.slice(0, 8)}••••••••` : null,
    createdAt: w.createdAt,
    updatedAt: w.updatedAt,
    deliveries: (w.deliveries || []).map((d: any) => ({
      ...d,
      orderId: d.orderId ? `API-${d.orderId}` : null,
    })),
  };
}

export async function GET() {
  try {
    const user = await requireUser();
    const webhooks = await prisma.apiWebhook.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "asc" },
      include: {
        credential: {
          select: { id: true, name: true, keyPrefix: true, environment: true },
        },
        deliveries: {
          orderBy: { createdAt: "desc" },
          take: 20,
        },
      },
    });

    const formatted = webhooks.map(formatWebhookRow);

    return NextResponse.json({
      webhooks: formatted,
      webhook: formatted[0] ?? null,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await requireUser();
    const body = await request.json();
    const input = webhookUpdateSchema.parse(body);

    const credId = input.credentialId?.trim() || null;
    if (credId) {
      const cred = await prisma.apiCredential.findFirst({
        where: { id: credId, userId: user.id },
        select: { id: true },
      });
      if (!cred) {
        return apiError(400, "Selected API key was not found on your account.");
      }
    }

    let webhook: any = null;
    if (input.id) {
      webhook = await prisma.apiWebhook.findFirst({
        where: { id: input.id, userId: user.id },
      });
      if (!webhook) {
        return apiError(404, "Webhook not found.");
      }
    }

    let newSecret: string | null = null;
    if (!webhook) {
      newSecret = input.secret || `whsec_${randomBytes(24).toString("hex")}`;
    } else if (input.rotateSecret) {
      newSecret = `whsec_${randomBytes(24).toString("hex")}`;
    }

    if (webhook) {
      webhook = await prisma.apiWebhook.update({
        where: { id: webhook.id },
        data: {
          name: input.name !== undefined ? (input.name?.trim() || null) : webhook.name,
          credentialId: input.credentialId !== undefined ? credId : webhook.credentialId,
          url: input.url,
          events: input.events.join(","),
          active: input.active,
          ...(newSecret ? { secret: newSecret } : {}),
        },
        include: {
          credential: {
            select: { id: true, name: true, keyPrefix: true, environment: true },
          },
        },
      });
    } else {
      const existingCount = await prisma.apiWebhook.count({
        where: { userId: user.id },
      });
      if (existingCount >= MAX_WEBHOOKS_PER_USER) {
        return apiError(400, `Maximum of ${MAX_WEBHOOKS_PER_USER} webhooks per account reached.`);
      }

      webhook = await prisma.apiWebhook.create({
        data: {
          userId: user.id,
          name: input.name?.trim() || null,
          credentialId: credId,
          url: input.url,
          events: input.events.join(","),
          active: input.active,
          secret: newSecret!,
        },
        include: {
          credential: {
            select: { id: true, name: true, keyPrefix: true, environment: true },
          },
        },
      });
    }

    await recordAudit({
      userId: user.id,
      actorLabel: user.email,
      action: "webhook.configure",
      target: `webhook:${webhook.id}`,
      newValue: JSON.stringify({
        name: webhook.name,
        credentialId: webhook.credentialId,
        url: input.url,
        active: input.active,
        rotatedSecret: !!newSecret,
      }),
    });

    return NextResponse.json({
      success: true,
      webhook: formatWebhookRow(webhook),
      newSecret: newSecret || undefined,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await requireUser();
    const { searchParams } = new URL(request.url);
    let id = searchParams.get("id")?.trim() || "";
    if (!id) {
      const body = await request.json().catch(() => ({}));
      id = typeof body?.id === "string" ? body.id.trim() : "";
    }
    if (!id) {
      return apiError(400, "Webhook id is required");
    }

    const existing = await prisma.apiWebhook.findFirst({
      where: { id, userId: user.id },
    });
    if (!existing) {
      return apiError(404, "Webhook not found");
    }

    await prisma.apiWebhook.delete({ where: { id: existing.id } });

    await recordAudit({
      userId: user.id,
      actorLabel: user.email,
      action: "webhook.delete",
      target: `webhook:${existing.id}`,
      previousValue: JSON.stringify({ name: existing.name, url: existing.url }),
    });

    return NextResponse.json({ success: true });
  } catch (err) {
    return handleRouteError(err);
  }
}

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/api-helpers";
import {
  getTelegramSettings,
  getTelegramWebhookUrl,
  maskTelegramToken,
  saveTelegramSettings,
} from "@/lib/telegram";

export async function GET() {
  try {
    await requireAdmin();
    const s = await getTelegramSettings();
    return NextResponse.json({
      settings: {
        ...s,
        botToken: maskTelegramToken(s.botToken),
        hasBotToken: Boolean(s.botToken),
      },
      webhookUrl: getTelegramWebhookUrl(),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireAdmin();
    const body = await request.json();
    const s = await saveTelegramSettings({
      enabled: typeof body?.enabled === "boolean" ? body.enabled : undefined,
      botToken: typeof body?.botToken === "string" ? body.botToken : undefined,
      botUsername: typeof body?.botUsername === "string" ? body.botUsername : undefined,
      feePercent:
        body?.feePercent !== undefined && body?.feePercent !== ""
          ? Number(body.feePercent)
          : undefined,
      welcomeText: typeof body?.welcomeText === "string" ? body.welcomeText : undefined,
      ownerUserId: typeof body?.ownerUserId === "string" ? body.ownerUserId : undefined,
      showMtn: typeof body?.showMtn === "boolean" ? body.showMtn : undefined,
      showTelecel: typeof body?.showTelecel === "boolean" ? body.showTelecel : undefined,
      showAirteltigo:
        typeof body?.showAirteltigo === "boolean" ? body.showAirteltigo : undefined,
      showAirteltigoBigtime:
        typeof body?.showAirteltigoBigtime === "boolean"
          ? body.showAirteltigoBigtime
          : undefined,
    });
    return NextResponse.json({
      settings: {
        ...s,
        botToken: maskTelegramToken(s.botToken),
        hasBotToken: Boolean(s.botToken),
      },
      webhookUrl: getTelegramWebhookUrl(),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

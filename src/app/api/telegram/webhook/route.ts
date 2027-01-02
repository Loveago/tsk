import { NextRequest, NextResponse } from "next/server";
import { getTelegramSettings, handleTelegramUpdate } from "@/lib/telegram";

export const dynamic = "force-dynamic";

/**
 * Public Telegram Bot webhook endpoint:
 * https://tsk05.net/api/telegram/webhook
 *
 * Protected by X-Telegram-Bot-Api-Secret-Token header set via setWebhook.
 */
export async function POST(request: NextRequest) {
  try {
    const settings = await getTelegramSettings();
    const headerSecret = request.headers.get("x-telegram-bot-api-secret-token") || "";
    if (settings.webhookSecret && headerSecret !== settings.webhookSecret) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    const update = await request.json().catch(() => null);
    if (!update) {
      return NextResponse.json({ ok: true });
    }

    await handleTelegramUpdate(update);
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    console.error("[Telegram Webhook Error]", err?.message || err);
    // Always return 200 to Telegram so it doesn't endlessly retry bad updates
    return NextResponse.json({ ok: true });
  }
}

import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/api-helpers";
import { registerTelegramWebhook } from "@/lib/telegram";

export async function POST() {
  try {
    await requireAdmin();
    const result = await registerTelegramWebhook();
    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Failed to register Telegram webhook" },
      { status: 400 }
    );
  }
}

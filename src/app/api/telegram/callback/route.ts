import { NextRequest, NextResponse } from "next/server";
import {
  getTelegramDeepLink,
  getTelegramSettings,
  isTelegramReference,
  verifyAndSettleTelegramOrder,
} from "@/lib/telegram";

export const dynamic = "force-dynamic";

/**
 * Paystack callback URL for Telegram bot orders:
 * https://tsk05.net/api/telegram/callback?ref=TG-XXXXXX
 *
 * Verifies & settles the order idempotently, then redirects the customer
 * right back into the Telegram bot via deep link.
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const ref = (url.searchParams.get("ref") || url.searchParams.get("reference") || "").trim();
  const settings = await getTelegramSettings();

  if (isTelegramReference(ref)) {
    await verifyAndSettleTelegramOrder(ref).catch((err) => {
      console.error("[Telegram Callback] Settlement error:", err?.message || err);
    });
  }

  const deepLink = getTelegramDeepLink(
    settings.botUsername,
    isTelegramReference(ref) ? `paid_${ref}` : undefined
  );
  return NextResponse.redirect(deepLink, 302);
}

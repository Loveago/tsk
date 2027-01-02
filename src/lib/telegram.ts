import crypto from "crypto";
import { prisma } from "./prisma";
import { initializeTransaction, verifyTransaction, PAYSTACK_CURRENCY } from "./paystack";
import { normalizeGhanaPhoneNumber, isValidGhanaPhoneNumber } from "./phone-utils";
import {
  isMtnNumberAccepted,
  isMtnVerificationEnabled,
  recordUnverifiedMtnNumber,
} from "./mtn-verification";
import { isPhoneNumberBlocked } from "./blocked-numbers";

export type TelegramNetworkCode =
  | "MTN"
  | "TELECEL"
  | "AIRTELTIGO"
  | "AIRTELTIGO_BIGTIME";

export const TELEGRAM_NETWORK_META: Record<
  TelegramNetworkCode,
  { label: string; emoji: string; settingKey: keyof Pick<TelegramSettings, "showMtn" | "showTelecel" | "showAirteltigo" | "showAirteltigoBigtime"> }
> = {
  MTN: { label: "MTN", emoji: "🟡", settingKey: "showMtn" },
  TELECEL: { label: "Telecel (Vodafone)", emoji: "🔴", settingKey: "showTelecel" },
  AIRTELTIGO: { label: "AirtelTigo", emoji: "🔵", settingKey: "showAirteltigo" },
  AIRTELTIGO_BIGTIME: { label: "AT Big Time", emoji: "🔷", settingKey: "showAirteltigoBigtime" },
};

const SETTING_KEYS = {
  enabled: "telegram_enabled",
  botToken: "telegram_bot_token",
  botUsername: "telegram_bot_username",
  webhookSecret: "telegram_webhook_secret",
  feePercent: "telegram_paystack_fee_percent",
  welcomeText: "telegram_welcome_text",
  ownerUserId: "telegram_owner_user_id",
  showMtn: "telegram_show_mtn",
  showTelecel: "telegram_show_telecel",
  showAirteltigo: "telegram_show_airteltigo",
  showAirteltigoBigtime: "telegram_show_airteltigo_bigtime",
};

const TELEGRAM_CALLBACK_URL = "https://tsk05.net/api/telegram/callback";
const TELEGRAM_WEBHOOK_URL = "https://tsk05.net/api/telegram/webhook";
const SESSION_TTL_MS = 15 * 60 * 1000;
const PAGE_SIZE = 8;

export interface TelegramSettings {
  enabled: boolean;
  botToken: string;
  botUsername: string;
  webhookSecret: string;
  feePercent: number;
  welcomeText: string;
  ownerUserId: string;
  showMtn: boolean;
  showTelecel: boolean;
  showAirteltigo: boolean;
  showAirteltigoBigtime: boolean;
}

export async function getTelegramSettings(): Promise<TelegramSettings> {
  const rows = await prisma.systemSetting.findMany({
    where: { key: { in: Object.values(SETTING_KEYS) } },
  });
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const rawFee = Number(map.get(SETTING_KEYS.feePercent));

  const boolOrDefault = (key: string, fallback: boolean) => {
    const val = map.get(key);
    if (val === undefined) return fallback;
    return val === "true";
  };

  return {
    enabled: map.get(SETTING_KEYS.enabled) === "true",
    botToken: (map.get(SETTING_KEYS.botToken) || process.env.TELEGRAM_BOT_TOKEN || "").trim(),
    botUsername: (
      map.get(SETTING_KEYS.botUsername) ||
      process.env.TELEGRAM_BOT_USERNAME ||
      ""
    )
      .trim()
      .replace(/^@/, ""),
    webhookSecret: (
      map.get(SETTING_KEYS.webhookSecret) ||
      process.env.TELEGRAM_WEBHOOK_SECRET ||
      ""
    ).trim(),
    feePercent: Number.isFinite(rawFee) && rawFee >= 0 ? rawFee : 1.95,
    welcomeText:
      (map.get(SETTING_KEYS.welcomeText) || "").trim() ||
      "Welcome to Tskconnect! Choose a network below to buy a data bundle, or track an existing order.",
    ownerUserId: (map.get(SETTING_KEYS.ownerUserId) || "").trim(),
    showMtn: boolOrDefault(SETTING_KEYS.showMtn, true),
    showTelecel: boolOrDefault(SETTING_KEYS.showTelecel, true),
    showAirteltigo: boolOrDefault(SETTING_KEYS.showAirteltigo, true),
    showAirteltigoBigtime: boolOrDefault(SETTING_KEYS.showAirteltigoBigtime, true),
  };
}

export async function saveTelegramSettings(
  input: Partial<TelegramSettings>
): Promise<TelegramSettings> {
  const current = await getTelegramSettings();
  const updates: Array<{ key: string; value: string }> = [];

  if (input.enabled !== undefined) {
    updates.push({ key: SETTING_KEYS.enabled, value: input.enabled ? "true" : "false" });
  }
  if (input.botToken !== undefined) {
    const tok = input.botToken.trim();
    // Ignore masked token strings sent back unchanged from UI
    if (tok && !tok.includes("••••")) {
      updates.push({ key: SETTING_KEYS.botToken, value: tok });
    } else if (tok === "") {
      updates.push({ key: SETTING_KEYS.botToken, value: "" });
    }
  }
  if (input.botUsername !== undefined) {
    updates.push({
      key: SETTING_KEYS.botUsername,
      value: input.botUsername.trim().replace(/^@/, ""),
    });
  }
  if (input.webhookSecret !== undefined) {
    updates.push({ key: SETTING_KEYS.webhookSecret, value: input.webhookSecret.trim() });
  } else if (!current.webhookSecret) {
    updates.push({
      key: SETTING_KEYS.webhookSecret,
      value: crypto.randomBytes(24).toString("hex"),
    });
  }
  if (input.feePercent !== undefined) {
    const clean = Math.max(0, Math.min(25, Number(input.feePercent) || 0));
    updates.push({ key: SETTING_KEYS.feePercent, value: String(clean) });
  }
  if (input.welcomeText !== undefined) {
    updates.push({
      key: SETTING_KEYS.welcomeText,
      value:
        input.welcomeText.trim() ||
        "Welcome to Tskconnect! Choose a network below to buy a data bundle, or track an existing order.",
    });
  }
  if (input.ownerUserId !== undefined) {
    updates.push({ key: SETTING_KEYS.ownerUserId, value: input.ownerUserId.trim() });
  }
  if (input.showMtn !== undefined) {
    updates.push({ key: SETTING_KEYS.showMtn, value: input.showMtn ? "true" : "false" });
  }
  if (input.showTelecel !== undefined) {
    updates.push({ key: SETTING_KEYS.showTelecel, value: input.showTelecel ? "true" : "false" });
  }
  if (input.showAirteltigo !== undefined) {
    updates.push({
      key: SETTING_KEYS.showAirteltigo,
      value: input.showAirteltigo ? "true" : "false",
    });
  }
  if (input.showAirteltigoBigtime !== undefined) {
    updates.push({
      key: SETTING_KEYS.showAirteltigoBigtime,
      value: input.showAirteltigoBigtime ? "true" : "false",
    });
  }

  for (const u of updates) {
    await prisma.systemSetting.upsert({
      where: { key: u.key },
      create: u,
      update: { value: u.value },
    });
  }

  return getTelegramSettings();
}

export function maskTelegramToken(token: string): string {
  if (!token) return "";
  if (token.length <= 12) return "••••";
  return `${token.slice(0, 6)}••••${token.slice(-4)}`;
}

export function calculateTelegramTotal(
  baseAmountGHS: number,
  feePercent: number
): { amountGHS: number; feeGHS: number; totalGHS: number; totalPesewas: number } {
  const amountGHS = Math.round(baseAmountGHS * 100) / 100;
  if (feePercent <= 0) {
    return {
      amountGHS,
      feeGHS: 0,
      totalGHS: amountGHS,
      totalPesewas: Math.round(amountGHS * 100),
    };
  }
  const rawTotal = amountGHS * (1 + feePercent / 100);
  const totalGHS = Math.ceil(rawTotal * 20 - 1e-9) / 20;
  const feeGHS = Math.round((totalGHS - amountGHS) * 100) / 100;
  return {
    amountGHS,
    feeGHS,
    totalGHS,
    totalPesewas: Math.round(totalGHS * 100),
  };
}

export function generateTelegramReference(): string {
  return `TG-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

export function isTelegramReference(ref: string | null | undefined): boolean {
  return typeof ref === "string" && ref.toUpperCase().startsWith("TG-");
}

export function getTelegramWebhookUrl(): string {
  return TELEGRAM_WEBHOOK_URL;
}

export function getTelegramCallbackUrl(ref: string): string {
  return `${TELEGRAM_CALLBACK_URL}?ref=${encodeURIComponent(ref)}`;
}

export function getTelegramDeepLink(botUsername: string, startParam?: string): string {
  const clean = botUsername.trim().replace(/^@/, "");
  if (!clean) return "https://tsk05.net";
  return startParam
    ? `https://t.me/${clean}?start=${encodeURIComponent(startParam)}`
    : `https://t.me/${clean}`;
}

// ---------------------------------------------------------------------------
// Telegram Bot API Client
// ---------------------------------------------------------------------------

type InlineButton = { text: string; callback_data?: string; url?: string };
type InlineKeyboardMarkup = { inline_keyboard: InlineButton[][] };

async function telegramApi(
  method: string,
  payload: Record<string, unknown>,
  tokenOverride?: string
): Promise<any> {
  const token = tokenOverride || (await getTelegramSettings()).botToken;
  if (!token) {
    throw new Error("Telegram bot token is not configured");
  }

  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    cache: "no-store",
  });

  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) {
    throw new Error(json?.description || `Telegram API error (${res.status}) on ${method}`);
  }
  return json.result;
}

export async function sendTelegramMessage(
  chatId: string | number,
  text: string,
  replyMarkup?: InlineKeyboardMarkup
) {
  return telegramApi("sendMessage", {
    chat_id: String(chatId),
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

async function editTelegramMessage(
  chatId: string | number,
  messageId: number,
  text: string,
  replyMarkup?: InlineKeyboardMarkup
) {
  try {
    return await telegramApi("editMessageText", {
      chat_id: String(chatId),
      message_id: messageId,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    });
  } catch {
    return sendTelegramMessage(chatId, text, replyMarkup);
  }
}

async function answerCallbackQuery(callbackQueryId: string, text?: string) {
  try {
    await telegramApi("answerCallbackQuery", {
      callback_query_id: callbackQueryId,
      ...(text ? { text } : {}),
    });
  } catch {
    // non-fatal
  }
}

export async function registerTelegramWebhook(): Promise<{
  ok: boolean;
  webhookUrl: string;
  botUsername?: string;
}> {
  const settings = await getTelegramSettings();
  if (!settings.botToken) {
    throw new Error("Please save a Bot Token from @BotFather first.");
  }

  let secret = settings.webhookSecret;
  if (!secret) {
    secret = crypto.randomBytes(24).toString("hex");
    await prisma.systemSetting.upsert({
      where: { key: SETTING_KEYS.webhookSecret },
      create: { key: SETTING_KEYS.webhookSecret, value: secret },
      update: { value: secret },
    });
  }

  const me = await telegramApi("getMe", {}, settings.botToken);
  if (me?.username) {
    await prisma.systemSetting.upsert({
      where: { key: SETTING_KEYS.botUsername },
      create: { key: SETTING_KEYS.botUsername, value: String(me.username) },
      update: { value: String(me.username) },
    });
  }

  await telegramApi(
    "setWebhook",
    {
      url: TELEGRAM_WEBHOOK_URL,
      secret_token: secret,
      allowed_updates: ["message", "callback_query"],
      drop_pending_updates: false,
    },
    settings.botToken
  );

  return {
    ok: true,
    webhookUrl: TELEGRAM_WEBHOOK_URL,
    botUsername: me?.username ? String(me.username) : settings.botUsername,
  };
}

// ---------------------------------------------------------------------------
// Menus & Queries
// ---------------------------------------------------------------------------

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function getVisibleNetworks(settings: TelegramSettings): Promise<TelegramNetworkCode[]> {
  const order: TelegramNetworkCode[] = ["MTN", "TELECEL", "AIRTELTIGO", "AIRTELTIGO_BIGTIME"];
  const allowed = order.filter((code) => settings[TELEGRAM_NETWORK_META[code].settingKey]);
  if (allowed.length === 0) return [];

  const rows = await prisma.telegramPackagePrice.findMany({
    where: {
      enabled: true,
      priceGHS: { gt: 0 },
      package: { active: true, network: { in: allowed } },
    },
    select: { package: { select: { network: true } } },
  });
  const activeSet = new Set(rows.map((r) => r.package.network.toUpperCase()));
  return allowed.filter((n) => activeSet.has(n));
}

async function getEnabledTelegramPackages(network: TelegramNetworkCode) {
  return prisma.telegramPackagePrice.findMany({
    where: {
      enabled: true,
      priceGHS: { gt: 0 },
      package: { active: true, network },
    },
    include: { package: true },
    orderBy: [{ sortOrder: "asc" }, { package: { gbAmount: "asc" } }],
  });
}

function buildMainMenuMarkup(networks: TelegramNetworkCode[]): InlineKeyboardMarkup {
  const rows: InlineButton[][] = [];
  for (let i = 0; i < networks.length; i += 2) {
    const pair = networks.slice(i, i + 2).map((code) => ({
      text: `${TELEGRAM_NETWORK_META[code].emoji} ${TELEGRAM_NETWORK_META[code].label}`,
      callback_data: `net:${code}:0`,
    }));
    rows.push(pair);
  }
  rows.push([{ text: "📦 Track Order", callback_data: "track" }]);
  return { inline_keyboard: rows };
}

function buildPackageMenuMarkup(
  network: TelegramNetworkCode,
  items: Array<{ packageId: string; displayLabel: string; priceGHS: number }>,
  page: number
): InlineKeyboardMarkup {
  const start = page * PAGE_SIZE;
  const slice = items.slice(start, start + PAGE_SIZE);
  const rows: InlineButton[][] = [];

  for (let i = 0; i < slice.length; i += 2) {
    const pair = slice.slice(i, i + 2).map((item) => ({
      text: `${item.displayLabel} — GHS ${item.priceGHS.toFixed(2)}`,
      callback_data: `pkg:${item.packageId}`,
    }));
    rows.push(pair);
  }

  const nav: InlineButton[] = [{ text: "⬅ Back", callback_data: page > 0 ? `net:${network}:${page - 1}` : "menu" }];
  if (start + PAGE_SIZE < items.length) {
    nav.push({ text: "Next ➡", callback_data: `net:${network}:${page + 1}` });
  }
  rows.push(nav);

  return { inline_keyboard: rows };
}

async function sendMainMenu(
  chatId: string,
  settings: TelegramSettings,
  editMessageId?: number
) {
  const networks = await getVisibleNetworks(settings);
  const text =
    networks.length > 0
      ? `<b>${escapeHtml(settings.welcomeText)}</b>`
      : `<b>${escapeHtml(settings.welcomeText)}</b>\n\n<i>No networks are currently available for ordering. You can still track an existing order below.</i>`;

  const markup = buildMainMenuMarkup(networks);
  if (editMessageId) {
    await editTelegramMessage(chatId, editMessageId, text, markup);
  } else {
    await sendTelegramMessage(chatId, text, markup);
  }
}

async function sendTrackMenu(chatId: string, editMessageId?: number) {
  const recent = await prisma.telegramOrder.findMany({
    where: { chatId },
    include: { order: { select: { id: true, status: true } } },
    orderBy: { createdAt: "desc" },
    take: 5,
  });

  const lines: string[] = ["<b>📦 Track Your Orders</b>"];
  if (recent.length > 0) {
    lines.push("\nYour recent orders:");
    for (const r of recent) {
      const status = r.order?.status || r.paymentStatus;
      const oid = r.order?.id ? `#${r.order.id}` : "Unpaid";
      lines.push(
        `• <b>${oid}</b> (${escapeHtml(r.reference)}) — ${escapeHtml(r.displayLabel)} to <code>${escapeHtml(r.recipientPhone)}</code> — <b>${escapeHtml(status)}</b>`
      );
    }
  } else {
    lines.push("\nYou haven't placed any orders yet.");
  }
  lines.push("\nReply with an <b>Order ID</b> (e.g. <code>998412</code>) or <b>Ref</b> (e.g. <code>TG-A1B2C3</code>) to check status.");

  await prisma.telegramSession.upsert({
    where: { chatId },
    create: {
      chatId,
      step: "TRACK_INPUT",
      data: {},
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    },
    update: {
      step: "TRACK_INPUT",
      data: {},
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    },
  });

  const markup: InlineKeyboardMarkup = {
    inline_keyboard: [[{ text: "⬅ Main Menu", callback_data: "menu" }]],
  };
  const msg = lines.join("\n");
  if (editMessageId) {
    await editTelegramMessage(chatId, editMessageId, msg, markup);
  } else {
    await sendTelegramMessage(chatId, msg, markup);
  }
}

async function handleOrderLookup(chatId: string, query: string) {
  const clean = query.trim().replace(/^#/, "");
  const numericId = /^\d+$/.test(clean) ? Number(clean) : null;

  const tgOrder = await prisma.telegramOrder.findFirst({
    where: {
      OR: [
        { reference: clean.toUpperCase() },
        ...(numericId ? [{ orderId: numericId }] : []),
      ],
    },
    include: { order: { select: { id: true, status: true, updatedAt: true } } },
  });

  if (tgOrder) {
    const status = tgOrder.order?.status || tgOrder.paymentStatus;
    const oid = tgOrder.order?.id ? `#${tgOrder.order.id}` : "Pending payment";
    await sendTelegramMessage(
      chatId,
      [
        `<b>Order Status</b>`,
        `• Order ID: <b>${oid}</b>`,
        `• Ref: <code>${escapeHtml(tgOrder.reference)}</code>`,
        `• Package: ${escapeHtml(tgOrder.displayLabel)}`,
        `• Recipient: <code>${escapeHtml(tgOrder.recipientPhone)}</code>`,
        `• Payment: <b>${escapeHtml(tgOrder.paymentStatus)}</b>`,
        `• Delivery Status: <b>${escapeHtml(status)}</b>`,
      ].join("\n"),
      {
        inline_keyboard: [
          ...(tgOrder.paymentStatus === "PENDING" && tgOrder.paystackAuthUrl
            ? [[{ text: `💳 Pay GHS ${tgOrder.totalGHS.toFixed(2)}`, url: tgOrder.paystackAuthUrl }]]
            : []),
          [
            { text: "🔄 Refresh", callback_data: `chk:${tgOrder.reference}` },
            { text: "⬅ Main Menu", callback_data: "menu" },
          ],
        ],
      }
    );
    return;
  }

  // Fallback: check regular Order table by ID
  if (numericId) {
    const order = await prisma.order.findUnique({
      where: { id: numericId },
      select: { id: true, network: true, gbAmount: true, phoneNumber: true, status: true },
    });
    if (order) {
      await sendTelegramMessage(
        chatId,
        [
          `<b>Order #${order.id}</b>`,
          `• Network: ${escapeHtml(order.network)}`,
          `• Bundle: ${order.gbAmount} GB`,
          `• Recipient: <code>${escapeHtml(order.phoneNumber)}</code>`,
          `• Status: <b>${escapeHtml(order.status)}</b>`,
        ].join("\n"),
        { inline_keyboard: [[{ text: "⬅ Main Menu", callback_data: "menu" }]] }
      );
      return;
    }
  }

  await sendTelegramMessage(
    chatId,
    `No order found for <code>${escapeHtml(query)}</code>. Please check the Order ID or reference and try again.`,
    { inline_keyboard: [[{ text: "⬅ Main Menu", callback_data: "menu" }]] }
  );
}

// ---------------------------------------------------------------------------
// Update Handler (Webhook Entry Point)
// ---------------------------------------------------------------------------

interface TelegramSessionData {
  network?: TelegramNetworkCode;
  packageId?: string;
  displayLabel?: string;
  priceGHS?: number;
  gbAmount?: number;
  username?: string;
}

export async function handleTelegramUpdate(update: any): Promise<void> {
  const settings = await getTelegramSettings();

  // Extract chatId + username from either message or callback_query
  const cq = update?.callback_query;
  const msg = update?.message;
  const chatId = String(cq?.message?.chat?.id ?? msg?.chat?.id ?? "").trim();
  const username = cq?.from?.username || msg?.from?.username || undefined;
  if (!chatId) return;

  if (!settings.enabled) {
    if (cq?.id) await answerCallbackQuery(cq.id, "Service unavailable");
    await sendTelegramMessage(
      chatId,
      "Our Telegram ordering service is temporarily unavailable. Please try again later."
    );
    return;
  }

  // Handle Inline Button Callbacks
  if (cq) {
    const data = String(cq.data || "");
    const messageId = cq.message?.message_id as number | undefined;
    await answerCallbackQuery(cq.id);

    if (data === "menu") {
      await prisma.telegramSession.delete({ where: { chatId } }).catch(() => undefined);
      await sendMainMenu(chatId, settings, messageId);
      return;
    }

    if (data === "track") {
      await sendTrackMenu(chatId, messageId);
      return;
    }

    if (data.startsWith("net:")) {
      const [, networkRaw, pageRaw] = data.split(":");
      const network = networkRaw as TelegramNetworkCode;
      const page = Math.max(0, parseInt(pageRaw || "0", 10) || 0);
      const meta = TELEGRAM_NETWORK_META[network];
      if (!meta || !settings[meta.settingKey]) {
        await sendMainMenu(chatId, settings, messageId);
        return;
      }

      const items = await getEnabledTelegramPackages(network);
      if (items.length === 0) {
        await editTelegramMessage(
          chatId,
          messageId || 0,
          `No ${escapeHtml(meta.label)} bundles are available right now.`,
          { inline_keyboard: [[{ text: "⬅ Main Menu", callback_data: "menu" }]] }
        );
        return;
      }

      await editTelegramMessage(
        chatId,
        messageId || 0,
        `${meta.emoji} <b>${escapeHtml(meta.label)} Bundles</b>\nSelect a bundle to buy:`,
        buildPackageMenuMarkup(network, items, page)
      );
      return;
    }

    if (data.startsWith("pkg:")) {
      const packageId = data.slice(4);
      const pkgPrice = await prisma.telegramPackagePrice.findUnique({
        where: { packageId },
        include: { package: true },
      });
      if (!pkgPrice || !pkgPrice.enabled || !pkgPrice.package.active || pkgPrice.priceGHS <= 0) {
        await sendTelegramMessage(chatId, "This bundle is no longer available.", {
          inline_keyboard: [[{ text: "⬅ Main Menu", callback_data: "menu" }]],
        });
        return;
      }

      const net = pkgPrice.package.network.toUpperCase() as TelegramNetworkCode;
      const meta = TELEGRAM_NETWORK_META[net];
      if (!meta || !settings[meta.settingKey]) {
        await sendMainMenu(chatId, settings, messageId);
        return;
      }

      const sessionData: TelegramSessionData = {
        network: net,
        packageId: pkgPrice.packageId,
        displayLabel: pkgPrice.displayLabel,
        priceGHS: pkgPrice.priceGHS,
        gbAmount: pkgPrice.package.gbAmount,
        username,
      };
      await prisma.telegramSession.upsert({
        where: { chatId },
        create: {
          chatId,
          step: "RECIPIENT",
          data: sessionData as any,
          expiresAt: new Date(Date.now() + SESSION_TTL_MS),
        },
        update: {
          step: "RECIPIENT",
          data: sessionData as any,
          expiresAt: new Date(Date.now() + SESSION_TTL_MS),
        },
      });

      const feeCalc = calculateTelegramTotal(pkgPrice.priceGHS, settings.feePercent);
      const feeLine =
        feeCalc.feeGHS > 0
          ? `\nFee (${settings.feePercent}%): GHS ${feeCalc.feeGHS.toFixed(2)}\nTotal: <b>GHS ${feeCalc.totalGHS.toFixed(2)}</b>`
          : `\nTotal: <b>GHS ${feeCalc.totalGHS.toFixed(2)}</b>`;

      await editTelegramMessage(
        chatId,
        messageId || 0,
        `${meta.emoji} <b>${escapeHtml(meta.label)} — ${escapeHtml(pkgPrice.displayLabel)}</b>\nPrice: GHS ${feeCalc.amountGHS.toFixed(2)}${feeLine}\n\nPlease reply with the <b>10-digit recipient phone number</b> (e.g. <code>0241234567</code>).`,
        { inline_keyboard: [[{ text: "❌ Cancel", callback_data: "menu" }]] }
      );
      return;
    }

    if (data.startsWith("chk:")) {
      const ref = data.slice(4).trim();
      const res = await verifyAndSettleTelegramOrder(ref).catch(() => ({
        settled: false,
        reason: "verify_error",
      }));
      if (res.settled) {
        return; // verifyAndSettleTelegramOrder already sent the confirmation message
      }
      await handleOrderLookup(chatId, ref);
      return;
    }

    await sendMainMenu(chatId, settings, messageId);
    return;
  }

  // Handle Text Messages
  const text = String(msg?.text || "").trim();
  if (!text) return;

  if (text.startsWith("/start")) {
    const startArg = text.split(/\s+/)[1] || "";
    await prisma.telegramSession.delete({ where: { chatId } }).catch(() => undefined);

    // Redirect back from Paystack checkout: /start paid_TG-XXXXXX
    if (startArg.startsWith("paid_")) {
      const ref = startArg.slice(5).trim();
      if (isTelegramReference(ref)) {
        const res = await verifyAndSettleTelegramOrder(ref).catch(() => ({
          settled: false,
          reason: "verify_error",
        }));
        if (!res.settled && res.reason === "already_settled") {
          await handleOrderLookup(chatId, ref);
          return;
        }
        if (!res.settled) {
          await sendTelegramMessage(
            chatId,
            `We are confirming payment for <code>${escapeHtml(ref)}</code>. If you completed payment, you'll receive your Order ID shortly.`,
            {
              inline_keyboard: [
                [{ text: "🔄 Check Payment Status", callback_data: `chk:${ref}` }],
                [{ text: "⬅ Main Menu", callback_data: "menu" }],
              ],
            }
          );
          return;
        }
        return;
      }
    }

    await sendMainMenu(chatId, settings);
    return;
  }

  if (text === "/track") {
    await sendTrackMenu(chatId);
    return;
  }

  if (text === "/cancel" || text === "/menu") {
    await prisma.telegramSession.delete({ where: { chatId } }).catch(() => undefined);
    await sendMainMenu(chatId, settings);
    return;
  }

  const session = await prisma.telegramSession.findUnique({ where: { chatId } });
  if (!session || session.expiresAt < new Date()) {
    await sendMainMenu(chatId, settings);
    return;
  }

  if (session.step === "TRACK_INPUT") {
    await prisma.telegramSession.delete({ where: { chatId } }).catch(() => undefined);
    await handleOrderLookup(chatId, text);
    return;
  }

  if (session.step === "RECIPIENT") {
    const sData = (session.data as TelegramSessionData) || {};
    const phone = normalizeGhanaPhoneNumber(text);
    if (!isValidGhanaPhoneNumber(phone)) {
      await sendTelegramMessage(
        chatId,
        "Invalid phone number. Please enter a valid <b>10-digit Ghana phone number</b> (e.g. <code>0241234567</code>).",
        { inline_keyboard: [[{ text: "❌ Cancel", callback_data: "menu" }]] }
      );
      return;
    }

    if (await isPhoneNumberBlocked(phone)) {
      await prisma.telegramSession.delete({ where: { chatId } }).catch(() => undefined);
      await sendTelegramMessage(chatId, "This phone number cannot receive orders right now.", {
        inline_keyboard: [[{ text: "⬅ Main Menu", callback_data: "menu" }]],
      });
      return;
    }

    // MTN DB-only verification check (follows platform toggle & logs unverified numbers)
    if (sData.network === "MTN") {
      const [verificationEnabled, accepted] = await Promise.all([
        isMtnVerificationEnabled(),
        isMtnNumberAccepted(phone),
      ]);
      if (!accepted) {
        await recordUnverifiedMtnNumber({
          number: phone,
          userId: settings.ownerUserId || null,
        }).catch(() => undefined);

        if (verificationEnabled) {
          await prisma.telegramSession.delete({ where: { chatId } }).catch(() => undefined);
          await sendTelegramMessage(chatId, "This number is unverified.", {
            inline_keyboard: [[{ text: "⬅ Main Menu", callback_data: "menu" }]],
          });
          return;
        }
      }
    }

    if (!sData.packageId) {
      await sendMainMenu(chatId, settings);
      return;
    }

    // Re-read authoritative price from DB
    const pkgPrice = await prisma.telegramPackagePrice.findUnique({
      where: { packageId: sData.packageId },
      include: { package: true },
    });
    if (!pkgPrice || !pkgPrice.enabled || !pkgPrice.package.active || pkgPrice.priceGHS <= 0) {
      await prisma.telegramSession.delete({ where: { chatId } }).catch(() => undefined);
      await sendTelegramMessage(chatId, "This bundle is no longer available.", {
        inline_keyboard: [[{ text: "⬅ Main Menu", callback_data: "menu" }]],
      });
      return;
    }

    const { amountGHS, feeGHS, totalGHS, totalPesewas } = calculateTelegramTotal(
      pkgPrice.priceGHS,
      settings.feePercent
    );
    const reference = generateTelegramReference();
    const syntheticEmail = `tg.${chatId}@receipt.tskdatastore.com`;

    try {
      const paystack = await initializeTransaction({
        email: syntheticEmail,
        amountPesewas: totalPesewas,
        reference,
        callbackUrl: getTelegramCallbackUrl(reference),
        metadata: {
          source: "TELEGRAM",
          chatId,
          telegramUsername: username || sData.username || null,
          recipientPhone: phone,
          packageId: pkgPrice.packageId,
          displayLabel: pkgPrice.displayLabel,
          amountGHS,
          feeGHS,
          totalGHS,
        },
      });

      await prisma.telegramOrder.create({
        data: {
          reference,
          chatId,
          telegramUsername: username || sData.username || null,
          recipientPhone: phone,
          network: pkgPrice.package.network,
          packageId: pkgPrice.packageId,
          displayLabel: pkgPrice.displayLabel,
          gbAmount: pkgPrice.package.gbAmount,
          amountGHS,
          feeGHS,
          totalGHS,
          paymentStatus: "PENDING",
          paystackAuthUrl: paystack.authorization_url,
          paystackResponse: paystack as any,
        },
      });

      await prisma.telegramSession.delete({ where: { chatId } }).catch(() => undefined);

      const meta = TELEGRAM_NETWORK_META[pkgPrice.package.network.toUpperCase() as TelegramNetworkCode];
      const summaryLines = [
        `<b>Order Summary</b>`,
        `• Network: ${escapeHtml(meta?.label || pkgPrice.package.network)}`,
        `• Package: <b>${escapeHtml(pkgPrice.displayLabel)}</b>`,
        `• Recipient: <code>${escapeHtml(phone)}</code>`,
        `• Bundle Price: GHS ${amountGHS.toFixed(2)}`,
        ...(feeGHS > 0 ? [`• Paystack Fee (${settings.feePercent}%): GHS ${feeGHS.toFixed(2)}`] : []),
        `• Total Payable: <b>GHS ${totalGHS.toFixed(2)}</b>`,
        `• Ref: <code>${reference}</code>`,
        `\nTap below to pay securely via Paystack. You'll be redirected right back here after payment.`,
      ];

      await sendTelegramMessage(chatId, summaryLines.join("\n"), {
        inline_keyboard: [
          [{ text: `💳 Pay GHS ${totalGHS.toFixed(2)}`, url: paystack.authorization_url }],
          [{ text: "✅ I Have Paid", callback_data: `chk:${reference}` }],
          [{ text: "❌ Cancel", callback_data: "menu" }],
        ],
      });
    } catch (err: any) {
      console.error("[Telegram] Failed to initialize Paystack:", err?.message || err);
      await sendTelegramMessage(
        chatId,
        "Could not start payment right now. Please try again in a moment.",
        { inline_keyboard: [[{ text: "⬅ Main Menu", callback_data: "menu" }]] }
      );
    }
    return;
  }

  await sendMainMenu(chatId, settings);
}

// ---------------------------------------------------------------------------
// Settlement & Automatic Status Notifications
// ---------------------------------------------------------------------------

export async function verifyAndSettleTelegramOrder(
  reference: string
): Promise<{ settled: boolean; reason?: string; orderId?: number }> {
  const tgOrder = await prisma.telegramOrder.findUnique({ where: { reference } });
  if (!tgOrder) return { settled: false, reason: "telegram_order_not_found" };
  if (tgOrder.paymentStatus === "PAID" && tgOrder.orderId) {
    return { settled: false, reason: "already_settled", orderId: tgOrder.orderId };
  }

  const verification = await verifyTransaction(reference);
  if (verification.status !== "success" || verification.currency !== PAYSTACK_CURRENCY) {
    return { settled: false, reason: `paystack_status_${verification.status}` };
  }

  const expectedPesewas = Math.round(tgOrder.totalGHS * 100);
  if (verification.amount < expectedPesewas - 1) {
    return { settled: false, reason: "amount_mismatch" };
  }

  const settings = await getTelegramSettings();
  let ownerUserId = settings.ownerUserId;
  if (ownerUserId) {
    const exists = await prisma.user.findUnique({
      where: { id: ownerUserId },
      select: { id: true },
    });
    if (!exists) ownerUserId = "";
  }
  if (!ownerUserId) {
    const admin = await prisma.user.findFirst({
      where: { role: "ADMIN", status: "ACTIVE" },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    ownerUserId = admin?.id || "";
  }
  if (!ownerUserId) {
    return { settled: false, reason: "no_owner_account" };
  }

  const createdOrder = await prisma.$transaction(async (tx) => {
    const claimed = await tx.telegramOrder.updateMany({
      where: { id: tgOrder.id, paymentStatus: { not: "PAID" } },
      data: { paymentStatus: "PAID" },
    });
    if (claimed.count === 0) return null;

    const order = await tx.order.create({
      data: {
        userId: ownerUserId,
        phoneNumber: tgOrder.recipientPhone,
        network: tgOrder.network,
        packageId: tgOrder.packageId,
        gbAmount: tgOrder.gbAmount,
        amount: tgOrder.amountGHS,
        status: "PENDING",
        source: "TELEGRAM",
        externalReference: tgOrder.reference,
        isSandbox: false,
      },
    });

    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id,
        status: "PENDING",
        note: `Paid via Telegram Bot (${tgOrder.reference}, charged GHS ${tgOrder.totalGHS.toFixed(2)})`,
        changedBy: "TELEGRAM_PAYSTACK",
      },
    });

    await tx.telegramOrder.update({
      where: { id: tgOrder.id },
      data: { orderId: order.id, notifiedStatus: "PENDING" },
    });

    return order;
  });

  if (!createdOrder) {
    return { settled: false, reason: "concurrent_already_settled" };
  }

  // Trigger automatic provider dispatch asynchronously
  try {
    const { dispatchOrder } = await import("./provider-apis/router");
    void dispatchOrder(createdOrder.id).catch((err: unknown) => {
      console.error(`[Telegram Auto-Dispatch] Error dispatching order #${createdOrder.id}:`, err);
    });
  } catch (err) {
    console.error(`[Telegram Auto-Dispatch] Failed to load router for #${createdOrder.id}:`, err);
  }

  // Notify user immediately on Telegram with their Order ID
  if (settings.botToken) {
    await sendTelegramMessage(
      tgOrder.chatId,
      [
        `<b>Payment confirmed! 🎉</b>`,
        `• Order ID: <b>#${createdOrder.id}</b>`,
        `• Ref: <code>${escapeHtml(tgOrder.reference)}</code>`,
        `• Package: ${escapeHtml(tgOrder.displayLabel)}`,
        `• Recipient: <code>${escapeHtml(tgOrder.recipientPhone)}</code>`,
        `• Status: <b>PENDING</b>`,
        `\nWe'll automatically send you an update when your order is delivered.`,
      ].join("\n"),
      {
        inline_keyboard: [
          [
            { text: `📦 Track #${createdOrder.id}`, callback_data: `chk:${tgOrder.reference}` },
            { text: "🛒 Buy Again", callback_data: "menu" },
          ],
        ],
      }
    ).catch((err) => {
      console.error("[Telegram] Failed to send order confirmation:", err?.message || err);
    });
  }

  return { settled: true, orderId: createdOrder.id };
}

/**
 * Reconciles pending Telegram orders against Paystack AND pushes automatic
 * status updates when an order transitions to PROCESSING / SUCCESS / FAILED.
 */
export async function reconcilePendingTelegramOrders(hours = 48): Promise<{
  checked: number;
  settled: number;
  failed: number;
  notified: number;
  errors: number;
}> {
  const since = new Date(Date.now() - hours * 60 * 60 * 1000);
  const staleCutoff = new Date(Date.now() - 15 * 60 * 1000);

  let settled = 0;
  let failed = 0;
  let notified = 0;
  let errors = 0;

  const pending = await prisma.telegramOrder.findMany({
    where: {
      paymentStatus: "PENDING",
      createdAt: { gte: since },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  for (const row of pending) {
    try {
      const res = await verifyAndSettleTelegramOrder(row.reference);
      if (res.settled) {
        settled++;
      } else if (
        (res.reason === "paystack_status_failed" || res.reason === "paystack_status_abandoned") &&
        row.createdAt < staleCutoff
      ) {
        await prisma.telegramOrder.update({
          where: { id: row.id },
          data: { paymentStatus: "FAILED" },
        });
        failed++;
      }
    } catch {
      errors++;
    }
  }

  // Push automatic status updates to users when their Order status changes
  const settings = await getTelegramSettings();
  if (settings.botToken) {
    const paidOrders = await prisma.telegramOrder.findMany({
      where: {
        paymentStatus: "PAID",
        orderId: { not: null },
        OR: [{ notifiedStatus: null }, { notifiedStatus: { notIn: ["SUCCESS", "FAILED"] } }],
        createdAt: { gte: since },
      },
      include: { order: { select: { id: true, status: true } } },
      take: 100,
    });

    for (const row of paidOrders) {
      const currentStatus = row.order?.status;
      if (!currentStatus || currentStatus === row.notifiedStatus) continue;
      if (!["PROCESSING", "SUCCESS", "FAILED"].includes(currentStatus)) continue;

      const emoji =
        currentStatus === "SUCCESS" ? "✅" : currentStatus === "FAILED" ? "❌" : "⏳";
      const label =
        currentStatus === "SUCCESS"
          ? "Delivered!"
          : currentStatus === "FAILED"
            ? "Failed — please contact support with your Order ID."
            : "Processing now...";

      try {
        await sendTelegramMessage(
          row.chatId,
          `${emoji} <b>Order #${row.order!.id} Update</b>\n• Package: ${escapeHtml(row.displayLabel)}\n• Recipient: <code>${escapeHtml(row.recipientPhone)}</code>\n• Status: <b>${escapeHtml(currentStatus)}</b>\n${label}`,
          { inline_keyboard: [[{ text: "🛒 Buy Again", callback_data: "menu" }]] }
        );
        await prisma.telegramOrder.update({
          where: { id: row.id },
          data: { notifiedStatus: currentStatus },
        });
        notified++;
      } catch {
        errors++;
      }
    }
  }

  return { checked: pending.length, settled, failed, notified, errors };
}

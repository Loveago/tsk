import { prisma } from "../prisma";
import { changeOrderStatus } from "../orders";
import { sanitizeCustomerRefundNote, sanitizeCustomerFacingText } from "../types";
import { normalizeGhanaPhoneNumber } from "@/lib/phone-utils";
import { recordOrderApiLog } from "../order-api-logs";
import { BigwindataClient, DEFAULT_BIGWINDATA_API_KEY, DEFAULT_BIGWINDATA_BASE_URL } from "./bigwindata";
import { ClickyfiedClient, DEFAULT_CLICKYFIED_API_KEY, DEFAULT_CLICKYFIED_CLIENT_ID, DEFAULT_CLICKYFIED_SANDBOX_URL, generateClickyfiedReference } from "./clickyfied";
import { GhconnectClient, DEFAULT_GHCONNECT_BASE_URL, formatGhconnectPhone } from "./ghconnect";
import { BigwinTelecelClient, DEFAULT_BIGWIN_TELECEL_API_KEY, DEFAULT_BIGWIN_TELECEL_BASE_URL } from "./bigwin-telecel";
import {
  AdhgroupClient,
  DEFAULT_ADHGROUP_BASE_URL,
  isAdhgroupMtnRejectionError,
  mapNetworkToAdhgroupPath,
} from "./adhgroup";
import type { ProviderRoutingConfig, ProviderType, ProviderDispatchResult, ClickyfiedConfig, GhconnectConfig, BigwinTelecelConfig, AdhgroupConfig, ClickyfiedFilteredOutEntry } from "./types";

/**
 * Standard Ghanaian network keys supported in routing
 */
export const SUPPORTED_ROUTING_NETWORKS = [
  "MTN",
  "MTN_XPRESS",
  "TELECEL",
  "AIRTELTIGO_ISHARE",
  "AIRTELTIGO_BIGTIME",
] as const;

/**
 * Reads provider routing configuration from system settings
 */
export async function getProviderRoutingConfig(): Promise<ProviderRoutingConfig> {
  const settings = await prisma.systemSetting.findMany();
  const map = new Map<string, string>();
  for (const s of settings) map.set(s.key, s.value);

  const getVal = (key: string, fallback = "") => map.get(key) ?? fallback;

  const networkRoutes: Record<string, ProviderType> = {};
  for (const net of SUPPORTED_ROUTING_NETWORKS) {
    const routeVal = getVal(`provider_route_${net}`, "MANUAL") as ProviderType;
    networkRoutes[net] = ["MANUAL", "BIGWINDATA", "CLICKYFIED", "GHCONNECT", "BIGWIN_TELECEL", "ADHGROUP"].includes(routeVal) ? routeVal : "MANUAL";
  }

  // Also include any dynamically saved routes for custom categories
  for (const [key, val] of map.entries()) {
    if (key.startsWith("provider_route_")) {
      const net = key.replace("provider_route_", "").toUpperCase();
      if (!networkRoutes[net] && ["MANUAL", "BIGWINDATA", "CLICKYFIED", "GHCONNECT", "BIGWIN_TELECEL", "ADHGROUP"].includes(val)) {
        networkRoutes[net] = val as ProviderType;
      }
    }
  }

  return {
    enabled: getVal("provider_routing_enabled", "false") === "true",
    defaultProvider: (getVal("provider_routing_default", "MANUAL") as ProviderType) || "MANUAL",
    autoDispatch: getVal("provider_routing_auto_dispatch", "true") === "true",
    networkRoutes,
    bigwindata: {
      enabled: getVal("bigwindata_enabled", "true") === "true",
      apiKey: getVal("bigwindata_api_key", DEFAULT_BIGWINDATA_API_KEY),
      baseUrl: getVal("bigwindata_base_url", DEFAULT_BIGWINDATA_BASE_URL),
      webhookSecret: getVal("bigwindata_webhook_secret", ""),
    },
    clickyfied: {
      enabled: getVal("clickyfied_enabled", "true") === "true",
      apiKey: getVal("clickyfied_api_key", DEFAULT_CLICKYFIED_API_KEY),
      baseUrl: getVal("clickyfied_base_url", DEFAULT_CLICKYFIED_SANDBOX_URL),
      clientId: getVal("clickyfied_client_id", DEFAULT_CLICKYFIED_CLIENT_ID),
      callbackSigningSecret: getVal("clickyfied_callback_signing_secret", ""),
      mtnVerificationEnabled: getVal("clickyfied_mtn_verification_enabled", "false") === "true",
      notReceivedEnabled: getVal("clickyfied_not_received_enabled", "true") === "true",
    },
    ghconnect: {
      enabled: getVal("ghconnect_enabled", "true") === "true",
      apiKey: getVal("ghconnect_api_key", ""),
      baseUrl: getVal("ghconnect_base_url", DEFAULT_GHCONNECT_BASE_URL),
    },
    bigwinTelecel: {
      enabled: getVal("bigwin_telecel_enabled", "true") === "true",
      apiKey: getVal("bigwin_telecel_api_key", DEFAULT_BIGWIN_TELECEL_API_KEY),
      baseUrl: getVal("bigwin_telecel_base_url", DEFAULT_BIGWIN_TELECEL_BASE_URL),
    },
    adhgroup: {
      enabled: getVal("adhgroup_enabled", "true") === "true",
      apiKey: getVal("adhgroup_api_key", ""),
      baseUrl: getVal("adhgroup_base_url", DEFAULT_ADHGROUP_BASE_URL),
      webhookSecret: getVal("adhgroup_webhook_secret", ""),
      mtnOfferSlug: getVal("adhgroup_mtn_offer_slug", ""),
      telecelOfferSlug: getVal("adhgroup_telecel_offer_slug", ""),
      atOfferSlug: getVal("adhgroup_at_offer_slug", ""),
    },
  };
}

/**
 * Check if Clickyfied integration is configured with an active API key
 */
export function isClickyfiedActive(clickyfied: ClickyfiedConfig): boolean {
  return clickyfied.enabled && Boolean(clickyfied.apiKey);
}

/**
 * Check if Clickyfied is operating in Sandbox (Testing) mode
 */
export function isClickyfiedSandbox(clickyfied: ClickyfiedConfig): boolean {
  const url = (clickyfied.baseUrl || "").toLowerCase().trim();
  if (!url) return true; // default baseUrl DEFAULT_CLICKYFIED_SANDBOX_URL is sandbox
  return (
    url.includes("sandbox") ||
    url === DEFAULT_CLICKYFIED_SANDBOX_URL.toLowerCase() ||
    url.startsWith("http://sandbox") ||
    url.startsWith("https://sandbox")
  );
}

/**
 * Determines whether auto-dispatch should trigger on order creation.
 * If provider routing master switch is disabled, returns false.
 */
export function shouldAutoDispatch(config: ProviderRoutingConfig): boolean {
  // If master automated order processing switch is turned OFF, NEVER auto-dispatch any orders
  if (!config.enabled) {
    return false;
  }
  // When master routing is enabled, if Clickyfied is in Sandbox mode, auto-dispatch to sandbox
  if (config.clickyfied.enabled && isClickyfiedSandbox(config.clickyfied)) {
    return true;
  }
  // Standard routing autoDispatch check
  if (config.autoDispatch) {
    return true;
  }
  return false;
}

/**
 * Determine which provider serves a given network
 */
export async function getProviderForNetwork(
  network: string,
  packageNameOrType?: string | null
): Promise<ProviderType> {
  const config = await getProviderRoutingConfig();

  // If general provider routing is disabled, all orders remain strictly MANUAL
  if (!config.enabled) {
    return "MANUAL";
  }

  const net = (network || "").trim().toUpperCase();
  const sub = (packageNameOrType || "").trim().toUpperCase();

  // 1. Check for specific subtype matching
  if (net === "MTN" && (sub.includes("XPRESS") || net.includes("XPRESS"))) {
    if (config.networkRoutes["MTN_XPRESS"]) return config.networkRoutes["MTN_XPRESS"];
  }

  // AT Big Time matching
  if (
    net === "AIRTELTIGO_BIGTIME" ||
    net === "AT_BIGTIME" ||
    net.includes("BIGTIME") ||
    sub.includes("BIGTIME") ||
    sub.includes("BIG TIME")
  ) {
    if (config.networkRoutes["AIRTELTIGO_BIGTIME"]) {
      return config.networkRoutes["AIRTELTIGO_BIGTIME"];
    }
  }

  // AT iShare matching
  if (
    net === "AIRTELTIGO_ISHARE" ||
    net === "AT_ISHARE" ||
    net.includes("ISHARE") ||
    sub.includes("ISHARE") ||
    sub.includes("I-SHARE")
  ) {
    if (config.networkRoutes["AIRTELTIGO_ISHARE"]) {
      return config.networkRoutes["AIRTELTIGO_ISHARE"];
    }
  }

  // If network is AIRTELTIGO or AT without explicit sub-identifier, default to ISHARE then BIGTIME
  if (net === "AIRTELTIGO" || net === "AT") {
    if (config.networkRoutes["AIRTELTIGO_ISHARE"]) return config.networkRoutes["AIRTELTIGO_ISHARE"];
    if (config.networkRoutes["AIRTELTIGO_BIGTIME"]) return config.networkRoutes["AIRTELTIGO_BIGTIME"];
  }

  // 2. Direct network key match
  if (config.networkRoutes[net]) {
    return config.networkRoutes[net];
  }

  // 3. Normalized prefix fallback
  for (const base of ["MTN", "TELECEL"]) {
    if (net.startsWith(base) && config.networkRoutes[base]) {
      return config.networkRoutes[base];
    }
  }

  // 4. Configured default provider fallback
  if (config.defaultProvider && config.defaultProvider !== "MANUAL") {
    return config.defaultProvider;
  }

  // 5. If Clickyfied Sandbox is active and enabled, route as fallback
  if (config.clickyfied.enabled && isClickyfiedSandbox(config.clickyfied)) {
    return "CLICKYFIED";
  }

  // 6. If Clickyfied is enabled in production and Bigwindata is disabled
  if (config.clickyfied.enabled && !config.bigwindata.enabled) {
    return "CLICKYFIED";
  }

  return "MANUAL";
}

/**
 * Helper to get the public base URL of our app for webhooks
 */
async function getAppBaseUrl(): Promise<string> {
  const setting = await prisma.systemSetting.findUnique({ where: { key: "app_base_url" } });
  if (setting?.value) return setting.value.replace(/\/+$/, "");
  return process.env.NEXTAUTH_URL || process.env.APP_URL || "https://tskconnect.com";
}

/**
 * Dispatch an individual order to its assigned API provider
 */
export async function dispatchOrder(
  orderId: number,
  options: { force?: boolean; skipThresholdTrigger?: boolean } = {}
): Promise<ProviderDispatchResult> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { dataPackage: true },
  });

  if (!order) {
    return { success: false, provider: "MANUAL", error: "Order not found" };
  }

  if (order.status !== "PENDING" && !options.force) {
    return {
      success: true,
      provider: "MANUAL",
      status: order.status,
      error: `Order is already in ${order.status} status`,
    };
  }

  if (order.isSandbox && !options.force) {
    return {
      success: true,
      provider: "MANUAL",
      status: order.status,
      error: "Sandbox test order is isolated from live provider routing.",
    };
  }

  if ((order.isUnverified || order.providerReference?.startsWith("UNVERIFIED_HOLD")) && !options.force) {
    return {
      success: false,
      provider: "MANUAL",
      status: order.status,
      error: "Unverified MTN number held for manual fulfillment.",
    };
  }

  if (order.providerReference?.startsWith("CLICKYFIED_MANUAL_HOLD") && !options.force) {
    return {
      success: false,
      provider: "MANUAL",
      status: order.status,
      error: "Order was held back from automated API dispatch due to a previous batch failure. It must be processed manually.",
    };
  }

  if (order.providerReference?.startsWith("ADH_REJECTED") && !options.force) {
    return {
      success: false,
      provider: "ADHGROUP",
      status: order.status,
      error: "Order was rejected by ADH Group MTN check and is queued in ADH Rejections for manual fulfillment.",
    };
  }

  if ((order.exportBatchId || order.exportCount > 0 || order.lastExportedAt) && !options.force) {
    return {
      success: false,
      provider: "MANUAL",
      status: order.status,
      error: "Order was exported for manual fulfillment. Automated dispatch is disabled.",
    };
  }

  // Check resumption watermark if automated processing was paused and re-enabled
  const resumedSetting = await prisma.systemSetting.findUnique({
    where: { key: "api_processing_resumed_at" },
  });
  if (resumedSetting?.value && !options.force) {
    const resumedAt = new Date(resumedSetting.value);
    if (!isNaN(resumedAt.getTime()) && order.createdAt < resumedAt) {
      return {
        success: false,
        provider: "MANUAL",
        status: order.status,
        error: "Order was created before API processing was resumed. Kept for manual processing to prevent duplicate losses.",
      };
    }
  }

  if (order.providerReference && !options.force) {
    return {
      success: true,
      provider: order.providerReference.startsWith("CLICKYFIED:")
        ? "CLICKYFIED"
        : order.providerReference.startsWith("GHC:")
        ? "GHCONNECT"
        : order.providerReference.startsWith("BWTEL:")
        ? "BIGWIN_TELECEL"
        : order.providerReference.startsWith("ADH:")
        ? "ADHGROUP"
        : "BIGWINDATA",
      status: order.status,
      error: `Order already dispatched to provider (${order.providerReference})`,
    };
  }

  const config = await getProviderRoutingConfig();

  // If master routing switch is disabled, enforce strict manual export mode
  if (!config.enabled) {
    return {
      success: true,
      provider: "MANUAL",
      error: "Provider routing is currently disabled. Order remains in PENDING for manual export.",
    };
  }

  const provider = await getProviderForNetwork(
    order.network,
    order.dataPackage?.name || order.dataPackage?.description
  );

  if (provider === "MANUAL") {
    return {
      success: true,
      provider: "MANUAL",
      status: "PENDING",
    };
  }

  const appBaseUrl = await getAppBaseUrl();

  // -------------------------------------------------------------------------
  // Dispatched to BIGWINDATA
  // -------------------------------------------------------------------------
  if (provider === "BIGWINDATA") {
    if (!config.bigwindata.enabled) {
      return {
        success: false,
        provider: "BIGWINDATA",
        error: "Bigwindata integration is disabled in settings.",
      };
    }

    const client = new BigwindataClient(config.bigwindata);
    const bigwinStartTime = Date.now();
    let purchasePayload: any = null;
    try {
      const bundleId = await client.resolveBundleId(order.network, order.gbAmount);
      const webhookUrl = `${appBaseUrl}/api/webhooks/providers/bigwindata`;
      purchasePayload = {
        bundleId,
        recipient: order.phoneNumber,
        idempotencyKey: `TSK-ORD-${order.id}`,
        webhookUrl,
      };

      const purchaseRes = await client.purchase(purchasePayload);
      const durationMs = Date.now() - bigwinStartTime;
      const providerRef = purchaseRes.reference
        ? `BIGWIN:${purchaseRes.reference}`
        : `BIGWIN:${purchaseRes.orderId || purchaseRes.order_id}`;

      // Update provider reference
      await prisma.order.update({
        where: { id: order.id },
        data: {
          providerReference: providerRef,
          failureReason: null,
        },
      });

      // Record Order API Log
      await recordOrderApiLog({
        orderId: order.id,
        provider: "BIGWINDATA",
        action: "SUBMIT_ORDER",
        endpoint: `${config.bigwindata.baseUrl || DEFAULT_BIGWINDATA_BASE_URL}/api/purchase`,
        method: "POST",
        requestPayload: purchasePayload,
        responsePayload: purchaseRes,
        statusCode: 200,
        success: true,
        providerReference: providerRef,
        durationMs,
      });

      // Advance order status to PROCESSING
      await changeOrderStatus(
        order.id,
        "PROCESSING",
        `Dispatched via Bigwindata API (order_id: ${purchaseRes.orderId || purchaseRes.order_id}, ref: ${purchaseRes.reference})`,
        { id: "system", label: "Bigwindata API" },
        { force: true }
      );

      return {
        success: true,
        provider: "BIGWINDATA",
        providerReference: providerRef,
        status: "PROCESSING",
        price: purchaseRes.rawPrice || purchaseRes.price,
        raw: purchaseRes,
      };
    } catch (err: any) {
      const durationMs = Date.now() - bigwinStartTime;
      const errMsg = err?.message || "Failed to dispatch order to Bigwindata";

      await prisma.order.update({
        where: { id: order.id },
        data: { failureReason: errMsg },
      });

      await recordOrderApiLog({
        orderId: order.id,
        provider: "BIGWINDATA",
        action: "SUBMIT_ORDER",
        endpoint: `${config.bigwindata.baseUrl || DEFAULT_BIGWINDATA_BASE_URL}/api/purchase`,
        method: "POST",
        requestPayload: purchasePayload,
        responsePayload: err?.rawResponse || err?.rawText || { error: errMsg },
        statusCode: err?.status || 500,
        success: false,
        errorMessage: errMsg,
        durationMs,
      });

      await prisma.orderStatusHistory.create({
        data: {
          orderId: order.id,
          status: order.status,
          previousStatus: order.status,
          note: `Bigwindata dispatch failed: ${errMsg}`,
          changedBy: "Bigwindata API",
        },
      });
      return {
        success: false,
        provider: "BIGWINDATA",
        error: errMsg,
      };
    }
  }

  // -------------------------------------------------------------------------
  // Dispatched to CLICKYFIED
  // -------------------------------------------------------------------------
  if (provider === "CLICKYFIED") {
    if (!config.clickyfied.enabled) {
      return {
        success: false,
        provider: "CLICKYFIED",
        error: "Clickyfied integration is disabled in settings.",
      };
    }

    // Check if MTN Batching is enabled for Clickyfied
    const isMtn = (order.network || "").toUpperCase().trim().startsWith("MTN");
    if (isMtn && !options.force) {
      const { getClickyfiedBatchConfig, checkAndTriggerMtnBatch } = await import("./clickyfied-batch");
      const batchConfig = await getClickyfiedBatchConfig();
      if (batchConfig.enabled) {
        if (options.skipThresholdTrigger) {
          return {
            success: true,
            provider: "CLICKYFIED",
            status: "PENDING",
          };
        }
        // Order accumulates in PENDING. Check if volume threshold (e.g. 100 GB) is met.
        const triggerRes = await checkAndTriggerMtnBatch("THRESHOLD");
        return {
          success: true,
          provider: "CLICKYFIED",
          status: triggerRes.triggered ? "PROCESSING" : "PENDING",
        };
      }
    }

    const client = new ClickyfiedClient(config.clickyfied);
    const clickyfiedStartTime = Date.now();
    let submitPayload: any = null;
    try {
      // Use public https callbackUrl only if appBaseUrl is a valid external URL AND callbackSigningSecret is provided
      const signingSecret = (config.clickyfied.callbackSigningSecret || process.env.CLICKYFIED_CALLBACK_SECRET || "").trim();
      const isPublicUrl =
        appBaseUrl &&
        appBaseUrl.startsWith("https://") &&
        !appBaseUrl.includes("localhost") &&
        !appBaseUrl.includes("127.0.0.1");

      const callbackUrl = isPublicUrl
        ? `${appBaseUrl}/api/webhooks/providers/clickyfied`
        : undefined;

      // Use user-requested pattern: order-1788XXXXXXXXX
      const externalReference = generateClickyfiedReference(order.id);

      submitPayload = {
        externalReference,
        entries: [{ number: order.phoneNumber, allocationGB: order.gbAmount }],
        callbackUrl,
        callbackSigningSecret: signingSecret || undefined,
        idempotencyKey: externalReference,
      };

      const submitRes = await client.submitOrder(submitPayload);
      const durationMs = Date.now() - clickyfiedStartTime;

      const orderId = submitRes.orderId || externalReference;
      const providerRef = `CLICKYFIED:${orderId}`;

      const rawAny = submitRes.raw as any;
      const summary = rawAny?.order?.entrySummary || rawAny?.entrySummary;
      const rawStatus = rawAny?.order?.status || submitRes.status || rawAny?.status;
      const mappedStatus = mapClickyfiedStatus(rawStatus, summary);

      // Check if Clickyfied filtered out entries due to blocked/network/duplicate numbers
      const filteredOutList =
        submitRes.filteredOutEntries ||
        rawAny?.order?.filteredOutEntries ||
        rawAny?.filteredOutEntries ||
        [];
      const isFilteredOut = filteredOutList.length > 0;
      const filteredItem = isFilteredOut ? filteredOutList[0] : null;
      const filteredReason = filteredItem
        ? filteredItem.reason || (filteredItem.type ? `Filtered out (${filteredItem.type})` : "Number filtered out by provider")
        : null;

      // Check if Clickyfied accepted it with errors, rejected, or filtered out
      const hasErrors = mappedStatus === "FAILED" || (summary?.error ?? 0) > 0 || isFilteredOut;
      const errorDetail = isFilteredOut
        ? `Filtered out by provider: ${filteredReason}`
        : hasErrors
        ? rawAny?.message ||
          rawAny?.error ||
          (rawAny?.errors && JSON.stringify(rawAny.errors)) ||
          `Clickyfied rejected order (${rawStatus || "failed"})`
        : null;

      if (isFilteredOut) {
        const filterType = filteredItem?.type || filteredItem?.filter || "blocked";
        // Only mark on permanent blacklist if actually blocked or invalid network code, not duplicate pending order
        if (filterType !== "duplicate") {
          try {
            const { recordUnverifiedMtnNumber } = await import("../mtn-verification");
            await recordUnverifiedMtnNumber({ number: order.phoneNumber });
            const canonical = normalizeGhanaPhoneNumber(order.phoneNumber);
            await prisma.blockedMtnNumber.updateMany({
              where: { normalizedNumber: canonical },
              data: { status: "REJECTED" },
            });
            await prisma.acceptedMtnNumber.deleteMany({
              where: { normalizedNumber: canonical },
            });
          } catch {}
        }
      }

      await prisma.order.update({
        where: { id: order.id },
        data: {
          providerReference: isFilteredOut ? `CLICKYFIED:${orderId}:BLOCKED` : providerRef,
          externalReference: order.externalReference || externalReference,
          failureReason: errorDetail,
        },
      });

      // Record Order API Log
      await recordOrderApiLog({
        orderId: order.id,
        provider: "CLICKYFIED",
        action: "SUBMIT_ORDER",
        endpoint: `${config.clickyfied.baseUrl || DEFAULT_CLICKYFIED_SANDBOX_URL}/api/public/v1/orders`,
        method: "POST",
        requestPayload: submitPayload,
        responsePayload: submitRes.raw,
        statusCode: 200,
        success: !hasErrors,
        errorMessage: errorDetail,
        providerReference: providerRef,
        durationMs,
      });

      // Dispatched to Clickyfied: advance to PROCESSING (or REFUNDED if filtered out/immediately resolved as failed)
      const targetStatus: "PENDING" | "PROCESSING" | "SUCCESS" | "FAILED" | "CANCELLED" | "REFUNDED" =
        isFilteredOut
          ? "REFUNDED"
          : ["SUCCESS", "CANCELLED", "REFUNDED"].includes(mappedStatus)
          ? mappedStatus
          : mappedStatus === "FAILED"
          ? "REFUNDED"
          : "PROCESSING";

      if (targetStatus !== order.status) {
        await changeOrderStatus(
          order.id,
          targetStatus,
          isFilteredOut
            ? `Order blocked by provider: ${filteredReason} (automated refund)`
            : targetStatus === "REFUNDED"
            ? `Delivery failed on provider (${rawStatus || mappedStatus}) - automated refund`
            : `Dispatched for automated delivery (Order: ${orderId}, Status: ${rawStatus || targetStatus})`,
          { id: "system", label: "Automated System" },
          { force: true }
        );
      } else {
        await prisma.orderStatusHistory.create({
          data: {
            orderId: order.id,
            status: order.status,
            previousStatus: order.status,
            note: isFilteredOut
              ? `Order blocked by provider: ${filteredReason}`
              : `Dispatched for automated delivery (Order: ${orderId}, Status: ${rawStatus || targetStatus})`,
            changedBy: "Automated System",
          },
        });
      }

      return {
        success: !hasErrors,
        provider: "CLICKYFIED",
        providerReference: providerRef,
        status: targetStatus,
        filteredOutEntries: filteredOutList,
        raw: submitRes,
        error: errorDetail || undefined,
      };
    } catch (err: any) {
      const durationMs = Date.now() - clickyfiedStartTime;
      const rawErrMsg = err?.message || "Failed to dispatch order";
      const errFilteredList: ClickyfiedFilteredOutEntry[] = Array.isArray(err?.filteredOutEntries)
        ? err.filteredOutEntries
        : [];
      const matchedErrFiltered = errFilteredList.length > 0 ? errFilteredList[0] : null;

      const isBlocked =
        err?.isAllBlocked ||
        errFilteredList.length > 0 ||
        (typeof rawErrMsg === "string" &&
          (rawErrMsg.toLowerCase().includes("all submitted entries are blocked") ||
            rawErrMsg.toLowerCase().includes("number is blocked") ||
            rawErrMsg.toLowerCase().includes("entries are blocked and were filtered out") ||
            rawErrMsg.toLowerCase().includes("filtered out")));

      const filterReason = matchedErrFiltered?.reason;
      const errMsg = filterReason
        ? `Filtered out by provider: ${filterReason}`
        : isBlocked
        ? `Blocked by provider: ${rawErrMsg}`
        : sanitizeCustomerFacingText(rawErrMsg) || "Delivery processing failed";

      await prisma.order.update({
        where: { id: order.id },
        data: {
          failureReason: errMsg,
          ...(isBlocked ? { status: "FAILED" } : {}),
        },
      });

      if (isBlocked) {
        const filterType = matchedErrFiltered?.type || matchedErrFiltered?.filter;
        if (filterType !== "duplicate") {
          try {
            const { recordUnverifiedMtnNumber } = await import("../mtn-verification");
            await recordUnverifiedMtnNumber({ number: order.phoneNumber });
            const canonical = normalizeGhanaPhoneNumber(order.phoneNumber);
            await prisma.blockedMtnNumber.updateMany({
              where: { normalizedNumber: canonical },
              data: { status: "REJECTED" },
            });
            await prisma.acceptedMtnNumber.deleteMany({
              where: { normalizedNumber: canonical },
            });
          } catch {}
        }
      }

      await recordOrderApiLog({
        orderId: order.id,
        provider: "CLICKYFIED",
        action: "SUBMIT_ORDER",
        endpoint: err?.endpoint || err?.url || `${config.clickyfied.baseUrl || DEFAULT_CLICKYFIED_SANDBOX_URL}/api/public/v1/orders`,
        method: "POST",
        requestPayload: submitPayload,
        responsePayload: err?.rawResponse || err?.rawText || (err?.errors ? { errors: err.errors } : { error: errMsg }),
        statusCode: err?.status || 500,
        success: false,
        errorMessage: errMsg,
        providerReference: submitPayload?.externalReference ? `CLICKYFIED:${submitPayload.externalReference}` : null,
        durationMs,
      });

      await prisma.orderStatusHistory.create({
        data: {
          orderId: order.id,
          status: isBlocked ? "FAILED" : order.status,
          previousStatus: order.status,
          note: isBlocked ? `Dispatch rejected: ${errMsg}` : `Dispatch failed: ${errMsg}`,
          changedBy: "Automated System",
        },
      });
      return {
        success: false,
        provider: "CLICKYFIED",
        error: errMsg,
      };
    }
  }

  // -------------------------------------------------------------------------
  // Dispatched to GHCONNECT
  // -------------------------------------------------------------------------
  if (provider === "GHCONNECT") {
    if (!config.ghconnect?.enabled) {
      return {
        success: false,
        provider: "GHCONNECT",
        error: "GHConnect integration is disabled in settings.",
      };
    }
    if (!config.ghconnect?.apiKey) {
      return {
        success: false,
        provider: "GHCONNECT",
        error: "GHConnect API key is not configured.",
      };
    }

    const client = new GhconnectClient(config.ghconnect);
    const ghcStartTime = Date.now();
    let purchasePayload: any = null;

    // Detect if this is an AirtelTigo iShare order or general bundle order (MTN, Telecel, AT Big Time)
    const net = (order.network || "").trim().toUpperCase();
    const pkgName = (order.dataPackage?.name || order.dataPackage?.description || "").trim().toUpperCase();

    const isBigTime =
      net === "AIRTELTIGO_BIGTIME" ||
      net === "AT_BIGTIME" ||
      net.includes("BIGTIME") ||
      pkgName.includes("BIGTIME") ||
      pkgName.includes("BIG TIME");

    const isIshare =
      !isBigTime &&
      (net === "AIRTELTIGO_ISHARE" ||
        net === "AT_ISHARE" ||
        net.includes("ISHARE") ||
        pkgName.includes("ISHARE") ||
        pkgName.includes("I-SHARE") ||
        net === "AIRTELTIGO" ||
        net === "AT");

    // GHConnect references work reliably with clean numeric timestamps + order ID
    const externalRef = `${Date.now()}${String(order.id).padStart(4, "0")}`;
    const formattedPhone = formatGhconnectPhone(order.phoneNumber);
    const endpointUsed = `${config.ghconnect.baseUrl || DEFAULT_GHCONNECT_BASE_URL}${
      isIshare ? "/v1/createIshareBundleOrder" : "/v1/purchaseBundle"
    }`;
    const actionUsed = isIshare ? "SUBMIT_ISHARE_ORDER" : "SUBMIT_ORDER";

    try {
      let purchaseRes: any;

      if (isIshare) {
        // AirtelTigo iShare on GHConnect uses purchased gigabyte allocation
        // via POST /v1/createIshareBundleOrder with capacity in MB
        const capacityMb = Math.round(order.gbAmount * 1000);
        purchasePayload = {
          reference: externalRef,
          msisdn: formattedPhone,
          capacity: capacityMb,
        };

        purchaseRes = await client.createIshareBundleOrder({
          reference: externalRef,
          msisdn: formattedPhone,
          capacityMb,
        });
      } else {
        // General bundles (MTN, Telecel, AT Big Time) use wallet balance
        // via POST /v1/purchaseBundle with capacity in GB
        let ghcNetwork = "mtn";
        if (net.includes("TELECEL") || net.includes("VODAFONE")) {
          ghcNetwork = "telecel";
        } else if (isBigTime) {
          ghcNetwork = "atbigtime";
        } else if (net.includes("MTN")) {
          ghcNetwork = "mtn";
        } else {
          ghcNetwork = net.toLowerCase();
        }

        purchasePayload = {
          network: ghcNetwork,
          reference: externalRef,
          msisdn: formattedPhone,
          capacity: order.gbAmount,
        };

        purchaseRes = await client.purchaseBundle(purchasePayload);
      }

      const durationMs = Date.now() - ghcStartTime;
      const returnedRef = purchaseRes.reference || externalRef;
      const providerRef = `GHC:${returnedRef}`;

      // Update provider reference
      await prisma.order.update({
        where: { id: order.id },
        data: {
          providerReference: providerRef,
          failureReason: null,
        },
      });

      // Record Order API Log
      await recordOrderApiLog({
        orderId: order.id,
        provider: "GHCONNECT",
        action: actionUsed,
        endpoint: endpointUsed,
        method: "POST",
        requestPayload: purchasePayload,
        responsePayload: purchaseRes.raw,
        statusCode: 200,
        success: true,
        providerReference: providerRef,
        durationMs,
      });

      const resStatus = (purchaseRes.status || "").toLowerCase();
      if (resStatus === "completed" || resStatus === "success" || resStatus === "delivered") {
        await changeOrderStatus(
          order.id,
          "SUCCESS",
          `Fulfilled instantly via GHConnect API (ref: ${returnedRef})`,
          { id: "system", label: "GHConnect API" },
          { force: true }
        );
      } else if (resStatus === "failed" || resStatus === "rejected" || resStatus === "error" || resStatus === "refunded") {
        await changeOrderStatus(
          order.id,
          "REFUNDED",
          `Failed via GHConnect API (${purchaseRes.message || resStatus}) - automated refund`,
          { id: "system", label: "GHConnect API" },
          { force: true }
        );
      } else {
        await changeOrderStatus(
          order.id,
          "PROCESSING",
          `Dispatched via GHConnect API (ref: ${returnedRef})`,
          { id: "system", label: "GHConnect API" },
          { force: true }
        );
      }

      return {
        success: true,
        provider: "GHCONNECT",
        providerReference: providerRef,
        status: resStatus === "completed" || resStatus === "success" ? "SUCCESS" : "PROCESSING",
        raw: purchaseRes.raw,
      };
    } catch (err: any) {
      const durationMs = Date.now() - ghcStartTime;
      const errMsg = err?.message || "Failed to dispatch order to GHConnect";

      await prisma.order.update({
        where: { id: order.id },
        data: { failureReason: errMsg },
      });

      await recordOrderApiLog({
        orderId: order.id,
        provider: "GHCONNECT",
        action: actionUsed,
        endpoint: endpointUsed,
        method: "POST",
        requestPayload: purchasePayload,
        responsePayload: err?.rawResponse || err?.rawText || { error: errMsg },
        statusCode: err?.status || 500,
        success: false,
        errorMessage: errMsg,
        durationMs,
      });

      await prisma.orderStatusHistory.create({
        data: {
          orderId: order.id,
          status: order.status,
          previousStatus: order.status,
          note: `GHConnect dispatch failed: ${errMsg}`,
          changedBy: "GHConnect API",
        },
      });

      return {
        success: false,
        provider: "GHCONNECT",
        error: errMsg,
      };
    }
  }

  // -------------------------------------------------------------------------
  // Dispatched to BIGWIN_TELECEL (bigwinportal.com dedicated portal for Telecel)
  // -------------------------------------------------------------------------
  if (provider === "BIGWIN_TELECEL") {
    if (!config.bigwinTelecel?.enabled) {
      return {
        success: false,
        provider: "BIGWIN_TELECEL",
        error: "Bigwin Telecel integration is disabled in settings.",
      };
    }
    if (!config.bigwinTelecel?.apiKey) {
      return {
        success: false,
        provider: "BIGWIN_TELECEL",
        error: "Bigwin Telecel API key is not configured.",
      };
    }

    const client = new BigwinTelecelClient(config.bigwinTelecel);
    const bwtelStartTime = Date.now();
    const orderRef = `TSK-${order.id}`;
    let sendPayload: any = null;

    try {
      sendPayload = {
        phone: order.phoneNumber,
        dataGB: order.gbAmount,
        reference: orderRef,
      };

      const sendRes = await client.sendDataBundle(sendPayload);
      const durationMs = Date.now() - bwtelStartTime;
      const txnId = sendRes.transactionId || orderRef;
      const providerRef = `BWTEL:${txnId}#${orderRef}`;

      // Update order provider reference
      await prisma.order.update({
        where: { id: order.id },
        data: {
          providerReference: providerRef,
          failureReason: null,
        },
      });

      // Record Order API Log
      await recordOrderApiLog({
        orderId: order.id,
        provider: "BIGWIN_TELECEL",
        action: "SUBMIT_ORDER",
        endpoint: `${config.bigwinTelecel.baseUrl || DEFAULT_BIGWIN_TELECEL_BASE_URL}/api/v1/share/send`,
        method: "POST",
        requestPayload: sendPayload,
        responsePayload: sendRes.raw,
        statusCode: 200,
        success: sendRes.success,
        providerReference: providerRef,
        durationMs,
      });

      const resStatus = (sendRes.status || "").toLowerCase();
      if (resStatus === "success" || resStatus === "completed" || resStatus === "delivered") {
        await changeOrderStatus(
          order.id,
          "SUCCESS",
          `Fulfilled instantly via Bigwin Telecel API (ref: ${orderRef}, txn: ${txnId})`,
          { id: "system", label: "Bigwin Telecel API" },
          { force: true }
        );
      } else if (resStatus === "failed" || resStatus === "error" || resStatus === "refunded") {
        await changeOrderStatus(
          order.id,
          "REFUNDED",
          `Failed via Bigwin Telecel API (${sendRes.message || "Failed"}) - automated refund`,
          { id: "system", label: "Bigwin Telecel API" },
          { force: true }
        );
      } else {
        await changeOrderStatus(
          order.id,
          "PROCESSING",
          `Dispatched via Bigwin Telecel API (ref: ${orderRef}, txn: ${txnId})`,
          { id: "system", label: "Bigwin Telecel API" },
          { force: true }
        );
      }

      return {
        success: sendRes.success,
        provider: "BIGWIN_TELECEL",
        providerReference: providerRef,
        status: resStatus === "success" ? "SUCCESS" : "PROCESSING",
        raw: sendRes.raw,
      };
    } catch (err: any) {
      const durationMs = Date.now() - bwtelStartTime;
      const errMsg = err?.message || "Failed to dispatch order to Bigwin Telecel";

      await prisma.order.update({
        where: { id: order.id },
        data: { failureReason: errMsg },
      });

      await recordOrderApiLog({
        orderId: order.id,
        provider: "BIGWIN_TELECEL",
        action: "SUBMIT_ORDER",
        endpoint: `${config.bigwinTelecel.baseUrl || DEFAULT_BIGWIN_TELECEL_BASE_URL}/api/v1/share/send`,
        method: "POST",
        requestPayload: sendPayload,
        responsePayload: err?.rawResponse || err?.rawText || { error: errMsg },
        statusCode: err?.status || 500,
        success: false,
        errorMessage: errMsg,
        durationMs,
      });

      await prisma.orderStatusHistory.create({
        data: {
          orderId: order.id,
          status: order.status,
          previousStatus: order.status,
          note: `Bigwin Telecel dispatch failed: ${errMsg}`,
          changedBy: "Bigwin Telecel API",
        },
      });

      return {
        success: false,
        provider: "BIGWIN_TELECEL",
        error: errMsg,
      };
    }
  }

  // -------------------------------------------------------------------------
  // Dispatched to ADHGROUP (https://www.adhgroupgh.com/api/v1)
  // -------------------------------------------------------------------------
  if (provider === "ADHGROUP") {
    if (!config.adhgroup.enabled) {
      return {
        success: false,
        provider: "ADHGROUP",
        error: "ADH Group integration is disabled in settings.",
      };
    }

    const client = new AdhgroupClient(config.adhgroup);
    const adhStartTime = Date.now();
    const networkPath = mapNetworkToAdhgroupPath(order.network);
    const offerSlug =
      networkPath === "mtn"
        ? config.adhgroup.mtnOfferSlug
        : networkPath === "telecel"
        ? config.adhgroup.telecelOfferSlug
        : config.adhgroup.atOfferSlug;
    const baseUrl = config.adhgroup.baseUrl || DEFAULT_ADHGROUP_BASE_URL;

    // For MTN orders, pre-validate recipient (non-billable) to catch unverified/restricted numbers cleanly
    if (networkPath === "mtn") {
      try {
        const check = await client.validateRecipient({
          phone: order.phoneNumber,
          network: "MTN",
          offerSlug: offerSlug || undefined,
        });
        if (!check.eligible) {
          const rejectReason = check.reason || check.code || "Number not verified / restricted on ADH Group";
          await prisma.order.update({
            where: { id: order.id },
            data: {
              status: "PENDING",
              providerReference: "ADH_REJECTED",
              failureReason: `ADH Group MTN Rejection: ${rejectReason}`,
            },
          });
          await prisma.orderStatusHistory.create({
            data: {
              orderId: order.id,
              status: "PENDING",
              previousStatus: order.status,
              note: `ADH Group MTN rejection (${check.code || "RESTRICTED"}): ${rejectReason}`,
              changedBy: "ADH Group API",
            },
          });
          await recordOrderApiLog({
            orderId: order.id,
            provider: "ADHGROUP",
            action: "VALIDATE_RECIPIENT",
            endpoint: `${baseUrl}/orders/validate-recipient`,
            method: "POST",
            requestPayload: { phone: order.phoneNumber, network: "MTN", offerSlug: offerSlug || undefined },
            responsePayload: check.raw,
            statusCode: 200,
            success: false,
            errorMessage: `MTN Rejection: ${rejectReason}`,
            durationMs: Date.now() - adhStartTime,
          });
          return {
            success: false,
            provider: "ADHGROUP",
            status: "PENDING",
            error: `ADH Group MTN Rejection: ${rejectReason}`,
            raw: check.raw,
          };
        }
      } catch (valErr: any) {
        // If validation endpoint fails transiently (e.g. timeout), continue to order placement
        // which will still enforce MTN restrictions if applicable.
        console.warn(`[ADHGROUP] validateRecipient warning for order #${order.id}:`, valErr?.message);
      }
    }

    const reqPayload = {
      network: order.network,
      gbAmount: order.gbAmount,
      phone: order.phoneNumber,
      offerSlug: offerSlug || undefined,
      metadata: { orderId: order.id },
    };

    try {
      const res = await client.placeSingleDataOrder(reqPayload);
      const adhOrderId =
        res.order?.orderId ||
        res.orderId ||
        res.order?.reference ||
        res.reference ||
        "";

      if (
        networkPath === "mtn" &&
        (!adhOrderId || (Array.isArray(res.skipped) && res.skipped.length > 0))
      ) {
        const skipReason =
          res.skipped?.[0]?.reason ||
          res.skipped?.[0]?.code ||
          res.message ||
          "MTN recipient skipped/rejected by ADH Group";
        await prisma.order.update({
          where: { id: order.id },
          data: {
            status: "PENDING",
            providerReference: "ADH_REJECTED",
            failureReason: `ADH Group MTN Rejection: ${skipReason}`,
          },
        });
        await prisma.orderStatusHistory.create({
          data: {
            orderId: order.id,
            status: "PENDING",
            previousStatus: order.status,
            note: `ADH Group MTN rejection: ${skipReason}`,
            changedBy: "ADH Group API",
          },
        });
        await recordOrderApiLog({
          orderId: order.id,
          provider: "ADHGROUP",
          action: "DISPATCH_ORDER",
          endpoint: `${baseUrl}/order/${networkPath}`,
          method: "POST",
          requestPayload: reqPayload,
          responsePayload: res,
          statusCode: 200,
          success: false,
          errorMessage: `MTN Rejection: ${skipReason}`,
          durationMs: Date.now() - adhStartTime,
        });
        return {
          success: false,
          provider: "ADHGROUP",
          status: "PENDING",
          error: `ADH Group MTN Rejection: ${skipReason}`,
          raw: res,
        };
      }

      if (!adhOrderId) {
        throw new Error(res.message || res.error || "ADH Group did not return an orderId");
      }

      const providerRef = `ADH:${adhOrderId}`;
      await prisma.order.update({
        where: { id: order.id },
        data: {
          providerReference: providerRef,
          status: "PROCESSING",
          failureReason: null,
        },
      });
      await prisma.orderStatusHistory.create({
        data: {
          orderId: order.id,
          status: "PROCESSING",
          previousStatus: order.status,
          note: `Dispatched to ADH Group (ID: ${adhOrderId})`,
          changedBy: "ADH Group API",
        },
      });
      await recordOrderApiLog({
        orderId: order.id,
        provider: "ADHGROUP",
        action: "DISPATCH_ORDER",
        endpoint: `${baseUrl}/order/${networkPath}`,
        method: "POST",
        requestPayload: reqPayload,
        responsePayload: res,
        statusCode: 201,
        success: true,
        durationMs: Date.now() - adhStartTime,
      });

      return {
        success: true,
        provider: "ADHGROUP",
        providerReference: providerRef,
        status: "PROCESSING",
        price: res.order?.price ?? res.price ?? res.amount,
        raw: res,
      };
    } catch (err: any) {
      const errMsg = err?.message || "ADH Group dispatch error";

      if (networkPath === "mtn" && isAdhgroupMtnRejectionError(err)) {
        await prisma.order.update({
          where: { id: order.id },
          data: {
            status: "PENDING",
            providerReference: "ADH_REJECTED",
            failureReason: `ADH Group MTN Rejection: ${errMsg}`,
          },
        });
        await prisma.orderStatusHistory.create({
          data: {
            orderId: order.id,
            status: "PENDING",
            previousStatus: order.status,
            note: `ADH Group MTN rejection: ${errMsg}`,
            changedBy: "ADH Group API",
          },
        });
        await recordOrderApiLog({
          orderId: order.id,
          provider: "ADHGROUP",
          action: "DISPATCH_ORDER",
          endpoint: `${baseUrl}/order/${networkPath}`,
          method: "POST",
          requestPayload: reqPayload,
          responsePayload: err?.rawResponse || { error: errMsg },
          statusCode: err?.status || 400,
          success: false,
          errorMessage: `MTN Rejection: ${errMsg}`,
          durationMs: Date.now() - adhStartTime,
        });
        return {
          success: false,
          provider: "ADHGROUP",
          status: "PENDING",
          error: `ADH Group MTN Rejection: ${errMsg}`,
          raw: err?.rawResponse,
        };
      }

      await recordOrderApiLog({
        orderId: order.id,
        provider: "ADHGROUP",
        action: "DISPATCH_ORDER",
        endpoint: `${baseUrl}/order/${networkPath}`,
        method: "POST",
        requestPayload: reqPayload,
        responsePayload: err?.rawResponse || { error: errMsg },
        statusCode: err?.status || 500,
        success: false,
        errorMessage: errMsg,
        durationMs: Date.now() - adhStartTime,
      });

      await prisma.order.update({
        where: { id: order.id },
        data: { failureReason: `ADH Group Error: ${errMsg}` },
      });

      await prisma.orderStatusHistory.create({
        data: {
          orderId: order.id,
          status: order.status,
          previousStatus: order.status,
          note: `ADH Group dispatch failed: ${errMsg}`,
          changedBy: "ADH Group API",
        },
      });

      return {
        success: false,
        provider: "ADHGROUP",
        error: errMsg,
      };
    }
  }

  return { success: false, provider: "MANUAL", error: `Unknown provider: ${provider}` };
}

/**
 * Normalizes a Ghanaian phone number to its last 9 digits for robust matching across
 * international (+233), national (0), and plain formats.
 */
export function normalizePhoneLast9(phone: string | null | undefined): string {
  if (!phone) return "";
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 9 ? digits.slice(-9) : digits;
}

/**
 * Maps Clickyfied statuses and entry summaries to Tskconnect internal order statuses:
 * - Clickify pending / accepted / submitted / queued -> "PENDING"
 * - Clickify processing / in_progress / sending -> "PROCESSING"
 * - Clickify completed / delivered / sent / processed / success -> "SUCCESS"
 * - Clickify failed / rejected / error / unsuccessful -> "FAILED"
 * - Clickify cancelled / canceled -> "CANCELLED"
 */
export function mapClickyfiedStatus(
  rawStatus: string | null | undefined,
  entrySummary?: {
    total?: number;
    pending?: number;
    processing?: number;
    sent?: number;
    error?: number;
  } | null,
  processedAt?: string | Date | null
): "PENDING" | "PROCESSING" | "SUCCESS" | "FAILED" | "CANCELLED" | "REFUNDED" {
  const s = (rawStatus || "").trim().toLowerCase();

  // 1. Terminal statuses (completed / delivered / sent / processed / success)
  if (["completed", "delivered", "sent", "processed", "success"].includes(s)) {
    return "SUCCESS";
  }
  // When provider reports failed, rejected, error, unsuccessful, or refunded -> auto-refund!
  if (["failed", "rejected", "error", "unsuccessful", "refunded"].includes(s)) {
    return "REFUNDED";
  }
  if (["cancelled", "canceled"].includes(s)) {
    return "REFUNDED";
  }

  // 2. Direct 1-to-1 match with Clickyfied's primary status
  if (["processing", "in_progress", "sending", "in-progress"].includes(s)) {
    return "PROCESSING";
  }
  if (["pending", "accepted", "submitted", "queued", "created"].includes(s)) {
    // If Clickyfied reported pending/accepted, but entrySummary indicates some or all have begun processing:
    if (entrySummary && typeof entrySummary.total === "number" && entrySummary.total > 0) {
      if ((entrySummary.processing ?? 0) > 0 || (entrySummary.sent ?? 0) > 0) {
        return "PROCESSING";
      }
    }
    return "PENDING";
  }

  // 3. Fallback to entrySummary if rawStatus was empty or unrecognized
  if (entrySummary && typeof entrySummary.total === "number" && entrySummary.total > 0) {
    const total = entrySummary.total;
    const sent = entrySummary.sent ?? 0;
    const error = entrySummary.error ?? 0;
    const processing = entrySummary.processing ?? 0;

    if (sent >= total) return "SUCCESS";
    if (error >= total) return "REFUNDED";
    if (processing > 0 || sent > 0) return "PROCESSING";
    return "PENDING";
  }

  if (processedAt && !["failed", "rejected", "error", "unsuccessful", "cancelled", "canceled", "refunded"].includes(s)) {
    return "SUCCESS";
  }

  return "PENDING";
}

/**
 * Automatically splits any OrderBatch where orders were dispatched across multiple distinct
/**
 * Maintenance & Reconciliation:
 * Reconciles OrderBatch records, ensuring their recipient counts, total GB, total amount,
 * and batch status are strictly accurate based on their child orders.
 * Also cleans up any empty ghost batches (0 orders) left behind.
 * 
 * Crucially: User-created OrderBatches are NEVER split into chunks or modified!
 * The user sees their submission as one single batch order.
 */
/**
 * Self-healing: Detects and recovers any MTN orders that are marked PROCESSING
 * but were never accepted or submitted to Clickyfied (i.e. providerReference is null,
 * empty, a batch code, or missing Clickyfied's "order-" prefix).
 */
export async function recoverStrandedMtnOrders(): Promise<{ recoveredCount: number; recoveredGb: number }> {
  try {
    const routerConfig = await getProviderRoutingConfig();
    if (!routerConfig.enabled || !routerConfig.clickyfied.enabled) {
      return { recoveredCount: 0, recoveredGb: 0 };
    }

    // 1. Auto-heal: restore any orders that belong to an ExportBatch and were mistakenly reverted to PENDING
    const misclassifiedExported = await prisma.order.findMany({
      where: {
        exportBatchId: { not: null },
        status: "PENDING",
      },
      select: { id: true, batchId: true },
    });

    if (misclassifiedExported.length > 0) {
      const expIds = misclassifiedExported.map((o) => o.id);
      await prisma.order.updateMany({
        where: { id: { in: expIds } },
        data: { status: "PROCESSING" },
      });
      const expBatchIds = Array.from(
        new Set(misclassifiedExported.map((o) => o.batchId).filter(Boolean))
      ) as string[];
      const { recomputeBatchStatus } = await import("../orders");
      for (const bId of expBatchIds) {
        await recomputeBatchStatus(bId).catch(() => {});
      }
      console.log(`[recoverStrandedMtnOrders] Auto-healed ${expIds.length} exported orders back to PROCESSING.`);
    }

    // 2. Query processing MTN orders that were NOT exported via Excel and have been stuck for > 15 minutes
    const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);
    const processingMtnOrders = await prisma.order.findMany({
      where: {
        status: "PROCESSING",
        network: { equals: "MTN", mode: "insensitive" },
        exportBatchId: null,
        updatedAt: { lte: fifteenMinutesAgo },
      },
      select: {
        id: true,
        batchId: true,
        gbAmount: true,
        providerReference: true,
        externalReference: true,
        exportBatchId: true,
        exportCount: true,
        updatedAt: true,
      },
    });

    const isClickyfiedMtnActive = routerConfig.networkRoutes["MTN"] === "CLICKYFIED";

    // Check if any of these orders actually have a valid batch code on Clickyfied
    const { ClickyfiedClient } = await import("./clickyfied");
    let clickyfiedClient: any = null;
    if (routerConfig.clickyfied && routerConfig.clickyfied.apiKey) {
      clickyfiedClient = new ClickyfiedClient(routerConfig.clickyfied);
    }

    const actuallyStranded: typeof processingMtnOrders = [];

    for (const o of processingMtnOrders) {
      if (o.exportBatchId || (o.exportCount ?? 0) > 0) continue;
      const ref = (o.providerReference || "").trim();
      const extRef = (o.externalReference || "").trim();

      // Never touch orders belonging to other providers or manual holds
      if (
        ref.startsWith("ADH:") ||
        ref.startsWith("ADH_REJECTED") ||
        ref.startsWith("BIGWIN:") ||
        ref.startsWith("GHC:") ||
        ref.startsWith("BWTEL:") ||
        ref.startsWith("UNVERIFIED_HOLD") ||
        ref.startsWith("CLICKYFIED_MANUAL_HOLD")
      ) {
        continue;
      }

      // If it already has a canonical Clickyfied order ID, it is NOT stranded
      if (ref.includes("order-")) continue;

      // If it has a batch code, check if Clickyfied actually received it before reverting
      const candidateCode = extRef.startsWith("CF-BATCH-")
        ? extRef
        : ref.includes("CF-BATCH-")
        ? ref.replace(/^.*(CF-BATCH-\w+).*$/, "$1")
        : null;

      if (candidateCode && clickyfiedClient) {
        try {
          const canonicalId = await clickyfiedClient.resolveCanonicalOrderId(candidateCode);
          if (canonicalId && canonicalId.startsWith("order-")) {
            // It is actually on Clickyfied! Update providerReference instead of reverting to PENDING
            await prisma.order.update({
              where: { id: o.id },
              data: { providerReference: `CLICKYFIED:${canonicalId}` },
            });
            continue;
          }
        } catch {
          // If check fails, continue
        }
      }

      // If providerReference is a temporary claim token/batch ref, or empty while Clickyfied is active for MTN
      if (
        ref.startsWith("CLICKYFIED_CLAIMED") ||
        ref.includes("CF-BATCH-") ||
        extRef.startsWith("CF-BATCH-") ||
        (isClickyfiedMtnActive && (!ref || ref === ""))
      ) {
        actuallyStranded.push(o);
      }
    }

    if (actuallyStranded.length === 0) {
      return { recoveredCount: 0, recoveredGb: 0 };
    }

    const ids = actuallyStranded.map((o) => o.id);
    const totalGb = actuallyStranded.reduce((sum, o) => sum + o.gbAmount, 0);

    console.warn(`[recoverStrandedMtnOrders] Automatically recovering ${actuallyStranded.length} stranded MTN orders (${totalGb} GB).`);

    await prisma.order.updateMany({
      where: { id: { in: ids } },
      data: {
        status: "PENDING",
        providerReference: "CLICKYFIED_MANUAL_HOLD:STRANDED",
        failureReason: "Self-healing: Reverted stranded order from PROCESSING to PENDING (missing valid Clickyfied order reference). Held for manual fulfillment.",
      },
    });

    // Create history entries
    await prisma.orderStatusHistory.createMany({
      data: actuallyStranded.map((o) => ({
        orderId: o.id,
        status: "PENDING",
        previousStatus: "PROCESSING",
        note: `Self-healing: Reverted stranded order from PROCESSING to PENDING (was missing valid Clickyfied order reference). Held for manual fulfillment.`,
        changedBy: "System Self-Healing",
      })),
    }).catch(() => {});

    // Recompute parent batch statuses
    const batchIds = Array.from(
      new Set(actuallyStranded.map((o) => o.batchId).filter(Boolean))
    ) as string[];
    const { recomputeBatchStatus } = await import("../orders");
    for (const bId of batchIds) {
      await recomputeBatchStatus(bId).catch(() => {});
    }

    return { recoveredCount: actuallyStranded.length, recoveredGb: totalGb };
  } catch (err) {
    console.error("[recoverStrandedMtnOrders] Error:", err);
    return { recoveredCount: 0, recoveredGb: 0 };
  }
}

export async function splitMultiDispatchBatches(): Promise<void> {
  try {
    // 1. Recover any stranded orders FIRST so they don't get blocked
    await recoverStrandedMtnOrders();

    // 2. Only inspect recent in-flight or pending batches to keep performance instantaneous
    const activeBatches = await prisma.orderBatch.findMany({
      where: {
        status: { in: ["PENDING", "PROCESSING"] },
      },
      include: {
        _count: { select: { orders: true } },
      },
      take: 50,
      orderBy: { createdAt: "desc" },
    });

    for (const b of activeBatches) {
      const actualCount = b._count.orders;
      if (actualCount === 0) {
        // Delete ghost batch with 0 orders so it doesn't show with an empty recipients modal
        await prisma.orderBatch.delete({ where: { id: b.id } }).catch(() => {});
      } else {
        const aggregates = await prisma.order.aggregate({
          where: { batchId: b.id },
          _sum: { gbAmount: true, amount: true },
        });
        const currentGb = aggregates._sum.gbAmount || 0;
        const currentAmt = aggregates._sum.amount || 0;

        if (actualCount !== b.totalRecipients || currentGb !== b.totalGb || currentAmt !== b.totalAmount) {
          await prisma.orderBatch.update({
            where: { id: b.id },
            data: {
              totalRecipients: actualCount,
              totalGb: currentGb,
              totalAmount: currentAmt,
            },
          });
        }
        const { recomputeBatchStatus } = await import("../orders");
        await recomputeBatchStatus(b.id);
      }
    }

    // 3. Reconcile any dispatched Clickyfied orders that were confirmed sent but left in PENDING
    const staleDispatchedOrders = await prisma.order.findMany({
      where: {
        status: "PENDING",
        providerReference: { startsWith: "CLICKYFIED:order-" },
      },
      select: { id: true, batchId: true },
    });
    if (staleDispatchedOrders.length > 0) {
      const ids = staleDispatchedOrders.map((o) => o.id);
      await prisma.order.updateMany({
        where: { id: { in: ids } },
        data: { status: "PROCESSING" },
      });
      const batchIds = Array.from(
        new Set(staleDispatchedOrders.map((o) => o.batchId).filter(Boolean))
      ) as string[];
      const { recomputeBatchStatus } = await import("../orders");
      for (const bId of batchIds) {
        await recomputeBatchStatus(bId);
      }
    }
  } catch (err) {
    console.error("[splitMultiDispatchBatches] Error:", err);
  }
}

// In-memory set to prevent concurrent requests to the same order
const syncingOrders = new Set<number>();
// Cache of last checked timestamp per order to respect Clickify rate limit (120s)
const lastCheckedOrders = new Map<number, number>();
// Cache of last checked timestamp per provider batch/order ID to avoid duplicate batch hits (120s)
const lastCheckedProviderBatches = new Map<string, number>();
// Active in-flight promises per providerId to eliminate simultaneous duplicate requests
const inFlightProviderSync = new Map<string, Promise<{ changed: boolean; previousStatus?: string; newStatus?: string; error?: string }>>();
// Cache of last checked timestamp per delivery report (120s)
const lastCheckedReports = new Map<string, number>();

export const CLICKYFIED_POLL_INTERVAL_MS = 60_000; // 60 seconds default (1 minute per Clickyfied requirement)

/**
 * Synchronizes an order's status with Clickyfied provider API.
 * Updates the database order if the status has changed.
 */
export async function syncClickyfiedOrder(
  orderIdOrRecord: number | {
    id: number;
    status: string;
    providerReference: string | null;
    updatedAt: Date;
    externalReference?: string | null;
    phoneNumber?: string;
    gbAmount?: number;
  },
  actorLabel = "System Sync",
  options: { forceCheck?: boolean } = {}
): Promise<{ changed: boolean; previousStatus?: string; newStatus?: string; error?: string }> {
  const orderId = typeof orderIdOrRecord === "number" ? orderIdOrRecord : orderIdOrRecord.id;

  if (syncingOrders.has(orderId)) {
    return { changed: false };
  }

  // If poller is disabled in settings, do NOT perform automated background or on-demand sync
  if (!options.forceCheck) {
    const pollerSetting = await prisma.systemSetting.findUnique({
      where: { key: "provider_sync_poller_enabled" },
    });
    if (pollerSetting && pollerSetting.value === "false") {
      return { changed: false };
    }
  }

  const pollerIntervalSetting = await prisma.systemSetting.findUnique({
    where: { key: "provider_sync_poller_interval_seconds" },
  });
  const configuredIntervalMs = pollerIntervalSetting?.value
    ? Math.max(15, parseInt(pollerIntervalSetting.value, 10)) * 1000
    : CLICKYFIED_POLL_INTERVAL_MS;

  const now = Date.now();
  const lastChecked = lastCheckedOrders.get(orderId) || 0;
  if (!options.forceCheck && now - lastChecked < configuredIntervalMs) {
    return { changed: false };
  }

  syncingOrders.add(orderId);
  try {
    const order = typeof orderIdOrRecord === "number"
      ? await prisma.order.findUnique({ where: { id: orderId } })
      : orderIdOrRecord;

    if (!order) return { changed: false, error: "Order not found" };

    // Terminal statuses do not need further polling unless forceCheck is requested (e.g. recovering from provider halts)
    if (["SUCCESS", "CANCELLED", "REFUNDED"].includes(order.status)) {
      return { changed: false, newStatus: order.status };
    }
    if (order.status === "FAILED" && !options.forceCheck) {
      return { changed: false, newStatus: order.status };
    }

    let rawRef = (order.providerReference || "").replace("CLICKYFIED:", "").trim();
    let [providerId, orderEntryId] = rawRef ? rawRef.split(":") : ["", ""];
    if (!providerId || providerId === "BLOCKED") {
      if (order.externalReference && order.externalReference.startsWith("CF-BATCH-")) {
        providerId = order.externalReference;
      } else {
        return { changed: false };
      }
    }

    // In-flight deduplication: If this exact providerId is currently being fetched, join the active promise
    if (inFlightProviderSync.has(providerId)) {
      return inFlightProviderSync.get(providerId)!;
    }

    // Batch deduplication: If this exact providerId was already queried within the configured window, skip duplicate request
    const lastCheckedBatch = lastCheckedProviderBatches.get(providerId) || 0;
    if (!options.forceCheck && now - lastCheckedBatch < configuredIntervalMs) {
      lastCheckedOrders.set(orderId, now);
      return { changed: false };
    }

    lastCheckedOrders.set(orderId, now);
    lastCheckedProviderBatches.set(providerId, now);

    const syncExecution = (async () => {
      const config = await getProviderRoutingConfig();
      const client = new ClickyfiedClient(config.clickyfied);

      // Attempt to get order status; if it 404s (stored ID is our internal CF-BATCH- code, not Clickyfied's
      // canonical orderId), resolve via the order list by externalReference and retry once.
      let res: { status: string; raw: unknown };
      let resolvedProviderId = providerId;
      try {
        res = await client.getOrderStatus(providerId);
      } catch (fetchErr: any) {
        const is404 = fetchErr?.status === 404 || fetchErr?.message?.includes("404") || fetchErr?.message?.includes("not found");
        const externalRef = (order as any).externalReference || null;

        if (is404 && externalRef) {
          console.warn(`[ClickyfiedSync] getOrderStatus(${providerId}) returned 404. Attempting to resolve canonical orderId via externalReference=${externalRef}`);
          // Search Clickyfied order list (paginated up to 300) for our externalReference
          let resolvedId: string | null = null;
          try {
            for (const offset of [0, 100, 200]) {
              const listOrders = await client.listOrders(100, offset);
              if (listOrders.length === 0) break;
              const match = listOrders.find(
                (o: any) => o.externalReference === externalRef || o.externalReference === providerId
              );
              if (match?.orderId) {
                resolvedId = String(match.orderId);
                break;
              }
            }
          } catch (listErr: any) {
            console.error(`[ClickyfiedSync] Failed to resolve canonical orderId from list for externalRef=${externalRef}:`, listErr?.message);
          }

          if (resolvedId && resolvedId !== providerId) {
            console.log(`[ClickyfiedSync] Resolved canonical orderId: ${resolvedId} for externalRef=${externalRef}. Updating providerReference in DB.`);
            resolvedProviderId = resolvedId;
            lastCheckedProviderBatches.set(resolvedId, now);
            // Update all orders in this batch to use the canonical orderId
            try {
              await prisma.order.updateMany({
                where: {
                  OR: [
                    { providerReference: `CLICKYFIED:${providerId}` },
                    { providerReference: { startsWith: `CLICKYFIED:${providerId}:` } },
                    ...(externalRef ? [{ externalReference: externalRef }] : []),
                  ],
                  status: { in: ["PENDING", "PROCESSING"] },
                },
                data: {
                  providerReference: `CLICKYFIED:${resolvedId}`,
                },
              });
            } catch {}
            res = await client.getOrderStatus(resolvedId);
          } else {
            console.error(`[ClickyfiedSync] Could not resolve canonical orderId for ${providerId} / ${externalRef}. Sync skipped.`);
            throw fetchErr; // re-throw to be caught by the outer handler
          }
        } else {
          console.error(`[ClickyfiedSync] getOrderStatus(${providerId}) failed:`, fetchErr?.message || fetchErr?.status);
          throw fetchErr;
        }
      }

      const rawAny = res.raw as any;
      const summary = rawAny?.order?.entrySummary || rawAny?.entrySummary;
      const rawStatus = rawAny?.order?.status || res.status || rawAny?.status;
      const processedAt = rawAny?.order?.processedAt || rawAny?.processedAt;

      const overallTargetStatus = mapClickyfiedStatus(rawStatus, summary, processedAt);

      // Find all sister orders in our database that belong to this Clickyfied batch
      const linkedOrders = await prisma.order.findMany({
        where: {
          OR: [
            { providerReference: `CLICKYFIED:${providerId}` },
            { providerReference: { startsWith: `CLICKYFIED:${providerId}:` } },
            { providerReference: `CLICKYFIED:${resolvedProviderId}` },
            { providerReference: { startsWith: `CLICKYFIED:${resolvedProviderId}:` } },
            ...(order.externalReference ? [{ externalReference: order.externalReference }] : []),
            ...(rawAny?.order?.externalReference ? [{ externalReference: rawAny.order.externalReference }] : []),
            ...(rawAny?.externalReference ? [{ externalReference: rawAny.externalReference }] : []),
            { id: order.id },
          ],
        },
      });

      const entriesList: Array<any> =
        rawAny?.order?.entries || rawAny?.entries || rawAny?.data?.entries || [];

      const parsedEntries: Array<{
        id?: string | number;
        normPhone: string;
        allocationGb?: number;
        status?: string;
      }> = [];

      for (const e of entriesList) {
        const num = e.number || e.phoneNumber || e.phone || e.recipient || e.mobile || "";
        const norm = normalizePhoneLast9(String(num));
        const st = e.status || e.currentStatus || e.deliveryStatus || e.state;
        const eId = e.id ?? e.orderEntryId ?? e.entryId ?? e._id;
        const alloc = typeof e.allocationGB === "number" ? e.allocationGB : typeof e.allocationGb === "number" ? e.allocationGb : typeof e.allocation === "number" ? e.allocation : undefined;
        if (norm) {
          parsedEntries.push({
            id: eId !== undefined && eId !== null ? eId : undefined,
            normPhone: norm,
            allocationGb: alloc,
            status: st,
          });
        }
      }

      const canonicalOrderId = String(rawAny?.order?.orderId || rawAny?.orderId || providerId);

      let thisOrderChanged = false;
      let thisOrderNewStatus = order.status;
      const thisOrderPreviousStatus = order.status;

      // Track which entries in this batch have already been assigned to an order
      const claimedEntryIndices = new Set<number>();

      for (const ord of linkedOrders) {
        lastCheckedOrders.set(ord.id, now);

        const ordNormPhone = normalizePhoneLast9(ord.phoneNumber);
        const cachedParts = (ord.providerReference || "").replace("CLICKYFIED:", "").trim().split(":");
        const cachedEntryId = cachedParts.length >= 2 ? cachedParts[cachedParts.length - 1] : null;

        // 1. Primary match: Match on cached entry ID if present
        let matchedIdx = -1;
        if (cachedEntryId) {
          matchedIdx = parsedEntries.findIndex(
            (pe, idx) =>
              !claimedEntryIndices.has(idx) &&
              pe.id !== undefined &&
              String(pe.id) === String(cachedEntryId)
          );
        }

        // 2. Secondary match: Match on phone + matching allocationGB
        if (matchedIdx === -1) {
          matchedIdx = parsedEntries.findIndex(
            (pe, idx) =>
              !claimedEntryIndices.has(idx) &&
              pe.normPhone === ordNormPhone &&
              pe.allocationGb !== undefined &&
              Math.abs(pe.allocationGb - ord.gbAmount) <= 0.1
          );
        }

        // 3. Fallback match: First available matching phone
        if (matchedIdx === -1) {
          matchedIdx = parsedEntries.findIndex(
            (pe, idx) => !claimedEntryIndices.has(idx) && pe.normPhone === ordNormPhone
          );
        }

        const matchedEntry = matchedIdx !== -1 ? parsedEntries[matchedIdx] : null;
        if (matchedIdx !== -1) {
          claimedEntryIndices.add(matchedIdx);
        }

        const entryStatus = matchedEntry?.status;
        const eId = matchedEntry?.id;

        // Cache canonical orderId & entryId in providerReference (format CLICKYFIED:orderId:entryId)
        if (eId !== undefined && eId !== null) {
          const expectedRef = `CLICKYFIED:${canonicalOrderId}:${eId}`;
          if (ord.providerReference !== expectedRef) {
            await prisma.order
              .update({
                where: { id: ord.id },
                data: { providerReference: expectedRef },
              })
              .catch(() => {});
            ord.providerReference = expectedRef;
          }
        }

        let targetStatus: "PENDING" | "PROCESSING" | "SUCCESS" | "FAILED" | "CANCELLED" | "REFUNDED";
        if (entryStatus) {
          const mappedEntry = mapClickyfiedStatus(entryStatus);
          if (["SUCCESS", "FAILED", "CANCELLED", "REFUNDED"].includes(mappedEntry)) {
            targetStatus = mappedEntry;
          } else {
            // Any active entry in Clickyfied is PROCESSING
            targetStatus = "PROCESSING";
          }
        } else if (["SUCCESS", "FAILED", "CANCELLED", "REFUNDED"].includes(overallTargetStatus)) {
          targetStatus = overallTargetStatus;
        } else {
          targetStatus = "PROCESSING";
        }

        if (targetStatus && targetStatus !== ord.status) {
          if (targetStatus === "FAILED" || targetStatus === "REFUNDED") {
            await recordOrderApiLog({
              orderId: ord.id,
              provider: "CLICKYFIED",
              action: "SYNC_ORDER",
              endpoint: `${config.clickyfied.baseUrl || DEFAULT_CLICKYFIED_SANDBOX_URL}/api/public/v1/orders/${providerId}`,
              method: "GET",
              statusCode: 200,
              success: false,
              errorMessage: `Order marked as ${entryStatus || rawStatus || targetStatus} by Clickyfied (automated refund)`,
              responsePayload: rawAny,
              providerReference: ord.providerReference,
            });
          }

          await changeOrderStatus(
            ord.id,
            targetStatus,
            targetStatus === "REFUNDED"
              ? `Delivery status synced (${entryStatus || rawStatus || targetStatus}) - automated refund`
              : `Delivery status synced (${entryStatus || rawStatus || targetStatus})`,
            { id: "system", label: actorLabel },
            { force: true }
          );

          if (targetStatus === "SUCCESS" || targetStatus === "PROCESSING") {
            try {
              const canonical = normalizeGhanaPhoneNumber(ord.phoneNumber);
              await prisma.blockedMtnNumber.deleteMany({
                where: { normalizedNumber: canonical, status: "REJECTED" },
              });
            } catch {}
          }

          if (ord.id === order.id) {
            thisOrderChanged = true;
            thisOrderNewStatus = targetStatus;
          }
        }
      }

      return {
        changed: thisOrderChanged,
        previousStatus: thisOrderPreviousStatus,
        newStatus: thisOrderNewStatus,
      };
    })();

    inFlightProviderSync.set(providerId, syncExecution);
    try {
      return await syncExecution;
    } finally {
      inFlightProviderSync.delete(providerId);
    }
  } catch (err: any) {
    // If rate limited by Clickify (429), silently return unchanged without throwing
    if (err?.status === 429 || err?.message?.includes("429") || err?.message?.includes("Polling too frequently")) {
      return { changed: false, error: "Rate limit: wait 30s" };
    }

    // Log non-rate-limit errors to server output for visibility in PM2 logs
    const isNotFound = err?.status === 404 || err?.message?.includes("not found");
    if (!isNotFound) {
      console.error(`[ClickyfiedSync] Sync failed for order #${orderId}:`, err?.message || err?.status);
    }

    await recordOrderApiLog({
      orderId,
      provider: "CLICKYFIED",
      action: "SYNC_ORDER",
      endpoint: err?.endpoint || err?.url || `/api/public/v1/orders`,
      method: "GET",
      statusCode: err?.status || 500,
      success: false,
      errorMessage: err?.message || "Clickyfied status sync failed",
      responsePayload: err?.rawResponse || err?.rawText || { error: err?.message },
    });

    return { changed: false, error: err?.message || "Sync failed" };
  } finally {
    syncingOrders.delete(orderId);
  }
}

const lastCheckedBigwinOrders = new Map<number, number>();
export const BIGWIN_POLL_INTERVAL_MS = 60_000; // 60 seconds

/**
 * Synchronizes an order's status with Bigwindata provider API.
 * Updates the database order if the status has changed.
 */
export async function syncBigwindataOrder(
  orderIdOrRecord: number | {
    id: number;
    status: string;
    providerReference: string | null;
    updatedAt: Date;
  },
  actorLabel = "Bigwindata Sync",
  options: { forceCheck?: boolean } = {}
): Promise<{ changed: boolean; previousStatus?: string; newStatus?: string; error?: string }> {
  const orderId = typeof orderIdOrRecord === "number" ? orderIdOrRecord : orderIdOrRecord.id;

  if (syncingOrders.has(orderId)) {
    return { changed: false };
  }

  // If partner poller is explicitly disabled in settings, skip background check
  if (!options.forceCheck) {
    const pollerSetting = await prisma.systemSetting.findUnique({
      where: { key: "partner_poller_enabled" },
    });
    if (pollerSetting && pollerSetting.value === "false") {
      return { changed: false };
    }
  }

  const now = Date.now();
  const lastChecked = lastCheckedBigwinOrders.get(orderId) || 0;
  if (!options.forceCheck && now - lastChecked < BIGWIN_POLL_INTERVAL_MS) {
    return { changed: false };
  }

  syncingOrders.add(orderId);
  try {
    const order = typeof orderIdOrRecord === "number"
      ? await prisma.order.findUnique({ where: { id: orderId } })
      : orderIdOrRecord;

    if (!order) return { changed: false, error: "Order not found" };

    // Terminal statuses do not need further polling
    if (["SUCCESS", "FAILED", "CANCELLED", "REFUNDED"].includes(order.status)) {
      return { changed: false, newStatus: order.status };
    }

    if (!order.providerReference || !order.providerReference.startsWith("BIGWIN:")) {
      return { changed: false };
    }

    const reference = order.providerReference.replace(/^BIGWIN:/i, "").trim();
    if (!reference) return { changed: false };

    lastCheckedBigwinOrders.set(orderId, now);

    const config = await getProviderRoutingConfig();
    if (!config.bigwindata?.enabled) {
      return { changed: false, error: "Bigwindata integration disabled" };
    }

    const client = new BigwindataClient(config.bigwindata);
    const statusRes = await client.getOrderStatus(reference);
    const rawStatus = (statusRes.status || "").toLowerCase().trim();

    let targetStatus: "PENDING" | "PROCESSING" | "SUCCESS" | "FAILED" | "REFUNDED" | null = null;
    if (rawStatus === "delivered" || rawStatus === "success" || rawStatus === "completed") {
      targetStatus = "SUCCESS";
    } else if (rawStatus === "failed" || rawStatus === "refunded" || rawStatus === "error" || rawStatus === "cancelled") {
      targetStatus = "REFUNDED";
    } else if (rawStatus === "processing" || rawStatus === "placed" || rawStatus === "accepted" || rawStatus === "in_progress") {
      targetStatus = "PROCESSING";
    } else if (rawStatus === "pending") {
      targetStatus = "PENDING";
    }

    if (targetStatus && targetStatus !== order.status) {
      if (targetStatus === "REFUNDED") {
        await recordOrderApiLog({
          orderId: order.id,
          provider: "BIGWINDATA",
          action: "SYNC_ORDER",
          endpoint: `${config.bigwindata.baseUrl || DEFAULT_BIGWINDATA_BASE_URL}/api/orders/${reference}`,
          method: "GET",
          statusCode: 200,
          success: false,
          errorMessage: `Order marked as ${rawStatus} by Bigwindata (automated refund)`,
          responsePayload: statusRes.raw,
          providerReference: order.providerReference,
        });
      } else if (targetStatus === "SUCCESS") {
        await recordOrderApiLog({
          orderId: order.id,
          provider: "BIGWINDATA",
          action: "SYNC_ORDER",
          endpoint: `${config.bigwindata.baseUrl || DEFAULT_BIGWINDATA_BASE_URL}/api/orders/${reference}`,
          method: "GET",
          statusCode: 200,
          success: true,
          responsePayload: statusRes.raw,
          providerReference: order.providerReference,
        });
      }

      await changeOrderStatus(
        order.id,
        targetStatus,
        targetStatus === "REFUNDED"
          ? `Delivery status synced from Bigwindata (${rawStatus}) - automated refund`
          : `Delivery status synced from Bigwindata (${rawStatus})`,
        { id: "system", label: actorLabel },
        { force: true }
      );

      return {
        changed: true,
        previousStatus: order.status,
        newStatus: targetStatus,
      };
    }

    return { changed: false, newStatus: order.status };
  } catch (err: any) {
    if (err?.status === 429) {
      const retrySec = Number(err.retryAfterSeconds) || 60;
      bigwindataBackoffUntil = Math.max(bigwindataBackoffUntil, Date.now() + retrySec * 1000);
      console.warn(`[Bigwindata] Rate limited (429) while syncing order #${orderId}; backing off for ${retrySec}s.`);
    } else {
      console.warn(`[Bigwindata] Sync error for order #${orderId}:`, err?.message || err);
    }
    return { changed: false, error: err?.message || "Bigwindata sync failed" };
  } finally {
    syncingOrders.delete(orderId);
  }
}

let bigwindataBackoffUntil = 0;
let bigwindataBacklogPage = 2;

function mapBigwindataStatus(rawStatus?: string | null): "PENDING" | "PROCESSING" | "SUCCESS" | "REFUNDED" | null {
  const s = (rawStatus || "").toLowerCase().trim();
  if (s === "delivered" || s === "success" || s === "completed") return "SUCCESS";
  if (s === "failed" || s === "refunded" || s === "error" || s === "cancelled") return "REFUNDED";
  if (s === "processing" || s === "placed" || s === "accepted" || s === "in_progress") return "PROCESSING";
  if (s === "pending") return "PENDING";
  return null;
}

/**
 * Batch-polls in-flight Bigwindata orders using page 1 (newest 100) every cycle,
 * plus 1 rotating backlog page (page 2..total_pages) whenever unmatched older orders
 * remain, keeping API usage to 1-2 requests per cycle.
 */
export async function syncBigwindataOrdersBatch(
  orders: Array<{
    id: number;
    status: string;
    providerReference: string | null;
    updatedAt: Date;
  }>,
  actorLabel = "Automatic Partner Poller"
): Promise<{ checked: number; updated: number; rateLimited?: boolean; error?: string }> {
  if (orders.length === 0) return { checked: 0, updated: 0 };

  const now = Date.now();
  if (now < bigwindataBackoffUntil) {
    const remainingSec = Math.ceil((bigwindataBackoffUntil - now) / 1000);
    console.log(`[Bigwindata] Skipping poll cycle — rate-limit backoff active (${remainingSec}s remaining).`);
    return { checked: 0, updated: 0, rateLimited: true };
  }

  const config = await getProviderRoutingConfig();
  if (!config.bigwindata?.enabled) {
    return { checked: 0, updated: 0, error: "Bigwindata integration disabled" };
  }

  const client = new BigwindataClient(config.bigwindata);
  let remoteOrders: Awaited<ReturnType<BigwindataClient["listOrders"]>> = [];
  let totalPages = 1;
  try {
    const page1 = await client.listOrdersPage(100, 1);
    remoteOrders = [...page1.orders];
    totalPages = page1.pagination?.total_pages ?? 1;
  } catch (err: any) {
    if (err?.status === 429) {
      const retrySec = Number(err.retryAfterSeconds) || 60;
      bigwindataBackoffUntil = Date.now() + retrySec * 1000;
      console.warn(`[Bigwindata] Batch poll rate limited (429); backing off for ${retrySec}s.`);
      return { checked: 0, updated: 0, rateLimited: true, error: err?.message };
    }
    console.error("[Bigwindata] Batch poll error:", err?.message || err);
    return { checked: 0, updated: 0, error: err?.message || "Bigwindata batch poll failed" };
  }

  const byRef = new Map<string, (typeof remoteOrders)[number]>();
  const byId = new Map<string, (typeof remoteOrders)[number]>();
  const indexRemote = (list: typeof remoteOrders) => {
    for (const r of list) {
      if (r.reference) byRef.set(String(r.reference).trim().toUpperCase(), r);
      if (r.id !== undefined && r.id !== null) byId.set(String(r.id), r);
    }
  };
  indexRemote(remoteOrders);

  // If any in-flight orders weren't on page 1, sweep 1 older page per cycle (up to 10 pages back by default)
  const hasUnmatched = orders.some((o) => {
    if (!o.providerReference || !o.providerReference.startsWith("BIGWIN:")) return false;
    const rawRef = o.providerReference.replace(/^BIGWIN:/i, "").trim();
    return Boolean(rawRef) && !byRef.has(rawRef.toUpperCase()) && !byId.has(rawRef);
  });

  if (hasUnmatched && totalPages >= 2) {
    const maxBacklogPage = Math.min(totalPages, 15);
    if (bigwindataBacklogPage < 2 || bigwindataBacklogPage > maxBacklogPage) {
      bigwindataBacklogPage = 2;
    }
    const pageToFetch = bigwindataBacklogPage;
    try {
      const extraPage = await client.listOrdersPage(100, pageToFetch);
      indexRemote(extraPage.orders);
      bigwindataBacklogPage = pageToFetch >= maxBacklogPage ? 2 : pageToFetch + 1;
    } catch (err: any) {
      if (err?.status === 429) {
        const retrySec = Number(err.retryAfterSeconds) || 60;
        bigwindataBackoffUntil = Date.now() + retrySec * 1000;
        console.warn(`[Bigwindata] Backlog page ${pageToFetch} rate limited (429); backing off for ${retrySec}s.`);
      } else {
        console.warn(`[Bigwindata] Backlog page ${pageToFetch} error:`, err?.message || err);
      }
    }
  } else if (!hasUnmatched) {
    bigwindataBacklogPage = 2;
  }

  let updated = 0;
  for (const order of orders) {
    if (syncingOrders.has(order.id)) continue;
    if (["SUCCESS", "FAILED", "CANCELLED", "REFUNDED"].includes(order.status)) continue;
    if (!order.providerReference || !order.providerReference.startsWith("BIGWIN:")) continue;

    const rawRef = order.providerReference.replace(/^BIGWIN:/i, "").trim();
    if (!rawRef) continue;

    const match = byRef.get(rawRef.toUpperCase()) || byId.get(rawRef);
    if (!match) continue;

    const rawStatus = (match.status || "").toLowerCase().trim();
    const targetStatus = mapBigwindataStatus(rawStatus);
    if (!targetStatus || targetStatus === order.status) continue;

    syncingOrders.add(order.id);
    try {
      if (targetStatus === "REFUNDED" || targetStatus === "SUCCESS") {
        await recordOrderApiLog({
          orderId: order.id,
          provider: "BIGWINDATA",
          action: "SYNC_ORDER",
          endpoint: `${config.bigwindata.baseUrl || DEFAULT_BIGWINDATA_BASE_URL}/api/orders/${rawRef}`,
          method: "GET",
          statusCode: 200,
          success: targetStatus === "SUCCESS",
          ...(targetStatus === "REFUNDED"
            ? { errorMessage: `Order marked as ${rawStatus} by Bigwindata (automated refund)` }
            : {}),
          responsePayload: match,
          providerReference: order.providerReference,
        });
      }

      await changeOrderStatus(
        order.id,
        targetStatus,
        targetStatus === "REFUNDED"
          ? `Delivery status synced from Bigwindata (${rawStatus}) - automated refund`
          : `Delivery status synced from Bigwindata (${rawStatus})`,
        { id: "system", label: actorLabel },
        { force: true }
      );
      updated += 1;
    } catch (err: any) {
      console.error(`[Bigwindata] Failed updating order #${order.id}:`, err?.message || err);
    } finally {
      syncingOrders.delete(order.id);
    }
  }

  return { checked: orders.length, updated };
}

const lastCheckedGhcOrders = new Map<number, number>();
export const GHCONNECT_POLL_INTERVAL_MS = 60_000; // 60 seconds

/**
 * Synchronizes an order's status with GHConnect provider API.
 * Updates the database order if the status has changed.
 */
export async function syncGhconnectOrder(
  orderIdOrRecord: number | {
    id: number;
    status: string;
    providerReference: string | null;
    updatedAt: Date;
  },
  actorLabel = "GHConnect Sync",
  options: { forceCheck?: boolean } = {}
): Promise<{ changed: boolean; previousStatus?: string; newStatus?: string; error?: string }> {
  const orderId = typeof orderIdOrRecord === "number" ? orderIdOrRecord : orderIdOrRecord.id;

  if (syncingOrders.has(orderId)) {
    return { changed: false };
  }

  // If partner poller is explicitly disabled in settings, skip background check
  if (!options.forceCheck) {
    const pollerSetting = await prisma.systemSetting.findUnique({
      where: { key: "partner_poller_enabled" },
    });
    if (pollerSetting && pollerSetting.value === "false") {
      return { changed: false };
    }
  }

  const now = Date.now();
  const lastChecked = lastCheckedGhcOrders.get(orderId) || 0;
  if (!options.forceCheck && now - lastChecked < GHCONNECT_POLL_INTERVAL_MS) {
    return { changed: false };
  }

  syncingOrders.add(orderId);
  try {
    const order = typeof orderIdOrRecord === "number"
      ? await prisma.order.findUnique({ where: { id: orderId } })
      : orderIdOrRecord;

    if (!order) return { changed: false, error: "Order not found" };

    // Terminal statuses do not need further polling
    if (["SUCCESS", "FAILED", "CANCELLED", "REFUNDED"].includes(order.status)) {
      return { changed: false, newStatus: order.status };
    }

    if (!order.providerReference || !order.providerReference.startsWith("GHC:")) {
      return { changed: false };
    }

    const reference = order.providerReference.replace("GHC:", "").trim();
    if (!reference) return { changed: false };

    lastCheckedGhcOrders.set(orderId, now);

    const config = await getProviderRoutingConfig();
    if (!config.ghconnect?.apiKey) {
      return { changed: false, error: "GHConnect API key not configured" };
    }

    const client = new GhconnectClient(config.ghconnect);
    const statusRes = await client.checkOrderStatus(reference);
    const rawStatus = (statusRes.status || "").toLowerCase().trim();

    let targetStatus: "PENDING" | "PROCESSING" | "SUCCESS" | "FAILED" | "REFUNDED" | null = null;
    if (rawStatus === "completed" || rawStatus === "success" || rawStatus === "delivered") {
      targetStatus = "SUCCESS";
    } else if (rawStatus === "failed" || rawStatus === "rejected" || rawStatus === "error" || rawStatus === "refunded" || rawStatus === "cancelled") {
      targetStatus = "REFUNDED";
    } else if (rawStatus === "processing" || rawStatus === "in_progress") {
      targetStatus = "PROCESSING";
    } else if (rawStatus === "pending") {
      targetStatus = "PENDING";
    }

    if (targetStatus && targetStatus !== order.status) {
      if (targetStatus === "REFUNDED") {
        await recordOrderApiLog({
          orderId: order.id,
          provider: "GHCONNECT",
          action: "SYNC_ORDER",
          endpoint: `${config.ghconnect.baseUrl || DEFAULT_GHCONNECT_BASE_URL}/v1/checkOrderStatus/${reference}`,
          method: "GET",
          statusCode: 200,
          success: false,
          errorMessage: `Order marked as ${rawStatus} by GHConnect (automated refund)`,
          responsePayload: statusRes.raw,
          providerReference: order.providerReference,
        });
      }

      await changeOrderStatus(
        order.id,
        targetStatus,
        targetStatus === "REFUNDED"
          ? `Delivery status synced from GHConnect (${rawStatus}) - automated refund`
          : `Delivery status synced from GHConnect (${rawStatus})`,
        { id: "system", label: actorLabel },
        { force: true }
      );

      return {
        changed: true,
        previousStatus: order.status,
        newStatus: targetStatus,
      };
    }

    return { changed: false, newStatus: order.status };
  } catch (err: any) {
    return { changed: false, error: err?.message || "GHConnect sync failed" };
  } finally {
    syncingOrders.delete(orderId);
  }
}

const lastCheckedTelecelOrders = new Map<number, number>();
const TELECEL_POLL_INTERVAL_MS = 20 * 1000;

/**
 * Synchronizes an order's status with the Bigwin Telecel provider API (bigwinportal.com).
 * Updates the database order if the status has changed.
 */
export async function syncBigwinTelecelOrder(
  orderIdOrRecord: number | {
    id: number;
    status: string;
    providerReference: string | null;
    updatedAt: Date;
  },
  actorLabel = "Bigwin Telecel Sync",
  options: { forceCheck?: boolean } = {}
): Promise<{ changed: boolean; previousStatus?: string; newStatus?: string; error?: string }> {
  const orderId = typeof orderIdOrRecord === "number" ? orderIdOrRecord : orderIdOrRecord.id;

  if (syncingOrders.has(orderId)) {
    return { changed: false };
  }

  // If partner poller is explicitly disabled in settings, skip background check
  if (!options.forceCheck) {
    const pollerSetting = await prisma.systemSetting.findUnique({
      where: { key: "partner_poller_enabled" },
    });
    if (pollerSetting && pollerSetting.value === "false") {
      return { changed: false };
    }
  }

  const now = Date.now();
  const lastChecked = lastCheckedTelecelOrders.get(orderId) || 0;
  if (!options.forceCheck && now - lastChecked < TELECEL_POLL_INTERVAL_MS) {
    return { changed: false };
  }

  syncingOrders.add(orderId);
  try {
    const order = typeof orderIdOrRecord === "number"
      ? await prisma.order.findUnique({ where: { id: orderId } })
      : orderIdOrRecord;

    if (!order) return { changed: false, error: "Order not found" };

    // Terminal statuses do not need further polling
    if (["SUCCESS", "FAILED", "CANCELLED", "REFUNDED"].includes(order.status)) {
      return { changed: false, newStatus: order.status };
    }

    if (!order.providerReference || !order.providerReference.startsWith("BWTEL:")) {
      return { changed: false };
    }

    const rawRef = order.providerReference.replace(/^BWTEL:/i, "").trim();
    const [txnId, orderRef] = rawRef.split("#");
    if (!txnId && !orderRef) return { changed: false };

    lastCheckedTelecelOrders.set(orderId, now);

    const config = await getProviderRoutingConfig();
    if (!config.bigwinTelecel?.enabled) {
      return { changed: false, error: "Bigwin Telecel integration disabled" };
    }

    const client = new BigwinTelecelClient(config.bigwinTelecel);
    const statusRes = await client.getOrderStatus({
      transactionId: txnId || undefined,
      reference: orderRef || txnId,
    });

    const rawStatus = (statusRes.status || "").toLowerCase().trim();

    let targetStatus: "PENDING" | "PROCESSING" | "SUCCESS" | "FAILED" | "REFUNDED" | null = null;
    if (rawStatus === "delivered" || rawStatus === "success" || rawStatus === "completed") {
      targetStatus = "SUCCESS";
    } else if (rawStatus === "failed" || rawStatus === "refunded" || rawStatus === "error" || rawStatus === "cancelled") {
      targetStatus = "REFUNDED";
    } else if (rawStatus === "processing" || rawStatus === "placed" || rawStatus === "accepted" || rawStatus === "in_progress" || rawStatus === "pending") {
      targetStatus = "PROCESSING";
    }

    if (targetStatus && targetStatus !== order.status) {
      const endpoint = `${config.bigwinTelecel.baseUrl || DEFAULT_BIGWIN_TELECEL_BASE_URL}/api/v1/share/status`;
      await recordOrderApiLog({
        orderId: order.id,
        provider: "BIGWIN_TELECEL",
        action: "SYNC_ORDER",
        endpoint,
        method: "GET",
        statusCode: 200,
        success: targetStatus === "SUCCESS",
        errorMessage: targetStatus === "REFUNDED" ? `Order marked as ${rawStatus} by Bigwin Telecel (automated refund)` : null,
        responsePayload: statusRes.raw,
        providerReference: order.providerReference,
      });

      await changeOrderStatus(
        order.id,
        targetStatus,
        targetStatus === "REFUNDED"
          ? `Delivery status synced from Bigwin Telecel (${rawStatus}) - automated refund`
          : `Delivery status synced from Bigwin Telecel (${rawStatus})`,
        { id: "system", label: actorLabel },
        { force: true }
      );

      return {
        changed: true,
        previousStatus: order.status,
        newStatus: targetStatus,
      };
    }

    return { changed: false, newStatus: order.status };
  } catch (err: any) {
    return { changed: false, error: err?.message || "Bigwin Telecel sync failed" };
  } finally {
    syncingOrders.delete(orderId);
  }
}

/**
 * Polls ADH Group API to sync the status of an in-flight `ADH:` order.
 */
export async function syncAdhgroupOrder(
  order: {
    id: number;
    status: string;
    network: string;
    providerReference: string | null;
    updatedAt?: Date;
  },
  actorLabel = "System Sync",
  options: { forceCheck?: boolean } = {}
): Promise<{ changed: boolean; status: string; rawStatus?: string; error?: string }> {
  if (!order.providerReference || !order.providerReference.startsWith("ADH:")) {
    return { changed: false, status: order.status };
  }

  const identifier = order.providerReference.replace(/^ADH:/, "").trim();
  if (!identifier) return { changed: false, status: order.status };

  const config = await getProviderRoutingConfig();
  if (!config.enabled || !config.adhgroup.enabled) {
    return { changed: false, status: order.status };
  }

  if (!options.forceCheck && order.updatedAt) {
    const now = Date.now();
    if (now - new Date(order.updatedAt).getTime() < 30_000) {
      return { changed: false, status: order.status };
    }
  }

  try {
    const client = new AdhgroupClient(config.adhgroup);
    const statusRes = await client.getOrderStatus(identifier);
    const rawStatus = (statusRes.order?.status || statusRes.status || "").toLowerCase().trim();
    if (!rawStatus) {
      return { changed: false, status: order.status };
    }

    const baseUrl = config.adhgroup.baseUrl || DEFAULT_ADHGROUP_BASE_URL;
    const endpoint = `${baseUrl}/order/status/${encodeURIComponent(identifier)}`;

    // If an MTN order is rejected/restricted asynchronously, hold it in ADH_REJECTED instead of failing
    if (
      order.network.toUpperCase().includes("MTN") &&
      (rawStatus.includes("reject") || rawStatus.includes("restrict") || rawStatus.includes("ineligible"))
    ) {
      const rejectReason = statusRes.order?.reason || `ADH Group status: ${rawStatus}`;
      await prisma.order.update({
        where: { id: order.id },
        data: {
          status: "PENDING",
          providerReference: "ADH_REJECTED",
          failureReason: `ADH Group MTN Rejection: ${rejectReason}`,
        },
      });
      await prisma.orderStatusHistory.create({
        data: {
          orderId: order.id,
          status: "PENDING",
          previousStatus: order.status,
          note: `Moved to ADH Rejections (${rawStatus}): ${rejectReason}`,
          changedBy: actorLabel,
        },
      });
      await recordOrderApiLog({
        orderId: order.id,
        provider: "ADHGROUP",
        action: "SYNC_ORDER",
        endpoint,
        method: "GET",
        statusCode: 200,
        success: false,
        errorMessage: `MTN Rejection: ${rejectReason}`,
        responsePayload: statusRes,
        providerReference: order.providerReference,
      });
      return { changed: true, status: "PENDING", rawStatus };
    }

    let targetStatus: "PENDING" | "PROCESSING" | "SUCCESS" | "FAILED" | null = null;
    if (["processed", "completed", "delivered", "success", "successful"].includes(rawStatus)) {
      targetStatus = "SUCCESS";
    } else if (["failed", "error", "cancelled", "canceled", "refunded"].includes(rawStatus)) {
      targetStatus = "FAILED";
    } else if (["processing", "pending", "queued", "accepted", "in_progress"].includes(rawStatus)) {
      targetStatus = "PROCESSING";
    }

    if (targetStatus && targetStatus !== order.status) {
      await recordOrderApiLog({
        orderId: order.id,
        provider: "ADHGROUP",
        action: "SYNC_ORDER",
        endpoint,
        method: "GET",
        statusCode: 200,
        success: targetStatus === "SUCCESS",
        errorMessage: targetStatus === "FAILED" ? `Order marked as ${rawStatus} by ADH Group` : null,
        responsePayload: statusRes,
        providerReference: order.providerReference,
      });

      await changeOrderStatus(
        order.id,
        targetStatus,
        `Delivery status synced from ADH Group (${rawStatus})`,
        { id: "system", label: actorLabel },
        { force: true }
      );

      return { changed: true, status: targetStatus, rawStatus };
    }

    return { changed: false, status: order.status, rawStatus };
  } catch (err: any) {
    return {
      changed: false,
      status: order.status,
      error: err?.message || "ADH Group sync error",
    };
  }
}

/**
 * Synchronizes a Not Received DeliveryReport with Clickyfied's not-received endpoint.
 * Pulls admin notes, resolution status, and evidenceUrl (proof image),
 * and attaches it directly to the delivery report for users and admins to view.
 */
export async function syncClickyfiedDeliveryReport(
  reportId: string,
  actorLabel = "System Sync"
): Promise<{ changed: boolean; error?: string }> {
  try {
    const report = await prisma.deliveryReport.findUnique({
      where: { id: reportId },
      include: {
        order: {
          select: {
            id: true,
            providerReference: true,
            externalReference: true,
            network: true,
            phoneNumber: true,
            gbAmount: true,
            amount: true,
            status: true,
          },
        },
      },
    });

    if (!report || !report.order) return { changed: false };

    // If report is already in terminal state, no further provider sync needed
    if (["REFUNDED", "RESOLVED", "DELIVERED", "REJECTED"].includes(report.status)) {
      return { changed: false };
    }

    const config = await getProviderRoutingConfig();
    // 1. If API processing is disabled, or Clickyfied is disabled, never sync with Clickyfied
    if (!config.enabled || !config.clickyfied.enabled || !config.clickyfied.notReceivedEnabled) {
      return { changed: false };
    }

    // 2. Strict check: Order MUST have been genuinely dispatched to Clickyfied
    const isClickyfiedRef = Boolean(report.order.providerReference?.startsWith("CLICKYFIED:"));
    const isClickyfiedBatch = Boolean(report.order.externalReference?.startsWith("CF-BATCH-"));
    if (!isClickyfiedRef && !isClickyfiedBatch) {
      // Order was fulfilled manually or by another provider — do NOT poll Clickyfied!
      return { changed: false };
    }

    // Only suppress automated background poller / cron if poller is disabled in settings.
    // Explicit admin queue view sync, user on-demand track sync, or manual actions should always run.
    if (actorLabel.includes("Background Poller") || actorLabel.includes("Cron")) {
      const pollerSetting = await prisma.systemSetting.findUnique({
        where: { key: "provider_sync_poller_enabled" },
      });
      if (pollerSetting && pollerSetting.value === "false") {
        return { changed: false };
      }
    }

    // 120-second throttle per delivery report
    const lastCheckedRep = lastCheckedReports.get(reportId) || 0;
    if (Date.now() - lastCheckedRep < CLICKYFIED_POLL_INTERVAL_MS) {
      return { changed: false };
    }
    lastCheckedReports.set(reportId, Date.now());

    // Parse provider order ID and entry ID ONLY from Clickyfied references
    let providerOrderId = "";
    let providerEntryId: string | number | undefined = undefined;
    if (report.order.providerReference?.startsWith("CLICKYFIED:")) {
      const rawRef = report.order.providerReference.replace("CLICKYFIED:", "").trim();
      const [pId, eId] = rawRef.split(":");
      providerOrderId = pId;
      if (eId) providerEntryId = eId;
    }

    const client = new ClickyfiedClient(config.clickyfied);

    // If order was part of a batch (e.g. CF-BATCH-000011), resolve its true canonical batch order ID
    let batchCanonicalOrderId: string | null = null;
    if (report.order.externalReference?.startsWith("CF-BATCH-")) {
      try {
        const resolved = await client.resolveCanonicalOrderId(report.order.externalReference.trim());
        if (resolved && resolved.startsWith("order-")) {
          batchCanonicalOrderId = resolved;
        }
      } catch {}
    }

    // If order belongs to a batch, prioritize the true batch order ID over any providerOrderId
    if (batchCanonicalOrderId && providerOrderId !== batchCanonicalOrderId) {
      providerOrderId = batchCanonicalOrderId;
    }

    // Identify all possible Clickify order identifier candidates (batch canonical first)
    const idCandidates: string[] = [];
    if (batchCanonicalOrderId) idCandidates.push(batchCanonicalOrderId);
    if (providerOrderId && (providerOrderId.startsWith("order-") || providerOrderId.startsWith("CF-BATCH-"))) {
      idCandidates.push(providerOrderId);
    }
    if (report.order.externalReference?.startsWith("CF-BATCH-")) {
      idCandidates.push(report.order.externalReference.trim());
    }

    const uniqueIds = Array.from(new Set(idCandidates.filter(Boolean)));
    if (uniqueIds.length === 0) return { changed: false };

    let res: any = null;
    let orderRes: any = null;

    // Robust multi-ID polling: check candidates until valid data is received
    for (const cid of uniqueIds) {
      if (!res) {
        try {
          const repRes = await client.getNotReceivedStatus(cid);
          if (repRes && (repRes.reports || repRes.report || repRes.data || repRes.status)) {
            res = repRes;
          }
        } catch {}
      }
      if (!orderRes) {
        try {
          const ordRes = await client.getOrderStatus(cid);
          if (ordRes && (ordRes.status || ordRes.raw)) {
            orderRes = ordRes;
          }
        } catch {}
      }
      if (res && orderRes) break;
    }

    if (!res && !orderRes) return { changed: false };

    // Check if the Clickyfied order had multiple entries or linked orders in our DB
    const returnedEntries: Array<{ id?: string | number; orderEntryId?: string | number; entryId?: string | number; number?: string; status?: string; currentStatus?: string }> =
      orderRes?.raw?.order?.entries || orderRes?.raw?.entries || [];

    const linkedCount = await prisma.order.count({
      where: {
        OR: [
          { providerReference: `CLICKYFIED:${providerOrderId}` },
          { providerReference: { startsWith: `CLICKYFIED:${providerOrderId}:` } },
        ],
      },
    });
    const isMultiEntryBatch = returnedEntries.length > 1 || linkedCount > 1;

    // Action 6: Extract reports from res (handling all Clickyfied response formats)
    const reportsList: any[] = Array.isArray(res?.reports)
      ? res.reports
      : res?.report
      ? [res.report]
      : Array.isArray(res?.data?.reports)
      ? res.data.reports
      : res?.data?.report
      ? [res.data.report]
      : Array.isArray(res?.data)
      ? res.data
      : [];

    let repData: any = null;
    let reportBelongsToOrder = false;
    const orderPhone9 = report.order.phoneNumber
      ? normalizePhoneLast9(report.order.phoneNumber)
      : null;

    if (reportsList.length > 0) {
      repData = reportsList.find((r: any) => {
        if (providerEntryId && (r.orderEntryId || r.entryId || r.id) && String(r.orderEntryId || r.entryId || r.id) === String(providerEntryId)) {
          return true;
        }
        const rPhone = r.number || r.phoneNumber || r.phone || r.recipient;
        if (orderPhone9 && rPhone && normalizePhoneLast9(rPhone) === orderPhone9) {
          return true;
        }
        if (r.reportId && report.adminNote && (report.adminNote.includes(`[PROVIDER_REPORT_ID:${r.reportId}]`) || report.adminNote.includes(`CLICKYFIED_REPORT_ID:${r.reportId}`))) {
          return true;
        }
        return false;
      });

      if (repData) {
        reportBelongsToOrder = true;
      } else if (reportsList.length === 1) {
        const cand = reportsList[0];
        if (!isMultiEntryBatch) {
          repData = cand;
          reportBelongsToOrder = true;
        } else {
          // In a multi-entry batch, candidate is ONLY for this order if:
          // 1. Cand entryId matches providerEntryId
          // 2. Cand phone matches orderPhone9
          // 3. Cand reportId matches this report's stored reportId
          // 4. Cand notes specify a refund that matches this order's exact gbAmount (at ~3.75 GHS/GB)
          const candEntryId = cand.orderEntryId || cand.entryId || cand.id;
          const candPhone = cand.number || cand.phoneNumber || cand.phone || cand.recipient;
          const candNotes = cand.adminNotes || cand.adminNote || cand.notes || cand.resolutionNote || "";

          if (candEntryId && providerEntryId && String(candEntryId) === String(providerEntryId)) {
            repData = cand;
            reportBelongsToOrder = true;
          } else if (candPhone && orderPhone9 && normalizePhoneLast9(candPhone) === orderPhone9) {
            repData = cand;
            reportBelongsToOrder = true;
          } else if (cand.reportId && report.adminNote && (report.adminNote.includes(`[PROVIDER_REPORT_ID:${cand.reportId}]`) || report.adminNote.includes(`CLICKYFIED_REPORT_ID:${cand.reportId}`))) {
            repData = cand;
            reportBelongsToOrder = true;
          } else if (!candEntryId && !candPhone) {
            const ghsMatch = String(candNotes).match(/Refund(?:ed)?\s+(?:GHS|GH₵)?\s*([0-9]+(?:\.[0-9]+)?)/i);
            const gbMatch = String(candNotes).match(/Refund(?:ed)?\s+([0-9]+(?:\.[0-9]+)?)\s*GB/i);
            if (ghsMatch) {
              const refundedGhs = parseFloat(ghsMatch[1]);
              const expectedGhs = (report.order.gbAmount || 0) * 3.75;
              if (Math.abs(refundedGhs - expectedGhs) <= 0.1) {
                repData = cand;
                reportBelongsToOrder = true;
              }
            } else if (gbMatch) {
              const refundedGb = parseFloat(gbMatch[1]);
              if (Math.abs(refundedGb - (report.order.gbAmount || 0)) <= 0.1) {
                repData = cand;
                reportBelongsToOrder = true;
              }
            }
          }
        }
      }
    }

    if (!repData && !isMultiEntryBatch) {
      const singleCandidate = res?.report || res?.data?.report;
      if (
        singleCandidate &&
        typeof singleCandidate === "object" &&
        (singleCandidate.status || singleCandidate.reportId || singleCandidate.number)
      ) {
        const candPhone =
          singleCandidate.number ||
          singleCandidate.phoneNumber ||
          singleCandidate.phone ||
          singleCandidate.recipient;
        if (!candPhone || (orderPhone9 && normalizePhoneLast9(candPhone) === orderPhone9)) {
          repData = singleCandidate;
          reportBelongsToOrder = true;
        }
      }
    }

    const rawStatus = String(repData?.status || repData?.currentStatus || repData?.reportStatus || "").toLowerCase();
    const adminNotes =
      repData?.adminNotes ||
      repData?.adminNote ||
      repData?.notes ||
      repData?.resolutionNote ||
      repData?.message ||
      null;
    const notesLower = String(adminNotes || "").toLowerCase();
    const resolutionStr = String(
      repData?.resolution || repData?.resolutionType || repData?.action || repData?.decision || ""
    ).toLowerCase();

    const rawOrderStatus = String(
      orderRes?.status || orderRes?.raw?.status || orderRes?.order?.status || ""
    ).toLowerCase();
    const orderSummary = orderRes?.raw?.order?.entrySummary || orderRes?.raw?.entrySummary;
    const orderMappedStatus = rawOrderStatus ? mapClickyfiedStatus(rawOrderStatus, orderSummary) : null;

    let phoneEntryFailed = false;
    let phoneEntryDelivered = false;
    if (report.order.phoneNumber) {
      const matchedEntry = returnedEntries.find(
        (e) =>
          (providerEntryId && (e.id || e.orderEntryId || e.entryId) && String(e.id || e.orderEntryId || e.entryId) === String(providerEntryId)) ||
          ((e.number || (e as any).phoneNumber || (e as any).phone || (e as any).recipient) &&
            normalizePhoneLast9((e.number || (e as any).phoneNumber || (e as any).phone || (e as any).recipient)!) === orderPhone9)
      );
      if (matchedEntry) {
        const entrySt = String(matchedEntry.currentStatus || matchedEntry.status || "").toLowerCase();
        phoneEntryFailed = ["failed", "refund", "refunded", "cancelled", "rejected", "error"].includes(entrySt);
        phoneEntryDelivered = ["confirmed_sent", "delivered"].includes(entrySt);

        const foundEId = matchedEntry.orderEntryId ?? matchedEntry.entryId ?? matchedEntry.id;
        if (foundEId && providerOrderId) {
          await prisma.order
            .update({
              where: { id: report.order.id },
              data: { providerReference: `CLICKYFIED:${providerOrderId}:${foundEId}` },
            })
            .catch(() => {});
        }
      }
    }

    const evidenceUrl =
      repData?.evidenceUrl ||
      repData?.evidence_url ||
      repData?.proofUrl ||
      repData?.proof_url ||
      repData?.imageUrl ||
      repData?.image_url ||
      repData?.evidence?.url ||
      null;

    // 1. Check if Clickyfied explicitly resolved as a refund:
    const isExplicitRefund =
      Boolean(repData) &&
      reportBelongsToOrder &&
      (["refund", "refunded"].includes(rawStatus) ||
        resolutionStr === "refund" ||
        resolutionStr === "refunded" ||
        Boolean(notesLower.match(/refund(?:ed)?\s+(?:ghs|gh₵)?\s*[0-9]+/i)) ||
        Boolean(notesLower.match(/refund(?:ed)?\s+[0-9]+(?:\.[0-9]+)?\s*gb/i)));

    // 2. Check if Clickyfied explicitly resolved as confirmed sent:
    const isExplicitConfirmedSent =
      Boolean(repData) &&
      reportBelongsToOrder &&
      !isExplicitRefund &&
      (["confirmed_sent", "delivered"].includes(rawStatus) ||
        resolutionStr === "confirmed_sent" ||
        resolutionStr === "delivered");

    // 3. Check if Clickyfied explicitly resolved (e.g. proof provided or resolved):
    const isExplicitResolved =
      Boolean(repData) &&
      reportBelongsToOrder &&
      !isExplicitRefund &&
      !isExplicitConfirmedSent &&
      (["resolved", "completed", "closed"].includes(rawStatus) ||
        resolutionStr === "resolved" ||
        Boolean(evidenceUrl));

    // 4. Check if rejected / cancelled:
    const isExplicitRejected =
      Boolean(repData) &&
      reportBelongsToOrder &&
      !isExplicitRefund &&
      (["rejected", "cancelled", "canceled"].includes(rawStatus) ||
        resolutionStr === "rejected" ||
        resolutionStr === "cancelled");

    let newStatus = report.status;
    const isAlreadyDeliveredOrResolved = ["DELIVERED", "CONFIRM_SENT", "RESOLVED"].includes(report.status);

    if (isAlreadyDeliveredOrResolved && !reportBelongsToOrder) {
      newStatus = report.status;
    } else if (isExplicitRefund) {
      newStatus = "REFUNDED";
    } else if (isExplicitConfirmedSent || (phoneEntryDelivered && !isExplicitRefund)) {
      newStatus = "CONFIRM_SENT";
    } else if (isExplicitResolved) {
      newStatus = "RESOLVED";
    } else if (isExplicitRejected) {
      newStatus = "REJECTED";
    } else if (phoneEntryFailed) {
      newStatus = "REFUNDED";
    } else if (["pending_resolution", "pending", "investigating"].includes(rawStatus) && reportBelongsToOrder) {
      newStatus = "INVESTIGATING";
    }

    let proofImage = report.proofImage;
    let proofImageMime = report.proofImageMime;
    let newProofAttached = false;

    // If report is resolved as REFUNDED, clear any previously attached delivery proof
    if (newStatus === "REFUNDED") {
      proofImage = null;
      proofImageMime = null;
    }

    if (evidenceUrl && (!report.proofImage || report.proofImage.startsWith("http"))) {
      try {
        const imgRes = await fetch(evidenceUrl, {
          headers: { "User-Agent": "Tskconnect/1.0" },
          signal: AbortSignal.timeout(10000),
        });
        if (imgRes.ok) {
          const contentType = imgRes.headers.get("content-type") || "image/jpeg";
          const buffer = Buffer.from(await imgRes.arrayBuffer());
          proofImage = buffer.toString("base64");
          proofImageMime = contentType;
          newProofAttached = true;
        } else {
          proofImage = evidenceUrl;
          proofImageMime = "image/jpeg";
          newProofAttached = true;
        }
      } catch {
        proofImage = evidenceUrl;
        proofImageMime = "image/jpeg";
        newProofAttached = true;
      }
    }

    const statusChanged = newStatus !== report.status;
    const notesChanged = Boolean(reportBelongsToOrder && adminNotes && adminNotes !== report.adminResponse);

    if (statusChanged || notesChanged || newProofAttached) {
      const resolutionDate =
        repData?.resolutionDate && !isNaN(new Date(repData.resolutionDate).getTime())
          ? new Date(repData.resolutionDate)
          : undefined;
      await prisma.deliveryReport.update({
        where: { id: report.id },
        data: {
          status: newStatus,
          ...(reportBelongsToOrder && adminNotes
            ? { adminResponse: sanitizeCustomerRefundNote(adminNotes, report.order?.amount) || adminNotes }
            : {}),
          respondedAt: resolutionDate || report.respondedAt || new Date(),
          ...(newProofAttached
            ? {
                proofImage,
                proofImageMime,
                proofImageUploadedAt: new Date(),
                proofImageUploadedBy: "Support Team",
              }
            : {}),
          ...(newStatus === "RESOLVED" || newStatus === "DELIVERED" || newStatus === "CONFIRM_SENT" || newStatus === "REFUNDED"
            ? {
                resolvedAt: resolutionDate || report.resolvedAt || new Date(),
                resolvedBy: report.resolvedBy || "Support Team",
              }
            : {}),
        },
      });

      // If order failed/refunded, update order to REFUNDED (which refunds wallet or flags storefront)
      if (newStatus === "REFUNDED" && report.order.id) {
        try {
          const refundReason =
            sanitizeCustomerRefundNote(adminNotes, report.order.amount) ||
            (report.order.amount ? `Refunded GHS ${report.order.amount.toFixed(2)}` : "Order was refunded");
          await changeOrderStatus(
            report.order.id,
            "REFUNDED",
            refundReason,
            { id: "system", label: actorLabel },
            { force: true }
          );
        } catch (orderErr) {
          console.error("Failed to update order status during delivery report refund:", orderErr);
        }
      }

      // If report is CONFIRM_SENT / DELIVERED / RESOLVED and order was in FAILED, restore order to SUCCESS
      if (
        (newStatus === "CONFIRM_SENT" || newStatus === "DELIVERED" || newStatus === "RESOLVED") &&
        report.order.id &&
        report.order.status === "FAILED"
      ) {
        try {
          await changeOrderStatus(
            report.order.id,
            "SUCCESS",
            adminNotes || `Issue resolved (${newStatus})`,
            { id: "system", label: actorLabel },
            { force: true }
          );
        } catch (orderErr) {
          console.error("Failed to restore order status during delivery confirmation/resolution:", orderErr);
        }
      }

      if (newProofAttached) {
        await prisma.deliveryReportEvent.create({
          data: {
            reportId: report.id,
            type: "EVIDENCE_UPLOADED",
            message: `Delivery proof image received${evidenceUrl ? ` (${evidenceUrl})` : ""}`,
            actorLabel,
          },
        });
      }

      if (statusChanged) {
        await prisma.deliveryReportEvent.create({
          data: {
            reportId: report.id,
            type: (newStatus === "CONFIRM_SENT" || newStatus === "DELIVERED") ? "MARKED_DELIVERED" : newStatus === "REFUNDED" ? "REFUND" : "RESOLVED",
            message: `Report update: ${newStatus}.${adminNotes ? ` Notes: ${sanitizeCustomerRefundNote(adminNotes, report.order?.amount) || adminNotes}` : ""}`,
            actorLabel,
          },
        });

        try {
          const { dispatchNotReceivedFeedback } = await import("@/lib/webhooks");
          const isConfirmSent = newStatus === "CONFIRM_SENT" || newStatus === "DELIVERED";
          const isResolved = newStatus === "RESOLVED";
          const isRefunded = newStatus === "REFUNDED";
          const isRejected = newStatus === "REJECTED";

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
            adminNotes: adminNotes || report.adminResponse,
            evidenceUrl,
            resolutionDate: resolutionDate || new Date(),
            actorLabel,
          }).catch((fbErr) => {
            console.error("Failed to dispatch not-received feedback from provider sync:", fbErr);
          });
        } catch {}
      }

      return { changed: true };
    }

    return { changed: false };
  } catch (err: any) {
    return { changed: false, error: err?.message || "Report sync failed" };
  }
}

// In-memory set to prevent concurrent duplicate dispatches for the same order IDs
const inFlightOrderDispatches = new Set<number>();

/**
 * Bulk dispatch a list of order IDs according to network routing
 */
export async function dispatchOrdersBatch(orderIds: number[]): Promise<{
  total: number;
  dispatched: number;
  failed: number;
  skippedManual: number;
  results: Array<{ orderId: number; result: ProviderDispatchResult }>;
}> {
  let dispatched = 0;
  let failed = 0;
  let skippedManual = 0;
  const results: Array<{ orderId: number; result: ProviderDispatchResult }> = [];

  for (const id of orderIds) {
    if (inFlightOrderDispatches.has(id)) {
      results.push({
        orderId: id,
        result: {
          success: false,
          provider: "MANUAL",
          error: "Order is already actively being dispatched in another request",
        },
      });
      continue;
    }

    inFlightOrderDispatches.add(id);
    try {
      const result = await dispatchOrder(id, { skipThresholdTrigger: true });
      results.push({ orderId: id, result });
      if (result.provider === "MANUAL") {
        skippedManual += 1;
      } else if (result.success) {
        dispatched += 1;
      } else {
        failed += 1;
      }
    } catch (err: any) {
      failed += 1;
      results.push({
        orderId: id,
        result: { success: false, provider: "MANUAL", error: err?.message || "Internal error" },
      });
    } finally {
      inFlightOrderDispatches.delete(id);
    }
  }

  // Trigger threshold check if pending MTN orders accumulated >= threshold
  const config = await getProviderRoutingConfig();
  if (config.enabled) {
    try {
      const { checkAndTriggerMtnBatch } = await import("./clickyfied-batch");
      await checkAndTriggerMtnBatch("THRESHOLD");
    } catch {
      // Ignore trigger check errors in background
    }
  }

  return {
    total: orderIds.length,
    dispatched,
    failed,
    skippedManual,
    results,
  };
}

/**
 * Forwards a Not Received report to Clickyfied if the order was dispatched to Clickyfied.
 */
export async function forwardNotReceivedToClickyfied(
  order: {
    id: number;
    phoneNumber: string;
    gbAmount: number;
    providerReference?: string | null;
    externalReference?: string | null;
    batchId?: string | number | null;
  },
  report: {
    id: string;
    adminNote?: string | null;
  },
  actionName = "NOT_RECEIVED"
): Promise<{ forwarded: boolean; providerReportId?: string | number; error?: string }> {
  const config = await getProviderRoutingConfig();
  const isClickyfiedOrder = Boolean(
    order.providerReference?.startsWith("CLICKYFIED:") ||
    order.externalReference?.startsWith("CF-BATCH-")
  );

  if (!config.enabled || !config.clickyfied.enabled || !config.clickyfied.notReceivedEnabled || !isClickyfiedOrder) {
    return { forwarded: false };
  }

  try {
    const client = new ClickyfiedClient(config.clickyfied);

    let clickyfiedOrderId = "";
    let orderEntryId: string | number | undefined = undefined;

    if (order.providerReference?.startsWith("CLICKYFIED:")) {
      const rawRef = order.providerReference.replace("CLICKYFIED:", "").trim();
      const [refOrderId, refEntryId] = rawRef.split(":");
      if (refOrderId) clickyfiedOrderId = refOrderId;
      if (refEntryId) {
        orderEntryId = !isNaN(Number(refEntryId)) ? Number(refEntryId) : refEntryId;
      }
    } else if (order.externalReference?.startsWith("CF-BATCH-")) {
      clickyfiedOrderId = order.externalReference.trim();
    }

    if (clickyfiedOrderId && !clickyfiedOrderId.startsWith("order-")) {
      try {
        clickyfiedOrderId = await client.resolveCanonicalOrderId(clickyfiedOrderId);
      } catch {}
    }

    if (!clickyfiedOrderId || !clickyfiedOrderId.startsWith("order-")) {
      await recordOrderApiLog({
        orderId: order.id,
        provider: "CLICKYFIED",
        action: actionName,
        endpoint: "/api/orders/report-not-received",
        method: "POST",
        requestPayload: {
          number: order.phoneNumber,
          allocationGb: order.gbAmount,
        },
        responsePayload: {
          error: "Order was not found on Clickyfied. It was not dispatched to Clickyfied or is not recognized.",
        },
        statusCode: 404,
        success: false,
        errorMessage: "Order not found on Clickyfied provider",
        providerReference: order.providerReference,
      });

      return { forwarded: false, error: "Order not found on Clickyfied provider" };
    }

    if (orderEntryId === undefined) {
      const lookupKeys = Array.from(
        new Set([clickyfiedOrderId, order.externalReference].filter(Boolean) as string[])
      );
      for (const key of lookupKeys) {
        try {
          const ordStatus = await client.getOrderStatus(key);
          const raw = ordStatus.raw as any;
          const entriesList: any[] = raw?.order?.entries || raw?.entries || [];

          if (entriesList.length > 0) {
            if (raw?.order?.orderId && raw.order.orderId !== clickyfiedOrderId) {
              clickyfiedOrderId = String(raw.order.orderId);
            }

            const targetNorm = normalizePhoneLast9(order.phoneNumber);
            const matchedEntry = entriesList.find(
              (e: any) => e.number && normalizePhoneLast9(e.number) === targetNorm
            );
            const eId = matchedEntry
              ? matchedEntry.orderEntryId ?? matchedEntry.entryId ?? matchedEntry.id ?? matchedEntry._id
              : undefined;

            if (eId !== undefined && eId !== null) {
              orderEntryId = !isNaN(Number(eId)) ? Number(eId) : eId;
              break;
            }
          }
        } catch (fetchErr: any) {
          console.warn(`Could not retrieve entryId from Clickyfied for ${key}:`, fetchErr?.message || fetchErr);
        }
      }
    }

    const reportPayload = {
      orderId: clickyfiedOrderId,
      orderEntryId,
      number: order.phoneNumber,
      allocationGb: order.gbAmount,
    };

    const repRes = await client.reportNotReceived(reportPayload);
    const repId = (repRes as any)?.report?.reportId ?? (repRes as any)?.reportId ?? (repRes as any)?.id;

    if (repId) {
      await prisma.deliveryReport
        .update({
          where: { id: report.id },
          data: {
            adminNote: report.adminNote
              ? `${report.adminNote} [PROVIDER_REPORT_ID:${repId}]`
              : `[PROVIDER_REPORT_ID:${repId}]`,
          },
        })
        .catch(() => {});
    }

    if (orderEntryId) {
      await prisma.order
        .update({
          where: { id: order.id },
          data: { providerReference: `CLICKYFIED:${clickyfiedOrderId}:${orderEntryId}` },
        })
        .catch(() => {});
    }

    await recordOrderApiLog({
      orderId: order.id,
      provider: "CLICKYFIED",
      action: actionName,
      endpoint: "/api/orders/report-not-received",
      method: "POST",
      requestPayload: reportPayload,
      responsePayload: repRes,
      statusCode: (repRes as any)?.error ? 400 : 200,
      success: !(repRes as any)?.error,
      errorMessage: (repRes as any)?.error || undefined,
      providerReference: order.providerReference,
    });

    return { forwarded: true, providerReportId: repId };
  } catch (err: any) {
    console.error("Failed to forward not-received to Clickyfied:", err);
    return { forwarded: false, error: err?.message || "Clickyfied dispatch failed" };
  }
}

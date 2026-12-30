import { NextRequest, NextResponse } from "next/server";
import { handleNaloUssdRequest } from "@/lib/ussd";

export const dynamic = "force-dynamic";

interface MoolreWebhookInput {
  sessionid?: string | number;
  sessionId?: string | number;
  msisdn?: string;
  message?: string;
  new?: boolean | number | string;
}

/**
 * Public Moolre USSD webhook endpoint (runs side-by-side with Nalo):
 * https://tsk05.net/api/ussd/moolre
 *
 * Incoming JSON:  { sessionid, msisdn, message, new }
 * Outgoing JSON:  { message, reply }
 */
export async function POST(request: NextRequest) {
  let body: MoolreWebhookInput = {};
  try {
    body = (await request.json()) as MoolreWebhookInput;
  } catch {
    return NextResponse.json(
      { message: "Invalid request.", reply: false },
      { status: 400 }
    );
  }

  const rawSessionId = String(body.sessionid ?? body.sessionId ?? "").trim();
  const isNewSession =
    body.new === true ||
    body.new === 1 ||
    String(body.new ?? "").toLowerCase() === "true";

  try {
    const result = await handleNaloUssdRequest(
      {
        SESSIONID: rawSessionId ? `moolre:${rawSessionId}` : "",
        MSISDN: String(body.msisdn ?? ""),
        USERDATA: String(body.message ?? ""),
        MSGTYPE: isNewSession,
      },
      { skipUserIdCheck: true }
    );

    return NextResponse.json(
      {
        message: result.MSG,
        reply: result.MSGTYPE,
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error("[Moolre USSD Webhook Error]", err?.message || err);
    return NextResponse.json(
      {
        message: "Service temporarily unavailable. Please try again later.",
        reply: false,
      },
      { status: 200 }
    );
  }
}

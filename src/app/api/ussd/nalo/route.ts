import { NextRequest, NextResponse } from "next/server";
import { handleNaloUssdRequest, type NaloWebhookInput } from "@/lib/ussd";

export const dynamic = "force-dynamic";

/**
 * Public Nalo Solutions USSD webhook endpoint:
 * https://tsk05.net/api/ussd/nalo
 */
export async function POST(request: NextRequest) {
  let body: NaloWebhookInput = {};
  try {
    body = (await request.json()) as NaloWebhookInput;
  } catch {
    return NextResponse.json(
      {
        USERID: "",
        MSISDN: "",
        MSGTYPE: false,
        MSG: "Invalid request.",
      },
      { status: 400 }
    );
  }

  try {
    const response = await handleNaloUssdRequest(body);
    return NextResponse.json(response, { status: 200 });
  } catch (err: any) {
    console.error("[Nalo USSD Webhook Error]", err?.message || err);
    return NextResponse.json(
      {
        USERID: String(body.USERID ?? ""),
        MSISDN: String(body.MSISDN ?? ""),
        MSGTYPE: false,
        MSG: "Service temporarily unavailable. Please try again later.",
      },
      { status: 200 }
    );
  }
}

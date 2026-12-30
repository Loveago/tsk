import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/api-helpers";
import { getUssdSettings, saveUssdSettings } from "@/lib/ussd";

export async function GET() {
  try {
    await requireAdmin();
    const settings = await getUssdSettings();
    return NextResponse.json({
      settings,
      webhookUrl: "https://tsk05.net/api/ussd/nalo",
      moolreWebhookUrl: "https://tsk05.net/api/ussd/moolre",
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireAdmin();
    const body = await request.json();
    const settings = await saveUssdSettings({
      enabled: typeof body?.enabled === "boolean" ? body.enabled : undefined,
      naloUserId: typeof body?.naloUserId === "string" ? body.naloUserId : undefined,
      feePercent:
        body?.feePercent !== undefined && body?.feePercent !== ""
          ? Number(body.feePercent)
          : undefined,
      welcomeText: typeof body?.welcomeText === "string" ? body.welcomeText : undefined,
      ownerUserId: typeof body?.ownerUserId === "string" ? body.ownerUserId : undefined,
    });
    return NextResponse.json({
      settings,
      webhookUrl: "https://tsk05.net/api/ussd/nalo",
      moolreWebhookUrl: "https://tsk05.net/api/ussd/moolre",
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

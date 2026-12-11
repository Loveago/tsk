import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/api-helpers";
import { getAgentAffiliateOverview } from "@/lib/affiliate";

export async function GET() {
  try {
    const user = await requireUser();
    const overview = await getAgentAffiliateOverview(user.id);
    return NextResponse.json(overview);
  } catch (err) {
    return handleRouteError(err);
  }
}

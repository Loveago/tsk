import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { handleRouteError, apiError } from "@/lib/api-helpers";
import { defaultUssdDisplayLabel, USSD_NETWORK_META, type UssdNetworkCode } from "@/lib/ussd";

async function loadPricingRows() {
  const packages = await prisma.dataPackage.findMany({
    where: {
      active: true,
      network: { in: ["MTN", "TELECEL", "AIRTELTIGO"] },
    },
    include: { ussdPrice: true },
    orderBy: [{ network: "asc" }, { gbAmount: "asc" }, { sortOrder: "asc" }],
  });

  return packages.map((pkg) => {
    const net = pkg.network.toUpperCase() as UssdNetworkCode;
    return {
      packageId: pkg.id,
      network: net,
      colorLabel: USSD_NETWORK_META[net]?.color ?? net,
      gbAmount: pkg.gbAmount,
      name: pkg.name,
      retailPriceGHS: pkg.retailPriceGHS ?? null,
      priceGHS: pkg.ussdPrice?.priceGHS ?? (pkg.retailPriceGHS ? Number(pkg.retailPriceGHS) : 0),
      displayLabel:
        pkg.ussdPrice?.displayLabel ?? defaultUssdDisplayLabel(net, pkg.gbAmount),
      enabled: pkg.ussdPrice?.enabled ?? false,
      sortOrder: pkg.ussdPrice?.sortOrder ?? Math.round(pkg.gbAmount * 10),
      hasCustomRecord: Boolean(pkg.ussdPrice),
    };
  });
}

export async function GET() {
  try {
    await requireAdmin();
    const rows = await loadPricingRows();
    return NextResponse.json({ rows });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireAdmin();
    const body = await request.json();
    const items = Array.isArray(body?.items) ? body.items : null;
    if (!items) {
      return apiError(400, "Invalid payload: items array is required");
    }

    let updated = 0;
    for (const item of items) {
      const packageId = typeof item?.packageId === "string" ? item.packageId.trim() : "";
      if (!packageId) continue;

      const priceGHS = Math.max(0, Math.round((Number(item.priceGHS) || 0) * 100) / 100);
      const displayLabel = String(item.displayLabel || "").trim().slice(0, 24);
      const enabled = Boolean(item.enabled) && priceGHS > 0;
      const sortOrder = Number.isFinite(Number(item.sortOrder))
        ? Math.round(Number(item.sortOrder))
        : 0;

      const pkg = await prisma.dataPackage.findUnique({
        where: { id: packageId },
        select: { id: true, network: true, gbAmount: true },
      });
      if (!pkg) continue;

      const finalLabel = displayLabel || defaultUssdDisplayLabel(pkg.network, pkg.gbAmount);

      await prisma.ussdPackagePrice.upsert({
        where: { packageId },
        create: {
          packageId,
          priceGHS,
          displayLabel: finalLabel,
          enabled,
          sortOrder,
        },
        update: {
          priceGHS,
          displayLabel: finalLabel,
          enabled,
          sortOrder,
        },
      });
      updated++;
    }

    const rows = await loadPricingRows();
    return NextResponse.json({ updated, rows });
  } catch (err) {
    return handleRouteError(err);
  }
}

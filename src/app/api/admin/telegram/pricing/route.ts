import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { handleRouteError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";

const NETWORKS = ["MTN", "TELECEL", "AIRTELTIGO", "AIRTELTIGO_BIGTIME"];

export async function GET() {
  try {
    await requireAdmin();
    const packages = await prisma.dataPackage.findMany({
      where: { active: true, network: { in: NETWORKS } },
      include: { telegramPrice: true },
      orderBy: [{ network: "asc" }, { gbAmount: "asc" }],
    });

    const items = packages.map((pkg) => ({
      packageId: pkg.id,
      network: pkg.network,
      name: pkg.name,
      gbAmount: pkg.gbAmount,
      retailPriceGHS: pkg.retailPriceGHS ?? 0,
      priceGHS: pkg.telegramPrice?.priceGHS ?? (pkg.retailPriceGHS ?? 0),
      displayLabel: pkg.telegramPrice?.displayLabel ?? `${pkg.gbAmount} GB`,
      enabled: pkg.telegramPrice?.enabled ?? false,
      sortOrder: pkg.telegramPrice?.sortOrder ?? Math.round(pkg.gbAmount * 10),
    }));

    return NextResponse.json({ items });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    await requireAdmin();
    const body = await request.json();
    const items = Array.isArray(body?.items) ? body.items : [];

    for (const item of items) {
      const packageId = String(item?.packageId || "").trim();
      if (!packageId) continue;
      const priceGHS = Math.max(0, Number(item?.priceGHS) || 0);
      const displayLabel = String(item?.displayLabel || "").trim() || "Bundle";
      const enabled = Boolean(item?.enabled);
      const sortOrder = Number.isFinite(Number(item?.sortOrder)) ? Number(item.sortOrder) : 0;

      await prisma.telegramPackagePrice.upsert({
        where: { packageId },
        create: {
          packageId,
          priceGHS,
          displayLabel,
          enabled,
          sortOrder,
        },
        update: {
          priceGHS,
          displayLabel,
          enabled,
          sortOrder,
        },
      });
    }

    return NextResponse.json({ success: true, count: items.length });
  } catch (err) {
    return handleRouteError(err);
  }
}

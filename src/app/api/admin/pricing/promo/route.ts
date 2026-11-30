import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { handleRouteError, apiError } from "@/lib/api-helpers";

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin();
    const body = await request.json().catch(() => ({}));

    let profileId: string | null =
      typeof body.profileId === "string" && body.profileId.trim()
        ? body.profileId.trim()
        : null;

    // Optionally create a dedicated "Promo Pricing" profile seeded from the default profile
    if (body.createDefaultPromo) {
      const existingPromoSetting = await prisma.systemSetting.findUnique({
        where: { key: "promo_pricing_profile_id" },
      });
      let existingPromo = existingPromoSetting?.value
        ? await prisma.pricingProfile.findUnique({ where: { id: existingPromoSetting.value } })
        : null;

      if (!existingPromo) {
        const defaultProfile = await prisma.pricingProfile.findFirst({
          where: { isDefault: true },
          include: { tiers: true },
        });
        const baseTiers =
          defaultProfile?.tiers?.length
            ? defaultProfile.tiers.map((t) => ({ gbAmount: t.gbAmount, priceGHS: t.priceGHS }))
            : [{ gbAmount: 1, priceGHS: 3.5 }];

        existingPromo = await prisma.pricingProfile.create({
          data: {
            name: "Promo Pricing",
            type: "RETAIL",
            active: true,
            isDefault: false,
            tiers: { create: baseTiers },
          },
        });

        // Copy network rates from default profile if available
        if (defaultProfile) {
          const defRates = await prisma.systemSetting.findUnique({
            where: { key: `pricing_profile_network_rates:${defaultProfile.id}` },
          });
          if (defRates?.value) {
            await prisma.systemSetting.upsert({
              where: { key: `pricing_profile_network_rates:${existingPromo.id}` },
              update: { value: defRates.value },
              create: {
                key: `pricing_profile_network_rates:${existingPromo.id}`,
                value: defRates.value,
              },
            });
          }
        }
      }
      profileId = existingPromo.id;
    }

    if (profileId) {
      const targetProfile = await prisma.pricingProfile.findUnique({
        where: { id: profileId },
      });
      if (!targetProfile) {
        return apiError(404, "Selected promo pricing profile not found.");
      }

      await prisma.systemSetting.upsert({
        where: { key: "promo_pricing_profile_id" },
        update: { value: profileId },
        create: { key: "promo_pricing_profile_id", value: profileId },
      });
    } else {
      const currentIdRow = await prisma.systemSetting.findUnique({
        where: { key: "promo_pricing_profile_id" },
      });
      profileId = currentIdRow?.value || null;
    }

    if (typeof body.active === "boolean") {
      if (body.active && !profileId) {
        return apiError(400, "Create or select a Promo Pricing profile before activating.");
      }

      if (body.active && profileId) {
        await prisma.pricingProfile.update({
          where: { id: profileId },
          data: { active: true },
        });
      }

      await prisma.systemSetting.upsert({
        where: { key: "promo_pricing_active" },
        update: { value: body.active ? "true" : "false" },
        create: { key: "promo_pricing_active", value: body.active ? "true" : "false" },
      });

      await recordAudit({
        userId: actor.id,
        actorLabel: actor.email,
        action: body.active ? "promo_pricing.activate" : "promo_pricing.deactivate",
        target: `pricing_profile:${profileId}`,
        newValue: JSON.stringify({ active: body.active, profileId }),
      });
    } else if (profileId) {
      await recordAudit({
        userId: actor.id,
        actorLabel: actor.email,
        action: "promo_pricing.set_profile",
        target: `pricing_profile:${profileId}`,
        newValue: JSON.stringify({ profileId }),
      });
    }

    const [activeRow, idRow] = await Promise.all([
      prisma.systemSetting.findUnique({ where: { key: "promo_pricing_active" } }),
      prisma.systemSetting.findUnique({ where: { key: "promo_pricing_profile_id" } }),
    ]);

    return NextResponse.json({
      ok: true,
      active: activeRow?.value === "true",
      profileId: idRow?.value || null,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

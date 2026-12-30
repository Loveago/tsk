import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getRequestOrigin } from "@/lib/api-helpers";
import { initializeTransaction, isPaystackConfigured } from "@/lib/paystack";
import {
  RESULTS_CHECKER_MAP,
  generateResultsReference,
  normalizeGhanaPhone,
  type ResultsCheckerPackageKey,
} from "@/lib/results-checker";

const checkoutSchema = z.object({
  packageType: z.enum(["BECE", "WASSCE", "BOTH"]),
  phoneNumber: z.string().trim().min(9, "Enter a valid Ghanaian phone number"),
});

export async function POST(request: NextRequest) {
  try {
    if (!(await isPaystackConfigured())) {
      return NextResponse.json(
        { error: "Payments are temporarily unavailable. Please try again shortly." },
        { status: 503 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const parsed = checkoutSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.errors[0]?.message || "Invalid order details." },
        { status: 400 }
      );
    }

    const phone = normalizeGhanaPhone(parsed.data.phoneNumber);
    if (!phone) {
      return NextResponse.json(
        { error: "Enter a valid 10-digit Ghana phone number (e.g. 0241234567)." },
        { status: 400 }
      );
    }

    const pkg = RESULTS_CHECKER_MAP[parsed.data.packageType as ResultsCheckerPackageKey];
    const reference = generateResultsReference();
    const origin = getRequestOrigin(request);
    const hostHeader = (
      request.headers.get("x-forwarded-host") ||
      request.headers.get("host") ||
      ""
    )
      .split(",")[0]
      .trim()
      .split(":")[0]
      .toLowerCase();
    const resultsDomain = (process.env.RESULTS_DOMAIN || "results.tskdatastore.com").toLowerCase();
    const isResultsHost = hostHeader === resultsDomain || hostHeader === `www.${resultsDomain}`;
    const receiptPath = isResultsHost ? `/receipt/${reference}` : `/results/receipt/${reference}`;
    const callbackUrl = `${origin}${receiptPath}`;

    const order = await prisma.resultsCheckerOrder.create({
      data: {
        reference,
        packageType: pkg.key,
        packageLabel: pkg.title,
        phoneNumber: phone,
        amount: pkg.priceGhs,
        status: "PENDING",
      },
    });

    const amountPesewas = Math.round(pkg.priceGhs * 100);
    const customerEmail = `${phone}@${resultsDomain}`;

    const auth = await initializeTransaction({
      email: customerEmail,
      amountPesewas,
      reference: order.reference,
      callbackUrl,
      metadata: {
        type: "RESULTS_CHECKER",
        orderId: order.id,
        packageType: pkg.key,
        packageLabel: pkg.title,
        phoneNumber: phone,
      },
    });

    return NextResponse.json({
      reference: order.reference,
      authorizationUrl: auth.authorization_url,
      receiptPath,
    });
  } catch (err: any) {
    console.error("[results checkout]", err);
    return NextResponse.json(
      { error: err?.message || "Could not start payment. Please try again." },
      { status: 500 }
    );
  }
}

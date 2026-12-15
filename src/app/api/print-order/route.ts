import { NextRequest, NextResponse } from "next/server";

export interface PrintOrderPayload {
  specId: string;
  specLabel: string;
  quantitySheets: number;
  shippingTier: "standard" | "tracked";
  customer: {
    fullName: string;
    email: string;
    street: string;
    postalCode: string;
    city: string;
    country: "DE" | "AT" | "CH";
  };
  sheetDataUrl: string;
}

const PRINT_COST_PER_SHEET_EUR = 3.9;

function getShippingCostEur(
  country: "DE" | "AT" | "CH",
  tier: "standard" | "tracked"
): number {
  if (country === "DE") {
    return tier === "tracked" ? 4.9 : 1.9;
  }
  return tier === "tracked" ? 6.9 : 3.9;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as PrintOrderPayload;

    if (
      !body?.customer?.fullName?.trim() ||
      !body?.customer?.email?.trim() ||
      !body?.customer?.street?.trim() ||
      !body?.customer?.postalCode?.trim() ||
      !body?.customer?.city?.trim() ||
      !body?.sheetDataUrl?.startsWith("data:image/")
    ) {
      return NextResponse.json(
        { error: "Bitte alle Pflichtfelder für die Lieferadresse ausfüllen." },
        { status: 400 }
      );
    }

    const qty = Math.max(1, Math.min(10, Number(body.quantitySheets) || 1));
    const country = ["DE", "AT", "CH"].includes(body.customer.country)
      ? body.customer.country
      : "DE";
    const tier = body.shippingTier === "tracked" ? "tracked" : "standard";

    const printCost = Number((qty * PRINT_COST_PER_SHEET_EUR).toFixed(2));
    const shippingCost = getShippingCostEur(country, tier);
    const totalEur = Number((printCost + shippingCost).toFixed(2));

    const orderId = `PFS-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;

    // Production note:
    // If process.env.PRODIGI_API_KEY or process.env.GELATO_API_KEY is configured,
    // submit body.sheetDataUrl + shipping address directly to the POD provider here.
    // Otherwise, persist order + print sheet to your order queue / email notification.
    const fulfillmentMode = process.env.PRODIGI_API_KEY
      ? "prodigi_api"
      : "manual_or_demo";

    return NextResponse.json({
      success: true,
      orderId,
      fulfillmentMode,
      pricing: {
        printCostEur: printCost,
        shippingCostEur: shippingCost,
        totalEur,
      },
      estimatedDelivery:
        country === "DE" ? "2–4 Werktage" : "3–6 Werktage",
    });
  } catch {
    return NextResponse.json(
      { error: "Bestellung konnte nicht verarbeitet werden." },
      { status: 500 }
    );
  }
}

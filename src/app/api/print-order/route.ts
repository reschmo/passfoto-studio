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
  if (process.env.NEXT_PUBLIC_ENABLE_PRINT_ORDER !== "true") {
    return NextResponse.json(
      { error: "Der Postversand ist derzeit vorübergehend deaktiviert." },
      { status: 503 }
    );
  }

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

    let fulfillmentMode: "live_email" | "live_prodigi" | "demo_only" =
      "demo_only";

    // Option A: Send customer address + 10x15 cm print sheet to owner's inbox via Resend
    if (process.env.RESEND_API_KEY && process.env.ORDER_NOTIFICATION_EMAIL) {
      const base64Img = body.sheetDataUrl.split(",")[1] || "";
      const emailRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from:
            process.env.RESEND_FROM_EMAIL ||
            "Passfoto-Studio <onboarding@resend.dev>",
          to: [process.env.ORDER_NOTIFICATION_EMAIL],
          subject: `Neue Passfoto-Druckbestellung ${orderId} (${totalEur.toFixed(
            2
          )} €)`,
          html: `
            <h2>Neue Druckbestellung: ${orderId}</h2>
            <p><strong>Produkt:</strong> ${body.specLabel} (${qty}× 10×15 cm Bogen)</p>
            <p><strong>Versandart:</strong> ${tier} (${country})</p>
            <p><strong>Gesamtpreis:</strong> ${totalEur.toFixed(2)} €</p>
            <hr />
            <p><strong>Lieferadresse:</strong><br/>
            ${body.customer.fullName}<br/>
            ${body.customer.street}<br/>
            ${body.customer.postalCode} ${body.customer.city}<br/>
            ${country}<br/>
            E-Mail: ${body.customer.email}</p>
          `,
          attachments: base64Img
            ? [
                {
                  filename: `${orderId}-druckbogen-10x15.jpg`,
                  content: base64Img,
                },
              ]
            : [],
        }),
      });

      if (emailRes.ok) {
        fulfillmentMode = "live_email";
      }
    } else if (process.env.PRODIGI_API_KEY) {
      fulfillmentMode = "live_prodigi";
    }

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

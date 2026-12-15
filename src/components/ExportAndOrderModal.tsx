"use client";

import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Heart,
  Image as ImageIcon,
  Info,
  Lock,
  Printer,
  Send,
  Truck,
  X,
} from "lucide-react";
import type { BiometricSpec } from "@/lib/biometricSpecs";
import {
  BackgroundMode,
  canvasToDpiBlob,
  triggerBlobDownload,
} from "@/lib/photoExport";

interface ExportAndOrderModalProps {
  open: boolean;
  mode: "digital" | "print";
  onClose: () => void;
  spec: BiometricSpec;
  singleCanvas: HTMLCanvasElement | null;
  printSheetCanvas: HTMLCanvasElement | null;
  bgMode: BackgroundMode;
}

const PRINT_PRICE_EUR = 3.9;

export default function ExportAndOrderModal({
  open,
  mode,
  onClose,
  spec,
  singleCanvas,
  printSheetCanvas,
  bgMode,
}: ExportAndOrderModalProps) {
  const [singlePreviewUrl, setSinglePreviewUrl] = useState<string>("");
  const [sheetPreviewUrl, setSheetPreviewUrl] = useState<string>("");

  const requirePayment =
    process.env.NEXT_PUBLIC_REQUIRE_PAYMENT === "true";
  const paypalMeBase =
    process.env.NEXT_PUBLIC_PAYPAL_ME_URL ||
    "https://www.paypal.com/paypalme/deinname";

  const [donatedOrPaid, setDonatedOrPaid] = useState<boolean>(false);
  const [downloading, setDownloading] = useState<string | null>(null);

  // Print order state
  const [quantitySheets, setQuantitySheets] = useState<number>(1);
  const [shippingTier, setShippingTier] = useState<"standard" | "tracked">(
    "standard"
  );
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [street, setStreet] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState<"DE" | "AT" | "CH">(spec.country);
  const [orderSubmitting, setOrderSubmitting] = useState(false);
  const [orderError, setOrderError] = useState("");
  const [orderResult, setOrderResult] = useState<{
    orderId: string;
    fulfillmentMode: "live_email" | "live_prodigi" | "demo_only";
    totalEur: number;
    estimatedDelivery: string;
  } | null>(null);

  useEffect(() => {
    setCountry(spec.country);
  }, [spec.country]);

  useEffect(() => {
    if (!open) {
      setOrderResult(null);
      setOrderError("");
    }
  }, [open, mode]);

  useEffect(() => {
    if (!open || !singleCanvas || !printSheetCanvas) return;
    const isTransparent = bgMode === "transparent";
    setSinglePreviewUrl(
      singleCanvas.toDataURL(isTransparent ? "image/png" : "image/jpeg", 0.96)
    );
    setSheetPreviewUrl(printSheetCanvas.toDataURL("image/jpeg", 0.94));
  }, [open, singleCanvas, printSheetCanvas, bgMode]);

  if (!open || !singleCanvas || !printSheetCanvas) return null;

  const shippingCost =
    country === "DE"
      ? shippingTier === "tracked"
        ? 4.9
        : 1.9
      : shippingTier === "tracked"
      ? 6.9
      : 3.9;
  const printTotal = Number(
    (quantitySheets * PRINT_PRICE_EUR + shippingCost).toFixed(2)
  );

  const handleDownloadSingle = async () => {
    if (requirePayment && !donatedOrPaid) return;
    setDownloading("single");
    try {
      const isTransparent = bgMode === "transparent";
      const blob = await canvasToDpiBlob(
        singleCanvas,
        isTransparent ? "image/png" : "image/jpeg",
        1200
      );
      const ext = isTransparent ? "png" : "jpg";
      triggerBlobDownload(blob, `passfoto-${spec.id}-ultra-hd.${ext}`);
    } finally {
      setDownloading(null);
    }
  };

  const handleDownloadSheet = async () => {
    if (requirePayment && !donatedOrPaid) return;
    setDownloading("sheet");
    try {
      const blob = await canvasToDpiBlob(printSheetCanvas, "image/jpeg", 600);
      triggerBlobDownload(blob, `passfoto-druckbogen-10x15-600dpi-${spec.id}.jpg`);
    } finally {
      setDownloading(null);
    }
  };

  const handleOpenPayPal = (amountEur: number) => {
    const url = `${paypalMeBase.replace(/\/$/, "")}/${amountEur.toFixed(2)}EUR`;
    window.open(url, "_blank", "noopener,noreferrer");
    setDonatedOrPaid(true);
  };

  const handlePrintOrderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrderError("");
    setOrderSubmitting(true);
    try {
      const res = await fetch("/api/print-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          specId: spec.id,
          specLabel: `${spec.countryName} - ${spec.documentName}`,
          quantitySheets,
          shippingTier,
          customer: { fullName, email, street, postalCode, city, country },
          sheetDataUrl: sheetPreviewUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setOrderError(data.error || "Fehler bei der Bestellung.");
        return;
      }
      setOrderResult({
        orderId: data.orderId,
        fulfillmentMode: data.fulfillmentMode,
        totalEur: data.pricing.totalEur,
        estimatedDelivery: data.estimatedDelivery,
      });
    } catch {
      setOrderError("Netzwerkfehler. Bitte erneut versuchen.");
    } finally {
      setOrderSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/65 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="relative max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white/95 px-4 py-3.5 backdrop-blur sm:px-5 sm:py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white">
              {mode === "digital" ? (
                <Download className="h-5 w-5" />
              ) : (
                <Printer className="h-5 w-5" />
              )}
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                {mode === "digital"
                  ? "Digital herunterladen"
                  : "Gedruckt per Post bestellen"}
              </h2>
              <p className="text-xs text-slate-500">
                {spec.countryFlag} {spec.documentName} ({spec.widthMm} ×{" "}
                {spec.heightMm} mm)
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Schließen"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* MODE 1: DIGITAL DOWNLOAD ONLY */}
        {mode === "digital" && (
          <div className="space-y-4 p-4 sm:space-y-5 sm:p-5">
            <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
              <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <span className="mb-2 text-xs font-semibold text-slate-600">
                  Einzelbild (1200 DPI Ultra-HD • {spec.exportWidthPx}×
                  {spec.exportHeightPx} px)
                </span>
                {singlePreviewUrl && (
                  <img
                    src={singlePreviewUrl}
                    alt="Passfoto Einzelbild"
                    className={`max-h-40 rounded-lg border border-slate-300 shadow-sm sm:max-h-44 ${
                      bgMode === "transparent" ? "bg-checkerboard" : ""
                    }`}
                  />
                )}
                <p className="mt-2 text-center text-[11px] text-slate-500">
                  Für Online-Uploads (Krankenkasse, Bewerbung, Visum)
                </p>
              </div>

              <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <span className="mb-2 text-xs font-semibold text-slate-600">
                  Druckbogen 10 × 15 cm (600 DPI HD • 6 Fotos)
                </span>
                {sheetPreviewUrl && (
                  <img
                    src={sheetPreviewUrl}
                    alt="10x15 Druckbogen"
                    className="max-h-40 rounded-lg border border-slate-300 shadow-sm sm:max-h-44"
                  />
                )}
                <p className="mt-2 text-center text-[11px] text-slate-500">
                  Für Zuhause oder Sofortdrucker bei dm / Rossmann
                </p>
              </div>
            </div>

            {/* PayPal 1€ Donation / Phase 2 Paywall Box */}
            <div className="rounded-2xl border border-blue-200 bg-gradient-to-br from-blue-50 to-indigo-50 p-4">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                    {requirePayment ? (
                      <Lock className="h-4 w-4 text-blue-600" />
                    ) : (
                      <Heart className="h-4 w-4 text-rose-500" />
                    )}
                    {requirePayment
                      ? "1,00 € für hochauflösenden Download"
                      : "Freiwillige 1,00 € Spende per PayPal"}
                  </div>
                  <p className="text-xs text-slate-600">
                    {requirePayment
                      ? "Schließe die 1,00 € Zahlung ab, um beide Dateien herunterzuladen."
                      : "Du kannst die Webanwendung kostenlos nutzen. Wenn dir das Ergebnis gefällt, unterstütze uns gern mit 1 €!"}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleOpenPayPal(1.0)}
                  className="flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0070ba] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#005ea6]"
                >
                  <span>1,00 € mit PayPal</span>
                  <ExternalLink className="h-4 w-4" />
                </button>
              </div>

              {donatedOrPaid && (
                <div className="mt-3 flex items-center gap-2 rounded-lg bg-emerald-100/80 px-3 py-2 text-xs font-semibold text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Vielen Dank! Deine Downloads sind bereit.
                </div>
              )}
            </div>

            {/* Download Buttons */}
            <div className="grid gap-2.5 sm:grid-cols-2 sm:gap-3">
              <button
                type="button"
                disabled={
                  downloading !== null || (requirePayment && !donatedOrPaid)
                }
                onClick={handleDownloadSingle}
                className="flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white transition hover:bg-slate-800 disabled:opacity-50"
              >
                <ImageIcon className="h-4 w-4" />
                {downloading === "single"
                  ? "Wird erstellt..."
                  : `Einzelbild speichern (${
                      bgMode === "transparent" ? "PNG" : "JPG"
                    })`}
              </button>

              <button
                type="button"
                disabled={
                  downloading !== null || (requirePayment && !donatedOrPaid)
                }
                onClick={handleDownloadSheet}
                className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-blue-700 disabled:opacity-50"
              >
                <Printer className="h-4 w-4" />
                {downloading === "sheet"
                  ? "Wird erstellt..."
                  : "10×15 Druckbogen laden"}
              </button>
            </div>
          </div>
        )}

        {/* MODE 2: PHYSICAL PRINT & SHIPPING ONLY */}
        {mode === "print" && (
          <div className="p-4 sm:p-5">
            {orderResult ? (
              <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-center">
                <CheckCircle2 className="mx-auto h-11 w-11 text-emerald-600" />
                <h3 className="text-lg font-bold text-emerald-950">
                  {orderResult.fulfillmentMode === "demo_only"
                    ? "Test-Bestellung erfasst"
                    : "Druckauftrag erfolgreich eingegangen!"}
                </h3>
                <p className="text-sm text-emerald-900">
                  Bestellnummer:{" "}
                  <span className="font-mono font-bold">
                    {orderResult.orderId}
                  </span>
                </p>
                <p className="text-xs text-emerald-800">
                  Gesamtbetrag inkl. Druck & Versand:{" "}
                  <strong>{orderResult.totalEur.toFixed(2)} €</strong> •
                  Lieferzeit: {orderResult.estimatedDelivery}
                </p>

                {orderResult.fulfillmentMode === "demo_only" && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-left text-xs text-amber-900">
                    <strong>Hinweis für den Betreiber:</strong> Aktuell ist
                    noch kein <code>RESEND_API_KEY</code> (E-Mail-Weiterleitung
                    des Druckbogens an dich) und kein{" "}
                    <code>PRODIGI_API_KEY</code> hinterlegt. Sobald du eines
                    davon in <code>.env.local</code> / Vercel einträgst, werden
                    Bestellungen inkl. 10×15-Druckbogen automatisch zugestellt.
                  </div>
                )}

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => handleOpenPayPal(orderResult.totalEur)}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#0070ba] px-5 py-3 text-sm font-bold text-white hover:bg-[#005ea6]"
                  >
                    {orderResult.totalEur.toFixed(2)} € per PayPal bezahlen
                    <ExternalLink className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handlePrintOrderSubmit} className="space-y-4">
                <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  {sheetPreviewUrl && (
                    <img
                      src={sheetPreviewUrl}
                      alt="Vorschau Druckbogen"
                      className="h-16 w-24 shrink-0 rounded-md border border-slate-300 object-cover"
                    />
                  )}
                  <div className="text-xs text-slate-600">
                    <div className="font-bold text-slate-900">
                      10 × 15 cm Fotobogen (bis zu 6 Passfotos)
                    </div>
                    <p className="mt-0.5">
                      Gedruckt auf glänzendem Premium-Fotopapier (300 DPI) inkl.
                      Schnittmarken.
                    </p>
                  </div>
                </div>

                <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Anzahl Fotobögen
                    </label>
                    <select
                      value={quantitySheets}
                      onChange={(e) =>
                        setQuantitySheets(parseInt(e.target.value, 10))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value={1}>1 Bogen (3,90 €)</option>
                      <option value={2}>2 Bögen (7,80 €)</option>
                      <option value={3}>3 Bögen (11,70 €)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Versandart
                    </label>
                    <select
                      value={shippingTier}
                      onChange={(e) =>
                        setShippingTier(
                          e.target.value as "standard" | "tracked"
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="standard">
                        Standard-Brief ({country === "DE" ? "1,90 €" : "3,90 €"})
                      </option>
                      <option value="tracked">
                        Sendungsverfolgung (
                        {country === "DE" ? "4,90 €" : "6,90 €"})
                      </option>
                    </select>
                  </div>
                </div>

                {/* Delivery Address */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      Vollständiger Name *
                    </label>
                    <input
                      required
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Max Mustermann"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      E-Mail für Bestellbestätigung *
                    </label>
                    <input
                      required
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="max@beispiel.de"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      Straße & Hausnummer *
                    </label>
                    <input
                      required
                      type="text"
                      value={street}
                      onChange={(e) => setStreet(e.target.value)}
                      placeholder="Musterstraße 12"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      PLZ *
                    </label>
                    <input
                      required
                      type="text"
                      value={postalCode}
                      onChange={(e) => setPostalCode(e.target.value)}
                      placeholder="10115"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700">
                      Ort *
                    </label>
                    <input
                      required
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Berlin"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700">
                      Lieferland
                    </label>
                    <select
                      value={country}
                      onChange={(e) =>
                        setCountry(e.target.value as "DE" | "AT" | "CH")
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="DE">🇩🇪 Deutschland</option>
                      <option value="AT">🇦🇹 Österreich</option>
                      <option value="CH">🇨🇭 Schweiz</option>
                    </select>
                  </div>
                </div>

                {/* Price Breakdown */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-sm">
                  <div className="flex justify-between text-slate-600">
                    <span>
                      Fotodruck ({quantitySheets}× 10×15 cm Premium-Fotopapier)
                    </span>
                    <span>
                      {(quantitySheets * PRINT_PRICE_EUR).toFixed(2)} €
                    </span>
                  </div>
                  <div className="mt-1 flex justify-between text-slate-600">
                    <span className="flex items-center gap-1.5">
                      <Truck className="h-4 w-4" />
                      Versandkosten ({country})
                    </span>
                    <span>{shippingCost.toFixed(2)} €</span>
                  </div>
                  <div className="mt-2 flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-slate-900">
                    <span>Gesamtpreis</span>
                    <span>{printTotal.toFixed(2)} €</span>
                  </div>
                </div>

                <div className="flex items-start gap-2 rounded-xl bg-blue-50/70 px-3 py-2 text-[11px] text-blue-900">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                  <span>
                    Nach dem Absenden erhältst du deine Bestellnummer und den
                    direkten PayPal-Zahlungslink.
                  </span>
                </div>

                {orderError && (
                  <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
                    {orderError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={orderSubmitting}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3.5 text-sm font-bold text-white shadow-md transition hover:bg-blue-700 disabled:opacity-60"
                >
                  <Send className="h-4 w-4" />
                  {orderSubmitting
                    ? "Wird übermittelt..."
                    : `Kostenpflichtig bestellen (${printTotal.toFixed(2)} €)`}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

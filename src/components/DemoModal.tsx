"use client";

import React, { useState } from "react";
import {
  Camera,
  CheckCircle2,
  Download,
  Palette,
  Printer,
  Sparkles,
  Upload,
  X,
} from "lucide-react";

interface DemoModalProps {
  open: boolean;
  onClose: () => void;
  onUseDemoPhoto: (canvas: HTMLCanvasElement) => void;
}

const DEMO_BGS = [
  { id: "room", label: "Original", color: "room" },
  { id: "transparent", label: "Transparent", color: "transparent" },
  { id: "white", label: "Weiß", color: "#FFFFFF" },
  { id: "gray", label: "Hellgrau", color: "#F0F2F5" },
  { id: "blue", label: "Blau", color: "#DCE8F5" },
];

/**
 * Generates a clean, high-resolution synthetic studio portrait onto a canvas
 * so users can test cropping, background switching, and 10x15 export immediately.
 */
export function createDemoPortraitCanvas(): HTMLCanvasElement {
  const w = 900;
  const h = 1150;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  // Soft indoor background gradient (simulating natural room wall)
  const bgGrad = ctx.createLinearGradient(0, 0, w, h);
  bgGrad.addColorStop(0, "#cbd5e1");
  bgGrad.addColorStop(0.5, "#e2e8f0");
  bgGrad.addColorStop(1, "#94a3b8");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle window frame lines in background so background removal difference is obvious
  ctx.strokeStyle = "rgba(100,116,139,0.28)";
  ctx.lineWidth = 6;
  ctx.strokeRect(80, 120, 220, 420);
  ctx.strokeRect(610, 150, 200, 360);

  // Shoulders / Suit jacket
  ctx.fillStyle = "#1e293b";
  ctx.beginPath();
  ctx.ellipse(w / 2, h + 40, 340, 340, 0, Math.PI, 0);
  ctx.fill();

  // White shirt collar
  ctx.fillStyle = "#f8fafc";
  ctx.beginPath();
  ctx.moveTo(w / 2 - 90, 830);
  ctx.lineTo(w / 2, 990);
  ctx.lineTo(w / 2 + 90, 830);
  ctx.closePath();
  ctx.fill();

  // Neck
  ctx.fillStyle = "#e8be9e";
  ctx.fillRect(w / 2 - 68, 690, 136, 175);
  ctx.fillStyle = "rgba(180,120,85,0.22)";
  ctx.beginPath();
  ctx.ellipse(w / 2, 745, 68, 35, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hair back volume
  ctx.fillStyle = "#2b1e16";
  ctx.beginPath();
  ctx.ellipse(w / 2, 430, 195, 240, 0, 0, Math.PI * 2);
  ctx.fill();

  // Ears
  ctx.fillStyle = "#e2b290";
  ctx.beginPath();
  ctx.ellipse(w / 2 - 172, 515, 22, 45, -0.08, 0, Math.PI * 2);
  ctx.ellipse(w / 2 + 172, 515, 22, 45, 0.08, 0, Math.PI * 2);
  ctx.fill();

  // Face oval
  const skinGrad = ctx.createRadialGradient(
    w / 2 - 20,
    460,
    30,
    w / 2,
    500,
    240
  );
  skinGrad.addColorStop(0, "#f5cfb2");
  skinGrad.addColorStop(1, "#dfae8a");
  ctx.fillStyle = skinGrad;
  ctx.beginPath();
  ctx.ellipse(w / 2, 505, 168, 222, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hair top & side bangs
  ctx.fillStyle = "#2b1e16";
  ctx.beginPath();
  ctx.moveTo(w / 2 - 174, 470);
  ctx.bezierCurveTo(
    w / 2 - 180,
    260,
    w / 2 + 180,
    260,
    w / 2 + 174,
    470
  );
  ctx.bezierCurveTo(
    w / 2 + 135,
    350,
    w / 2 + 25,
    330,
    w / 2 - 20,
    360
  );
  ctx.bezierCurveTo(
    w / 2 - 80,
    335,
    w / 2 - 150,
    370,
    w / 2 - 174,
    470
  );
  ctx.fill();

  // Eyebrows
  ctx.strokeStyle = "#2b1e16";
  ctx.lineWidth = 10;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(w / 2 - 110, 445);
  ctx.quadraticCurveTo(w / 2 - 70, 430, w / 2 - 30, 444);
  ctx.moveTo(w / 2 + 30, 444);
  ctx.quadraticCurveTo(w / 2 + 70, 430, w / 2 + 110, 445);
  ctx.stroke();

  // Eyes (open, looking straight ahead)
  for (const side of [-1, 1]) {
    const ex = w / 2 + side * 68;
    const ey = 485;
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.ellipse(ex, ey, 28, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#3b2f2f";
    ctx.beginPath();
    ctx.arc(ex, ey, 12, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.arc(ex, ey, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(ex + 3, ey - 3, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Nose subtle shading
  ctx.strokeStyle = "rgba(160,100,70,0.45)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(w / 2, 488);
  ctx.lineTo(w / 2 - 8, 565);
  ctx.quadraticCurveTo(w / 2, 576, w / 2 + 12, 565);
  ctx.stroke();

  // Neutral closed mouth
  ctx.strokeStyle = "#a85c52";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 48, 625);
  ctx.quadraticCurveTo(w / 2, 632, w / 2 + 48, 625);
  ctx.stroke();

  return canvas;
}

export default function DemoModal({
  open,
  onClose,
  onUseDemoPhoto,
}: DemoModalProps) {
  const [selectedBg, setSelectedBg] = useState<string>("gray");
  const [showOverlay, setShowOverlay] = useState(true);

  if (!open) return null;

  const activeBg = DEMO_BGS.find((b) => b.id === selectedBg) || DEMO_BGS[3];

  const handleLoadSample = () => {
    const demoCanvas = createDemoPortraitCanvas();
    onUseDemoPhoto(demoCanvas);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 backdrop-blur-sm">
      <div className="relative max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white/95 px-5 py-4 backdrop-blur">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                So funktioniert’s (Interaktive Demo)
              </h2>
              <p className="text-xs text-slate-500">
                In 4 Schritten zum perfekten Passfoto – direkt im Browser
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

        <div className="grid gap-6 p-5 md:grid-cols-2">
          {/* Interactive visual preview */}
          <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div
              className={`relative aspect-[35/45] w-52 overflow-hidden rounded-xl border-2 border-slate-300 shadow-md ${
                activeBg.color === "transparent" ? "bg-checkerboard" : ""
              }`}
              style={{
                backgroundColor:
                  activeBg.color !== "room" && activeBg.color !== "transparent"
                    ? activeBg.color
                    : undefined,
                backgroundImage:
                  activeBg.color === "room"
                    ? "linear-gradient(135deg, #cbd5e1 0%, #e2e8f0 50%, #94a3b8 100%)"
                    : undefined,
              }}
            >
              {/* Simulated room background details when Original selected */}
              {activeBg.color === "room" && (
                <div className="pointer-events-none absolute inset-0 opacity-35">
                  <div className="absolute left-3 top-5 h-24 w-12 border-2 border-slate-600" />
                  <div className="absolute right-3 top-6 h-20 w-10 border-2 border-slate-600" />
                </div>
              )}

              {/* Clean vector portrait silhouette */}
              <svg
                viewBox="0 0 210 270"
                className="relative z-10 h-full w-full"
              >
                {/* Suit */}
                <ellipse cx="105" cy="272" rx="82" ry="72" fill="#1e293b" />
                <polygon points="84,205 105,244 126,205" fill="#f8fafc" />
                {/* Neck */}
                <rect x="89" y="168" width="32" height="42" fill="#e5b898" />
                {/* Hair back */}
                <ellipse cx="105" cy="108" rx="46" ry="56" fill="#2b1e16" />
                {/* Face */}
                <ellipse cx="105" cy="122" rx="39" ry="52" fill="#f2cbb0" />
                {/* Hair front */}
                <path
                  d="M66,115 C64,62 146,62 144,115 C135,84 112,80 100,88 C86,82 72,92 66,115 Z"
                  fill="#2b1e16"
                />
                {/* Eyes */}
                <circle cx="88" cy="116" r="4" fill="#1e293b" />
                <circle cx="122" cy="116" r="4" fill="#1e293b" />
                {/* Neutral mouth */}
                <path
                  d="M93,148 Q105,151 117,148"
                  stroke="#9f5850"
                  strokeWidth="2.5"
                  fill="none"
                  strokeLinecap="round"
                />
              </svg>

              {/* Biometric guide overlay */}
              {showOverlay && (
                <svg
                  viewBox="0 0 210 270"
                  className="pointer-events-none absolute inset-0 z-20 h-full w-full"
                >
                  <ellipse
                    cx="105"
                    cy="120"
                    rx="52"
                    ry="68"
                    fill="none"
                    stroke="#16a34a"
                    strokeWidth="2"
                    strokeDasharray="6 4"
                  />
                  <line
                    x1="20"
                    y1="116"
                    x2="190"
                    y2="116"
                    stroke="#16a34a"
                    strokeWidth="1.2"
                    strokeDasharray="4 3"
                  />
                  <text
                    x="105"
                    y="258"
                    textAnchor="middle"
                    fontSize="10"
                    fill="#15803d"
                    fontWeight="bold"
                  >
                    35 × 45 mm • Biometrie OK
                  </text>
                </svg>
              )}
            </div>

            <div className="mt-4 w-full">
              <p className="mb-1.5 text-center text-xs font-medium text-slate-600">
                Hintergrund direkt in der Demo testen:
              </p>
              <div className="flex flex-wrap justify-center gap-1.5">
                {DEMO_BGS.map((bg) => (
                  <button
                    key={bg.id}
                    onClick={() => setSelectedBg(bg.id)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      selectedBg === bg.id
                        ? "border-blue-600 bg-blue-50 text-blue-700"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {bg.label}
                  </button>
                ))}
              </div>
              <label className="mt-3 flex cursor-pointer items-center justify-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={showOverlay}
                  onChange={(e) => setShowOverlay(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                Biometrie-Schablone anzeigen
              </label>
            </div>
          </div>

          {/* 4-Step Guide & Do's/Don'ts */}
          <div className="flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-100 text-blue-700">
                  <Camera className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    1. Richtig vor die Kamera setzen (oder Foto hochladen)
                  </h3>
                  <p className="text-xs text-slate-600">
                    Kopf gerade halten, neutral schauen (nicht lächeln) und
                    auf gleichmäßiges Licht von vorne achten. Unser Live-Check
                    sagt dir sofort, wenn alles grün ist.
                  </p>
                </div>
              </div>

              <div className="flex gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-700">
                  <Palette className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    2. Hintergrund behalten, entfernen oder einfärben
                  </h3>
                  <p className="text-xs text-slate-600">
                    Unsere Browser-KI schneidet störende Hintergründe direkt
                    auf deinem Gerät aus – wähle Reinweiß, Hellgrau, Transparent
                    oder deine Wunschfarbe.
                  </p>
                </div>
              </div>

              <div className="flex gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                  <Download className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    3. Digital speichern (600 DPI & 10×15 Druckbogen)
                  </h3>
                  <p className="text-xs text-slate-600">
                    Lade das fertige Foto sofort herunter (auf Wunsch mit
                    freiwilliger 1-€-Spende per PayPal).
                  </p>
                </div>
              </div>

              <div className="flex gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                  <Printer className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    4. Oder gedruckt per Post bestellen
                  </h3>
                  <p className="text-xs text-slate-600">
                    Kein Drucker? Bestelle den fertigen 6er-Fotobogen direkt
                    auf Fotopapier nach Hause (zzgl. Druck- & Versandkosten).
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
              <div className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                100 % Datenschutz direkt auf deinem Gerät
              </div>
              <p className="mt-1 text-emerald-800">
                Kamera-Analyse und Hintergrundentfernung laufen lokal in deinem
                Browser (Chrome/Firefox/Safari) – ohne Upload auf fremde Server.
              </p>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                onClick={handleLoadSample}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
              >
                <Upload className="h-4 w-4" />
                Testfoto in Editor laden
              </button>
              <button
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Selbst starten
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

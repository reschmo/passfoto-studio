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
  onUseDemoPhoto: () => void;
}

const DEMO_STEPS = [
  {
    icon: Camera,
    color: "bg-blue-100 text-blue-700",
    title: "1. Frontal vor der Kamera sitzen (oder Foto hochladen)",
    desc: "Kopf gerade halten, neutral schauen (nicht lächeln) und beide Schultern sichtbar im Bild lassen.",
  },
  {
    icon: Palette,
    color: "bg-indigo-100 text-indigo-700",
    title: "2. Hintergrund automatisch auf Hellgrau (Standard)",
    desc: "Die Browser-KI entfernt unruhige Zimmer-Hintergründe lokal auf deinem Gerät – oder du wählst Original, Reinweiß, Transparent oder eine Wunschfarbe.",
  },
  {
    icon: Download,
    color: "bg-emerald-100 text-emerald-700",
    title: "3. Digital herunterladen (600 DPI & 10×15 Druckbogen)",
    desc: "Einzelbild für Online-Uploads oder 6er-Bogen für den Ausdruck bei dm/Rossmann/Zuhause.",
  },
  {
    icon: Printer,
    color: "bg-slate-100 text-slate-500",
    title: "4. Gedruckt per Post (Demnächst verfügbar)",
    desc: "Aktuell erhältst du sofort den fertigen 10×15-Druckbogen zum Selbstausdrucken (z. B. bei dm/Rossmann). Postversand folgt in Kürze.",
  },
];

export default function DemoModal({
  open,
  onClose,
  onUseDemoPhoto,
}: DemoModalProps) {
  const [showOverlay, setShowOverlay] = useState(true);

  if (!open) return null;

  const handleLoadSample = () => {
    onUseDemoPhoto();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="relative max-h-[90dvh] w-full max-w-3xl overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white/95 px-4 py-3.5 backdrop-blur sm:px-5 sm:py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                So funktioniert’s (Demo)
              </h2>
              <p className="text-xs text-slate-500">
                Mit echtem Beispiel-Porträt direkt im Editor testen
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

        <div className="grid gap-5 p-4 sm:p-5 md:grid-cols-2">
          {/* Real sample photo preview */}
          <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="relative aspect-[35/45] w-48 overflow-hidden rounded-xl border-2 border-slate-300 bg-slate-200 shadow-md sm:w-52">
              <img
                src="/demo-portrait.jpg"
                alt="Demo Porträtfoto"
                className="h-full w-full object-cover"
              />

              {showOverlay && (
                <svg
                  viewBox="0 0 210 270"
                  className="pointer-events-none absolute inset-0 z-20 h-full w-full"
                >
                  <ellipse
                    cx="105"
                    cy="118"
                    rx="54"
                    ry="72"
                    fill="none"
                    stroke="#16a34a"
                    strokeWidth="2.2"
                    strokeDasharray="6 4"
                  />
                  <line
                    x1="20"
                    y1="112"
                    x2="190"
                    y2="112"
                    stroke="#16a34a"
                    strokeWidth="1.2"
                    strokeDasharray="4 3"
                  />
                  <text
                    x="105"
                    y="256"
                    textAnchor="middle"
                    fontSize="10"
                    fill="#15803d"
                    fontWeight="bold"
                    style={{ textShadow: "0 1px 2px rgba(255,255,255,0.9)" }}
                  >
                    35 × 45 mm • Kopf & Schultern OK
                  </text>
                </svg>
              )}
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

          {/* 4-Step Guide */}
          <div className="flex flex-col justify-between gap-4">
            <div className="space-y-3">
              {DEMO_STEPS.map((st, idx) => {
                const Icon = st.icon;
                return (
                  <div key={idx} className="flex gap-3">
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${st.color}`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">
                        {st.title}
                      </h3>
                      <p className="text-xs text-slate-600">{st.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
              <div className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                100 % echte KI-Prüfung lokal auf deinem Gerät
              </div>
              <p className="mt-1 text-emerald-800">
                Auch beim Testfoto läuft die echte 8-Punkte-Biometrieprüfung und
                KI-Hintergrundentfernung direkt in deinem Browser.
              </p>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                onClick={handleLoadSample}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
              >
                <Upload className="h-4 w-4" />
                Testfoto prüfen & bearbeiten
              </button>
              <button
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Schließen
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

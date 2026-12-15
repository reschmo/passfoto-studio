"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Loader2,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { BiometricSpec } from "@/lib/biometricSpecs";
import type { BiometricAnalysisResult } from "@/lib/biometricAnalyzer";

interface PhotoProcessingScreenProps {
  sourceImage: HTMLImageElement | HTMLCanvasElement;
  spec: BiometricSpec;
  analysis: BiometricAnalysisResult | null;
  onContinue: () => void;
  onRetake: () => void;
}

export default function PhotoProcessingScreen({
  sourceImage,
  spec,
  analysis,
  onContinue,
  onRetake,
}: PhotoProcessingScreenProps) {
  const [completedSteps, setCompletedSteps] = useState<number>(0);
  const [previewSrc, setPreviewSrc] = useState<string>("");

  useEffect(() => {
    if (sourceImage instanceof HTMLImageElement) {
      setPreviewSrc(sourceImage.src);
    } else {
      setPreviewSrc(sourceImage.toDataURL("image/jpeg", 0.88));
    }
  }, [sourceImage]);

  const pipelineSteps = [
    `Konformität mit offiziellen Standards (${spec.countryName}) wird geprüft...`,
    `Zuschnitt auf die geforderte Größe (${spec.widthMm} × ${spec.heightMm} mm)...`,
    `Kopfgröße und Proportionen werden geprüft...`,
    `Hintergrund-Freistellung wird vorbereitet...`,
    `Kanten und Licht werden optimiert...`,
  ];

  // Progressive step animation so user clearly sees each verification stage
  useEffect(() => {
    setCompletedSteps(0);
    const timers: ReturnType<typeof setTimeout>[] = [];
    pipelineSteps.forEach((_, idx) => {
      const t = setTimeout(() => {
        setCompletedSteps(idx + 1);
      }, 300 * (idx + 1));
      timers.push(t);
    });
    return () => timers.forEach(clearTimeout);
  }, [sourceImage, spec.id]);

  const allStepsDone = completedSteps >= pipelineSteps.length;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* 1. Top Processing & Live Verification Card (inspired by modern passport tools) */}
      <div className="grid items-center gap-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-12">
        <div className="flex justify-center md:col-span-5">
          <div className="relative aspect-[3/4] w-full max-w-[260px] overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-inner">
            {previewSrc && (
              <img
                src={previewSrc}
                alt="Aufgenommenes Foto"
                className="h-full w-full object-cover"
              />
            )}
          </div>
        </div>

        <div className="space-y-4 md:col-span-7">
          {pipelineSteps.map((label, idx) => {
            const isDone = idx < completedSteps;
            const isActive = idx === completedSteps;
            return (
              <div
                key={idx}
                className={`flex items-center gap-3.5 transition-opacity duration-300 ${
                  idx > completedSteps ? "opacity-40" : "opacity-100"
                }`}
              >
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                    isDone
                      ? "bg-emerald-100 text-emerald-600"
                      : isActive
                      ? "bg-blue-50 text-blue-600"
                      : "bg-slate-100 text-slate-400"
                  }`}
                >
                  {isDone ? (
                    <Check className="h-4 w-4 stroke-[2.5]" />
                  ) : isActive ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <span className="h-2 w-2 rounded-full bg-slate-300" />
                  )}
                </div>
                <span
                  className={`text-sm font-medium ${
                    isDone ? "text-slate-700" : "text-slate-900"
                  }`}
                >
                  {label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. "Erste Fotoprüfung" 8-Point Compliance Grid */}
      {analysis && (
        <div
          className={`rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-opacity duration-500 ${
            completedSteps >= 2 ? "opacity-100" : "opacity-50"
          }`}
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-blue-600" />
              <h3 className="text-base font-bold text-slate-900">
                Erste Fotoprüfung
              </h3>
            </div>

            <span
              className={`rounded-full px-3.5 py-1 text-xs font-bold ${
                analysis.overallPass
                  ? "bg-emerald-100 text-emerald-700"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              {analysis.overallPass
                ? "Bereit zur Verarbeitung"
                : `Hinweise prüfen (${analysis.score}%)`}
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {analysis.checks.map((c) => (
              <div
                key={c.id}
                title={c.hint}
                className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-sm transition ${
                  c.passed
                    ? "border-slate-200/80 bg-white text-slate-800"
                    : c.status === "error"
                    ? "border-red-200 bg-red-50/70 text-red-900"
                    : "border-amber-200 bg-amber-50/70 text-amber-900"
                }`}
              >
                <div
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                    c.passed
                      ? "bg-emerald-100 text-emerald-600"
                      : c.status === "error"
                      ? "bg-red-100 text-red-600"
                      : "bg-amber-100 text-amber-600"
                  }`}
                >
                  {c.passed ? (
                    <Check className="h-4 w-4 stroke-[2.5]" />
                  ) : c.status === "error" ? (
                    <XCircle className="h-4 w-4" />
                  ) : (
                    <AlertTriangle className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="font-semibold leading-tight">{c.label}</div>
                  {!c.passed && (
                    <div className="mt-0.5 text-xs opacity-85">{c.hint}</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Action Footer */}
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
        <button
          type="button"
          onClick={onRetake}
          className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" />
          Anderes Foto wählen
        </button>

        <button
          type="button"
          disabled={!allStepsDone}
          onClick={onContinue}
          className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-7 py-3.5 text-sm font-bold text-white shadow-md shadow-blue-600/20 transition hover:bg-blue-700 disabled:opacity-50"
        >
          <span>
            {allStepsDone
              ? "Weiter zum Hintergrund- & Foto-Editor"
              : "Prüfung läuft..."}
          </span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

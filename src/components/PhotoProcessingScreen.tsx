"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Loader2,
  RotateCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import type { BiometricSpec } from "@/lib/biometricSpecs";
import {
  BiometricAnalysisResult,
  computePassportCrop,
  CropRect,
  evaluateFaceDetection,
  getImageFaceLandmarker,
} from "@/lib/biometricAnalyzer";
import { generatePortraitAlphaMask } from "@/lib/backgroundRemover";
import { straightenSourceCanvas } from "@/lib/photoExport";

export interface ProcessedPhotoBundle {
  workingImage: HTMLImageElement | HTMLCanvasElement;
  analysis: BiometricAnalysisResult | null;
  alphaMaskCanvas: HTMLCanvasElement | null;
  refinedCropRect: CropRect | null;
  straightenedByDeg: number;
}

interface PhotoProcessingScreenProps {
  rawSourceImage: HTMLImageElement | HTMLCanvasElement;
  spec: BiometricSpec;
  onReady: (bundle: ProcessedPhotoBundle) => void;
  onRetake: () => void;
}

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 40));
  });
}

export default function PhotoProcessingScreen({
  rawSourceImage,
  spec,
  onReady,
  onRetake,
}: PhotoProcessingScreenProps) {
  const [activeStage, setActiveStage] = useState<number>(0); // 0..4 (4 = all done)
  const [previewSrc, setPreviewSrc] = useState<string>("");
  const [straightenedDeg, setStraightenedDeg] = useState<number>(0);
  const [faceBoxNorm, setFaceBoxNorm] = useState<{
    cx: number;
    cy: number;
    rx: number;
    ry: number;
  } | null>(null);
  const [fatalError, setFatalError] = useState<string>("");
  const [finishedBundle, setFinishedBundle] =
    useState<ProcessedPhotoBundle | null>(null);

  useEffect(() => {
    if (rawSourceImage instanceof HTMLImageElement) {
      setPreviewSrc(rawSourceImage.src);
    } else {
      setPreviewSrc(rawSourceImage.toDataURL("image/jpeg", 0.92));
    }
  }, [rawSourceImage]);

  useEffect(() => {
    let cancelled = false;

    async function runPipeline() {
      setActiveStage(0);
      setFatalError("");
      setFinishedBundle(null);
      setStraightenedDeg(0);
      setFaceBoxNorm(null);

      const getDims = (el: HTMLImageElement | HTMLCanvasElement) =>
        el instanceof HTMLImageElement
          ? { w: el.naturalWidth, h: el.naturalHeight }
          : { w: el.width, h: el.height };

      let workingImg: HTMLImageElement | HTMLCanvasElement = rawSourceImage;
      let finalEval: BiometricAnalysisResult | null = null;
      let appliedDeg = 0;

      // STAGE 1: Real Face & Landmark Detection
      await nextAnimationFrame();
      try {
        const landmarker = await getImageFaceLandmarker();
        if (cancelled) return;
        const { w, h } = getDims(workingImg);
        const res = landmarker.detect(workingImg);
        const initialEval = evaluateFaceDetection(
          res.faceLandmarks,
          res.faceBlendshapes,
          res.facialTransformationMatrixes,
          w,
          h,
          spec,
          workingImg,
          undefined,
          false,
          false
        );

        if (!initialEval.faceDetected) {
          if (!cancelled) {
            setFatalError(
              "Kein Gesicht erkannt. Bitte mache ein klares Frontal-Porträtfoto mit gutem Licht."
            );
          }
          return;
        }
        if (initialEval.multipleFaces) {
          if (!cancelled) {
            setFatalError(
              "Mehrere Personen im Bild erkannt. Auf einem Passfoto darf nur eine Person zu sehen sein."
            );
          }
          return;
        }

        if (initialEval.geometry) {
          setFaceBoxNorm({
            cx: (initialEval.geometry.centerX / w) * 100,
            cy:
              (((initialEval.geometry.foreheadY + initialEval.geometry.chinY) /
                2) /
                h) *
              100,
            rx: ((initialEval.geometry.faceWidth * 0.56) / w) * 100,
            ry:
              (((initialEval.geometry.chinY - initialEval.geometry.foreheadY) *
                0.65) /
                h) *
              100,
          });
        }

        finalEval = initialEval;
        setActiveStage(1);
        await nextAnimationFrame();

        // STAGE 2: Automatic Head-Tilt Straightening (rotates crooked photos upright!)
        const roll = initialEval.pose.roll;
        if (
          initialEval.geometry &&
          Math.abs(roll) >= 0.45 &&
          Math.abs(roll) <= 22
        ) {
          const straightened = straightenSourceCanvas(
            workingImg,
            initialEval.geometry.centerX,
            initialEval.geometry.eyeY,
            -roll
          );
          workingImg = straightened;
          appliedDeg = Number(Math.abs(roll).toFixed(1));
          if (!cancelled) {
            setStraightenedDeg(appliedDeg);
            setPreviewSrc(straightened.toDataURL("image/jpeg", 0.92));
          }

          // Re-evaluate landmarks on the newly upright photo so crop & pose are 100% exact
          const res2 = landmarker.detect(straightened);
          finalEval = evaluateFaceDetection(
            res2.faceLandmarks,
            res2.faceBlendshapes,
            res2.facialTransformationMatrixes,
            straightened.width,
            straightened.height,
            spec,
            straightened,
            undefined,
            false,
            false
          );
        }
      } catch {
        // Fallback if WASM offline: continue to background removal & manual editor
        finalEval = null;
      }

      if (cancelled) return;
      setActiveStage(2);
      await nextAnimationFrame();

      // STAGE 3 & 4: Biometric Crop + ROI Multiclass Background Removal
      let maskCanvas: HTMLCanvasElement | null = null;
      let refinedCrop: CropRect | null = finalEval?.cropRect || null;

      try {
        setActiveStage(3);
        await nextAnimationFrame();
        const maskRes = await generatePortraitAlphaMask(
          workingImg,
          "multiclass",
          undefined,
          finalEval?.cropRect,
          finalEval?.geometry
        );
        if (cancelled) return;
        maskCanvas = maskRes.maskCanvas;

        if (maskRes.detectedCrownY !== null && finalEval?.geometry) {
          const { w, h } = getDims(workingImg);
          refinedCrop = computePassportCrop(
            spec,
            maskRes.detectedCrownY,
            finalEval.geometry.chinY,
            finalEval.geometry.centerX,
            w,
            h
          );
        }
      } catch {
        maskCanvas = null;
      }

      if (cancelled) return;
      setActiveStage(4);

      const bundle: ProcessedPhotoBundle = {
        workingImage: workingImg,
        analysis: finalEval,
        alphaMaskCanvas: maskCanvas,
        refinedCropRect: refinedCrop,
        straightenedByDeg: appliedDeg,
      };
      setFinishedBundle(bundle);

      // Auto-advance straight to the finished Passfoto if compliant!
      if (!finalEval || finalEval.overallPass) {
        setTimeout(() => {
          if (!cancelled) {
            onReady(bundle);
          }
        }, 420);
      }
    }

    runPipeline();

    return () => {
      cancelled = true;
    };
  }, [rawSourceImage, spec, onReady]);

  const steps = [
    {
      title: "Gesicht & Biometrie-Punkte scannen",
      subtitle: "Augenlinie, Kinn, Scheitel und Proportionen vermessen",
    },
    {
      title: "Kopfhaltung automatisch begradigen",
      subtitle:
        straightenedDeg > 0
          ? `Schiefe Haltung automatisch um ${straightenedDeg}° gerade gerichtet`
          : "Horizontale Augenachse auf 0,0° ausgerichtet",
    },
    {
      title: `Offizieller Zuschnitt (${spec.widthMm} × ${spec.heightMm} mm)`,
      subtitle: `Exakte Kopfhöhe & Schulter-Proportionen (${spec.countryName})`,
    },
    {
      title: `Hintergrund durch ${
        spec.id === "de-visum-usa" ? "Reinweiß" : "Biometrie-Hellgrau"
      } ersetzen`,
      subtitle: "Haare, Konturen & Kanten freistellen",
    },
  ];

  const isScanning = activeStage < 4 && !fatalError;
  const analysis = finishedBundle?.analysis;
  const hasWarnings = Boolean(
    activeStage >= 4 && analysis && !analysis.overallPass
  );

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="grid items-center gap-6 rounded-3xl border border-slate-200 bg-white p-5 shadow-md sm:p-7 md:grid-cols-12">
        {/* Right on desktop / Top on mobile: PhotoAiD-style Green Biometric Laser Scanner */}
        <div className="order-1 flex flex-col items-center md:order-2 md:col-span-5">
          <div className="relative aspect-[35/45] w-full max-w-[260px] overflow-hidden rounded-2xl border-2 border-slate-200 bg-slate-900 shadow-lg">
            {previewSrc && (
              <img
                src={previewSrc}
                alt="Biometrie-Scan"
                className="h-full w-full object-cover transition-all duration-300"
              />
            )}

            {/* Biometric Targeting Mesh & Corner Brackets */}
            <svg
              viewBox="0 0 100 128"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 z-10 h-full w-full"
            >
              {/* Corner brackets */}
              <path
                d="M 8 20 L 8 8 L 20 8 M 80 8 L 92 8 L 92 20 M 8 108 L 8 120 L 20 120 M 80 120 L 92 120 L 92 108"
                fill="none"
                stroke="#35bb81"
                strokeWidth="1.6"
                strokeLinecap="round"
              />

              {faceBoxNorm && (
                <>
                  <ellipse
                    cx={faceBoxNorm.cx}
                    cy={faceBoxNorm.cy * 1.28}
                    rx={faceBoxNorm.rx}
                    ry={faceBoxNorm.ry * 1.28}
                    fill="none"
                    stroke="rgba(53, 187, 129, 0.85)"
                    strokeWidth="0.9"
                    strokeDasharray="2.5 2"
                  />
                  <line
                    x1={faceBoxNorm.cx - faceBoxNorm.rx * 1.15}
                    y1={faceBoxNorm.cy * 1.28 - faceBoxNorm.ry * 0.18}
                    x2={faceBoxNorm.cx + faceBoxNorm.rx * 1.15}
                    y2={faceBoxNorm.cy * 1.28 - faceBoxNorm.ry * 0.18}
                    stroke="rgba(255, 255, 255, 0.8)"
                    strokeWidth="0.6"
                    strokeDasharray="2 2"
                  />
                </>
              )}
            </svg>

            {/* Sweeping Green Biometric Laser + Dual Vertical Glow */}
            {isScanning && (
              <>
                <div className="biometric-laser-glow-down" />
                <div className="biometric-laser-glow-up" />
                <div className="biometric-laser-line" />
              </>
            )}

            {/* Straightened badge overlay */}
            {straightenedDeg > 0 && (
              <div className="absolute bottom-2.5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-emerald-600/95 px-2.5 py-1 text-[10px] font-bold text-white shadow">
                <RotateCw className="h-3 w-3" />
                Automatisch um {straightenedDeg}° begradigt
              </div>
            )}
          </div>
        </div>

        {/* Left on desktop / Bottom on mobile: Connected Vertical Step Timeline */}
        <div className="order-2 md:order-1 md:col-span-7">
          <div className="mb-4">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-[#269866]">
              <ShieldCheck className="h-3.5 w-3.5" />
              KI-Biometrie-Scanner ({spec.countryFlag} {spec.documentName})
            </span>
            <h2 className="mt-2 text-lg font-extrabold text-slate-900 sm:text-xl">
              {fatalError
                ? "Foto konnte nicht verwendet werden"
                : activeStage < 4
                ? "Dein Passfoto wird automatisch ausgerichtet & optimiert..."
                : hasWarnings
                ? "Prüfung abgeschlossen – bitte Hinweise beachten"
                : "Perfekt! Dein Passfoto ist fertig."}
            </h2>
          </div>

          {fatalError ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
                <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                <span>{fatalError}</span>
              </div>
              <button
                type="button"
                onClick={onRetake}
                className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white shadow hover:bg-blue-700"
              >
                <ArrowLeft className="h-4 w-4" />
                Neues Foto aufnehmen / hochladen
              </button>
            </div>
          ) : (
            <div className="space-y-0">
              {steps.map((st, idx) => {
                const isDone = idx < activeStage;
                const isCurrent = idx === activeStage && activeStage < 4;
                const isLast = idx === steps.length - 1;

                return (
                  <div key={idx} className="flex gap-3.5">
                    {/* Circle + Vertical Connector Line */}
                    <div className="flex flex-col items-center">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-all ${
                          isDone
                            ? "bg-[#35bb81] text-white shadow-xs"
                            : isCurrent
                            ? "bg-slate-900 text-white ring-4 ring-blue-100"
                            : "border border-slate-300 bg-white text-slate-400"
                        }`}
                      >
                        {isDone ? (
                          <Check className="h-4 w-4 stroke-[2.8]" />
                        ) : isCurrent ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          idx + 1
                        )}
                      </div>
                      {!isLast && (
                        <div
                          className={`my-1 w-0.5 flex-1 transition-colors ${
                            isDone ? "bg-[#35bb81]" : "bg-slate-200"
                          }`}
                          style={{ minHeight: "18px" }}
                        />
                      )}
                    </div>

                    <div className="pb-4 pt-1">
                      <div
                        className={`text-sm font-bold leading-snug ${
                          isDone || isCurrent
                            ? "text-slate-900"
                            : "text-slate-400"
                        }`}
                      >
                        {st.title}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500">
                        {st.subtitle}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Only shown if warnings exist (when clean, auto-advances straight to PhotoEditor!) */}
      {hasWarnings && analysis && finishedBundle && (
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              Biometrie-Prüfstatus
            </h3>
            <span className="rounded-full bg-[#ffe1e0] px-3 py-1 text-xs font-bold text-[#ec5163]">
              Hinweise gefunden
            </span>
          </div>

          <div className="divide-y divide-slate-100">
            {analysis.checks.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between gap-3 py-2.5 text-xs sm:text-sm"
              >
                <div>
                  <span className="font-semibold text-slate-800">
                    {c.label}
                  </span>
                  {!c.passed && (
                    <span className="ml-2 text-xs text-slate-500">
                      — {c.hint}
                    </span>
                  )}
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    c.passed
                      ? "bg-[#effbf6] text-[#35b67c]"
                      : "bg-[#ffe1e0] text-[#ec5163]"
                  }`}
                >
                  {c.passed ? "OK" : "Prüfen"}
                </span>
              </div>
            ))}
          </div>

          <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
            <button
              type="button"
              onClick={onRetake}
              className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white shadow hover:bg-blue-700"
            >
              <ArrowLeft className="h-4 w-4" />
              Neues Foto aufnehmen
            </button>

            <button
              type="button"
              onClick={() => onReady(finishedBundle)}
              className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-800 hover:bg-slate-50"
            >
              <span>Trotzdem weiter zum Ergebnis</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  RefreshCw,
  SwitchCamera,
  Timer,
  XCircle,
} from "lucide-react";
import type { BiometricSpec } from "@/lib/biometricSpecs";
import {
  BiometricAnalysisResult,
  evaluateFaceDetection,
  getVideoFaceLandmarker,
} from "@/lib/biometricAnalyzer";

interface CameraCaptureProps {
  spec: BiometricSpec;
  onCapture: (
    capturedCanvas: HTMLCanvasElement,
    analysis: BiometricAnalysisResult | null
  ) => void;
  onCancel?: () => void;
}

export default function CameraCapture({
  spec,
  onCapture,
  onCancel,
}: CameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastVideoTimeRef = useRef<number>(-1);
  const stableOkSinceRef = useRef<number | null>(null);

  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [cameraState, setCameraState] = useState<
    "starting" | "ready" | "error"
  >("starting");
  const [cameraError, setCameraError] = useState<string>("");
  const [aiStatus, setAiStatus] = useState<"loading" | "ready" | "fallback">(
    "loading"
  );
  const [analysis, setAnalysis] = useState<BiometricAnalysisResult | null>(
    null
  );
  const [autoShutter, setAutoShutter] = useState<boolean>(false);
  const [countdown, setCountdown] = useState<number | null>(null);

  const stopStream = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const captureFrame = useCallback(() => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d")!;
    // Always store un-mirrored biometric image (even for front camera preview)
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    stopStream();
    onCapture(canvas, analysis);
  }, [analysis, onCapture, stopStream]);

  // Countdown timer effect when auto-shutter triggers
  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      setCountdown(null);
      captureFrame();
      return;
    }
    const timer = setTimeout(() => {
      setCountdown((prev) => (prev !== null ? prev - 1 : null));
    }, 850);
    return () => clearTimeout(timer);
  }, [countdown, captureFrame]);

  // Initialize camera + MediaPipe FaceLandmarker
  useEffect(() => {
    let cancelled = false;

    async function init() {
      stopStream();
      setCameraState("starting");
      setCameraError("");
      stableOkSinceRef.current = null;
      setCountdown(null);

      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraState("error");
        setCameraError(
          "Kamera-API nicht verfügbar. Auf Smartphones ist für die Kamera zwingend eine sichere HTTPS-Verbindung erforderlich."
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCameraState("ready");
      } catch (err: any) {
        if (cancelled) return;
        setCameraState("error");
        const msg =
          err?.name === "NotAllowedError"
            ? "Kamera-Zugriff wurde blockiert. Bitte erlaube den Kamerazugriff in den Browser-Einstellungen."
            : err?.name === "NotFoundError"
            ? "Keine Kamera gefunden. Du kannst stattdessen einfach ein vorhandenes Foto hochladen."
            : "Kamera konnte nicht gestartet werden. Prüfe Berechtigungen oder lade ein Foto hoch.";
        setCameraError(msg);
        return;
      }

      // Load FaceLandmarker in parallel
      try {
        const landmarker = await getVideoFaceLandmarker();
        if (cancelled) return;
        setAiStatus("ready");

        if (!scratchCanvasRef.current) {
          scratchCanvasRef.current = document.createElement("canvas");
        }

        const loop = () => {
          if (cancelled) return;
          const video = videoRef.current;
          if (
            video &&
            video.readyState >= 2 &&
            video.videoWidth > 0 &&
            video.currentTime !== lastVideoTimeRef.current
          ) {
            lastVideoTimeRef.current = video.currentTime;
            try {
              const res = landmarker.detectForVideo(video, performance.now());
              const evaluated = evaluateFaceDetection(
                res.faceLandmarks,
                res.faceBlendshapes,
                res.facialTransformationMatrixes,
                video.videoWidth,
                video.videoHeight,
                spec,
                video,
                scratchCanvasRef.current || undefined,
                true
              );
              setAnalysis(evaluated);

              // Auto-shutter trigger logic
              if (evaluated.overallPass) {
                if (stableOkSinceRef.current === null) {
                  stableOkSinceRef.current = performance.now();
                }
              } else {
                stableOkSinceRef.current = null;
              }
            } catch {
              // Ignore single-frame detection hiccup
            }
          }
          rafRef.current = requestAnimationFrame(loop);
        };

        rafRef.current = requestAnimationFrame(loop);
      } catch {
        if (!cancelled) setAiStatus("fallback");
      }
    }

    init();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [facingMode, spec, stopStream]);

  // Trigger countdown when autoShutter is enabled and pose is stable for 900ms
  useEffect(() => {
    if (!autoShutter || countdown !== null) return;
    if (
      analysis?.overallPass &&
      stableOkSinceRef.current !== null &&
      performance.now() - stableOkSinceRef.current > 850
    ) {
      setCountdown(3);
    }
  }, [analysis, autoShutter, countdown]);

  const guideColor = !analysis?.faceDetected
    ? "#ef4444"
    : analysis.overallPass
    ? "#22c55e"
    : "#f59e0b";

  return (
    <div className="flex flex-col gap-4">
      {/* Top Status Banner */}
      <div
        className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium transition ${
          cameraState === "error"
            ? "border-red-200 bg-red-50 text-red-800"
            : analysis?.overallPass
            ? "border-emerald-200 bg-emerald-50 text-emerald-900"
            : analysis?.faceDetected
            ? "border-amber-200 bg-amber-50 text-amber-900"
            : "border-slate-200 bg-slate-50 text-slate-700"
        }`}
      >
        <div className="flex items-center gap-2.5">
          {cameraState === "error" ? (
            <XCircle className="h-5 w-5 shrink-0 text-red-600" />
          ) : analysis?.overallPass ? (
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
          ) : (
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" />
          )}
          <span>
            {cameraState === "error"
              ? cameraError
              : aiStatus === "loading"
              ? "Kamera bereit – Biometrie-Assistent wird geladen..."
              : analysis?.primaryHint ||
                "Kopf mittig in das Oval halten und direkt in die Kamera schauen."}
          </span>
        </div>

        {analysis?.faceDetected && (
          <span className="shrink-0 rounded-full bg-white/90 px-2.5 py-0.5 text-xs font-bold shadow-sm">
            {analysis.score}% OK
          </span>
        )}
      </div>

      {/* Live Video Viewport */}
      <div className="relative mx-auto w-full max-w-md overflow-hidden rounded-2xl border-2 border-slate-200 bg-slate-950 shadow-xl">
        <div className="relative aspect-[3/4] w-full">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={`h-full w-full object-cover ${
              facingMode === "user" ? "-scale-x-100" : ""
            }`}
          />

          {/* Biometric Guide Overlay */}
          {cameraState === "ready" && (
            <svg
              viewBox="0 0 300 400"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              {/* Subtle vignette outside oval */}
              <defs>
                <mask id="head-cutout">
                  <rect width="300" height="400" fill="white" />
                  <ellipse cx="150" cy="175" rx="76" ry="104" fill="black" />
                </mask>
              </defs>
              <rect
                width="300"
                height="400"
                fill={
                  analysis?.overallPass
                    ? "rgba(6, 78, 59, 0.22)"
                    : "rgba(15, 23, 42, 0.34)"
                }
                mask="url(#head-cutout)"
              />

              {/* Top camera lens direction cue */}
              <rect
                x="55"
                y="14"
                width="190"
                height="24"
                rx="12"
                fill={analysis?.overallPass ? "#16a34a" : "rgba(15, 23, 42, 0.72)"}
              />
              <text
                x="150"
                y="30"
                textAnchor="middle"
                fill="#ffffff"
                fontSize="10.5"
                fontWeight="700"
              >
                {analysis?.overallPass
                  ? "✓ Perfekt! Ruhig halten & auslösen"
                  : "↑ Direkt in die Kamera-Linse blicken"}
              </text>

              {/* Target Head Oval */}
              <ellipse
                cx="150"
                cy="175"
                rx="76"
                ry="104"
                fill="none"
                stroke={guideColor}
                strokeWidth={analysis?.overallPass ? "4" : "3"}
                strokeDasharray={analysis?.overallPass ? "none" : "8 6"}
              />

              {/* Center vertical axis */}
              <line
                x1="150"
                y1="78"
                x2="150"
                y2="272"
                stroke={guideColor}
                strokeWidth="0.9"
                strokeDasharray="3 4"
                opacity="0.55"
              />

              {/* Eye line guide + left/right eye target markers */}
              <line
                x1="60"
                y1="162"
                x2="240"
                y2="162"
                stroke={guideColor}
                strokeWidth="1.4"
                strokeDasharray="4 4"
                opacity="0.85"
              />
              <circle
                cx="122"
                cy="162"
                r="10"
                fill="none"
                stroke={guideColor}
                strokeWidth="1.3"
                strokeDasharray="2 2"
                opacity="0.85"
              />
              <circle
                cx="178"
                cy="162"
                r="10"
                fill="none"
                stroke={guideColor}
                strokeWidth="1.3"
                strokeDasharray="2 2"
                opacity="0.85"
              />

              {/* Shoulder alignment guide */}
              <path
                d="M 55 348 Q 150 315 245 348"
                fill="none"
                stroke={guideColor}
                strokeWidth="1.8"
                strokeDasharray="5 5"
                opacity="0.65"
              />
              <text
                x="150"
                y="376"
                textAnchor="middle"
                fill="#ffffff"
                fontSize="10.5"
                fontWeight="600"
                style={{ textShadow: "0 1px 4px rgba(0,0,0,0.85)" }}
              >
                Augen auf die Linie • Schultern waagerecht
              </text>
            </svg>
          )}

          {/* Countdown Badge */}
          {countdown !== null && countdown > 0 && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-900/25">
              <div className="flex h-24 w-24 items-center justify-center rounded-full bg-emerald-500 text-5xl font-extrabold text-white shadow-2xl">
                {countdown}
              </div>
            </div>
          )}

          {/* Starting / Error overlay */}
          {cameraState === "starting" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-900 text-white">
              <RefreshCw className="h-8 w-8 animate-spin text-blue-400" />
              <p className="text-sm font-medium">Kamera wird gestartet...</p>
            </div>
          )}

          {cameraState === "error" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-900/95 p-6 text-center text-white">
              <Camera className="h-10 w-10 text-red-400" />
              <p className="text-sm text-slate-200">{cameraError}</p>
              {onCancel && (
                <button
                  onClick={onCancel}
                  className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-slate-900"
                >
                  Stattdessen Foto hochladen
                </button>
              )}
            </div>
          )}
        </div>

        {/* Camera Controls Bar */}
        {cameraState === "ready" && (
          <div className="flex items-center justify-between bg-slate-900/95 px-4 py-3 text-white">
            <button
              type="button"
              onClick={() =>
                setFacingMode((m) => (m === "user" ? "environment" : "user"))
              }
              className="flex items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-2 text-xs font-medium hover:bg-slate-700"
              title="Kamera wechseln"
            >
              <SwitchCamera className="h-4 w-4" />
              <span className="hidden sm:inline">
                {facingMode === "user" ? "Rückkamera" : "Frontkamera"}
              </span>
            </button>

            <button
              type="button"
              onClick={captureFrame}
              className={`flex h-14 w-14 items-center justify-center rounded-full border-4 transition active:scale-95 ${
                analysis?.overallPass
                  ? "border-emerald-300 bg-emerald-500 hover:bg-emerald-400"
                  : "border-white/70 bg-white text-slate-900 hover:bg-slate-100"
              }`}
              title="Foto aufnehmen"
            >
              <Camera
                className={`h-6 w-6 ${
                  analysis?.overallPass ? "text-white" : "text-slate-900"
                }`}
              />
            </button>

            <button
              type="button"
              onClick={() => {
                setAutoShutter((v) => !v);
                setCountdown(null);
              }}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition ${
                autoShutter
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
              title="Automatisch auslösen wenn alles grün ist"
            >
              <Timer className="h-4 w-4" />
              <span>Auto</span>
            </button>
          </div>
        )}
      </div>

      {/* Live Biometric Checklist Pills */}
      {analysis?.faceDetected && (
        <div className="mx-auto grid w-full max-w-md grid-cols-2 gap-2 sm:grid-cols-3">
          {analysis.checks.map((c) => (
            <div
              key={c.id}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs ${
                c.passed
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-amber-200 bg-amber-50 text-amber-900"
              }`}
            >
              {c.passed ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
              )}
              <span className="truncate font-medium">{c.label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

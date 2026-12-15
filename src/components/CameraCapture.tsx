"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Loader2,
  RefreshCw,
  SwitchCamera,
  Timer,
  XCircle,
} from "lucide-react";
import type { BiometricSpec } from "@/lib/biometricSpecs";
import {
  BiometricAnalysisResult,
  evaluateFaceDetection,
  getImageFaceLandmarker,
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
    "starting" | "ready" | "capturing" | "error"
  >("starting");
  const [cameraError, setCameraError] = useState<string>("");
  const [aiStatus, setAiStatus] = useState<"loading" | "ready" | "fallback">(
    "loading"
  );
  const [videoAspect, setVideoAspect] = useState<string>("4 / 3");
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

  const captureFrame = useCallback(async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

    setCameraState("capturing");

    let canvas: HTMLCanvasElement | null = null;

    // 1. Prefer native ImageCapture.takePhoto() for full-resolution sensor quality & true colors (Chrome/Android)
    try {
      const track = streamRef.current?.getVideoTracks()?.[0];
      if (track && typeof (window as any).ImageCapture === "function") {
        const ic = new (window as any).ImageCapture(track);
        const blob: Blob = await ic.takePhoto();
        const bitmap = await createImageBitmap(blob);
        canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const bCtx = canvas.getContext("2d")!;
        bCtx.imageSmoothingEnabled = true;
        bCtx.imageSmoothingQuality = "high";
        bCtx.drawImage(bitmap, 0, 0);
        bitmap.close();
      }
    } catch {
      canvas = null;
    }

    // 2. Fallback: high-resolution video frame capture (always un-mirrored)
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    }

    // 3. Run fresh high-res IMAGE-mode biometric evaluation on the captured photo
    let finalAnalysis: BiometricAnalysisResult | null = analysis;
    try {
      const imgLandmarker = await getImageFaceLandmarker();
      const res = imgLandmarker.detect(canvas);
      finalAnalysis = evaluateFaceDetection(
        res.faceLandmarks,
        res.faceBlendshapes,
        res.facialTransformationMatrixes,
        canvas.width,
        canvas.height,
        spec,
        canvas,
        undefined,
        false,
        false
      );
    } catch {
      // keep last live analysis if image landmarker unavailable
    }

    stopStream();
    onCapture(canvas, finalAnalysis);
  }, [analysis, onCapture, spec, stopStream]);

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
    }, 800);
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
            width: { ideal: 1920, min: 640 },
            height: { ideal: 1080, min: 480 },
            frameRate: { ideal: 30 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          const v = videoRef.current;
          v.srcObject = stream;
          v.onloadedmetadata = () => {
            if (v.videoWidth > 0 && v.videoHeight > 0) {
              setVideoAspect(`${v.videoWidth} / ${v.videoHeight}`);
            }
          };
          await v.play();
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
                true,
                facingMode === "user"
              );
              setAnalysis(evaluated);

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

  // Trigger countdown when autoShutter is enabled and pose stays green for 900ms
  useEffect(() => {
    if (!autoShutter || countdown !== null) return;
    if (
      analysis?.overallPass &&
      stableOkSinceRef.current !== null &&
      performance.now() - stableOkSinceRef.current > 900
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
    <div className="flex flex-col gap-3">
      {/* Top Status Banner */}
      <div
        className={`flex items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium transition sm:text-sm ${
          cameraState === "error"
            ? "border-red-200 bg-red-50 text-red-800"
            : analysis?.overallPass
            ? "border-emerald-200 bg-emerald-50 text-emerald-900"
            : analysis?.faceDetected
            ? "border-amber-200 bg-amber-50 text-amber-900"
            : "border-slate-200 bg-slate-50 text-slate-700"
        }`}
      >
        <div className="flex items-center gap-2">
          {cameraState === "error" ? (
            <XCircle className="h-4 w-4 shrink-0 text-red-600 sm:h-5 sm:w-5" />
          ) : analysis?.overallPass ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 sm:h-5 sm:w-5" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 sm:h-5 sm:w-5" />
          )}
          <span>
            {cameraState === "error"
              ? cameraError
              : aiStatus === "loading"
              ? "Kamera bereit – Biometrie-Assistent wird geladen..."
              : analysis?.primaryHint ||
                "Kopf & Schultern mittig platzieren und direkt in die Linse schauen."}
          </span>
        </div>

        {analysis?.faceDetected && (
          <span className="shrink-0 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-bold shadow-xs">
            {analysis.score}%
          </span>
        )}
      </div>

      {/* Live Video Viewport (matches real stream aspect ratio, zero cropping mismatch) */}
      <div className="relative mx-auto w-full max-w-lg overflow-hidden rounded-2xl border-2 border-slate-200 bg-slate-950 shadow-xl">
        <div
          className="relative mx-auto flex max-h-[55dvh] w-full items-center justify-center bg-slate-950"
          style={{ aspectRatio: videoAspect }}
        >
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={`h-full w-full object-contain ${
              facingMode === "user" ? "-scale-x-100" : ""
            }`}
          />

          {/* Clean Head & Shoulders Silhouette Guide */}
          {(cameraState === "ready" || cameraState === "capturing") && (
            <svg
              viewBox="0 0 300 300"
              preserveAspectRatio="xMidYMid meet"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              <defs>
                <mask id="head-shoulders-cutout">
                  <rect width="300" height="300" fill="white" />
                  <ellipse cx="150" cy="126" rx="58" ry="76" fill="black" />
                  <path
                    d="M 48 300 C 54 226, 95 212, 150 212 C 205 212, 246 226, 252 300 Z"
                    fill="black"
                  />
                </mask>
              </defs>

              <rect
                width="300"
                height="300"
                fill={
                  analysis?.overallPass
                    ? "rgba(6, 78, 59, 0.25)"
                    : "rgba(15, 23, 42, 0.36)"
                }
                mask="url(#head-shoulders-cutout)"
              />

              {/* Top instruction pill */}
              <rect
                x="55"
                y="10"
                width="190"
                height="22"
                rx="11"
                fill={
                  analysis?.overallPass ? "#16a34a" : "rgba(15, 23, 42, 0.78)"
                }
              />
              <text
                x="150"
                y="24.5"
                textAnchor="middle"
                fill="#ffffff"
                fontSize="9.5"
                fontWeight="700"
              >
                {analysis?.overallPass
                  ? "✓ Perfekt! Ruhig halten & auslösen"
                  : "↑ Direkt in die Kamera-Linse blicken"}
              </text>

              {/* Head oval */}
              <ellipse
                cx="150"
                cy="126"
                rx="58"
                ry="76"
                fill="none"
                stroke={guideColor}
                strokeWidth={analysis?.overallPass ? "3.2" : "2.4"}
                strokeDasharray={analysis?.overallPass ? "none" : "7 5"}
              />

              {/* Soft horizontal eye band (no confusing tiny pupil circles) */}
              <rect
                x="96"
                y="108"
                width="108"
                height="24"
                rx="6"
                fill={
                  analysis?.overallPass
                    ? "rgba(34, 197, 94, 0.14)"
                    : "rgba(245, 158, 11, 0.10)"
                }
                stroke={guideColor}
                strokeWidth="0.9"
                strokeDasharray="3 3"
              />
              <text
                x="150"
                y="123"
                textAnchor="middle"
                fill="#ffffff"
                fontSize="7.5"
                fontWeight="600"
                opacity="0.85"
              >
                Augenbereich
              </text>

              {/* Shoulder silhouette guide */}
              <path
                d="M 54 290 C 60 228, 98 216, 150 216 C 202 216, 240 228, 246 290"
                fill="none"
                stroke={guideColor}
                strokeWidth="2"
                strokeDasharray="6 5"
                opacity="0.85"
              />
              <text
                x="150"
                y="286"
                textAnchor="middle"
                fill="#ffffff"
                fontSize="8.5"
                fontWeight="600"
                style={{ textShadow: "0 1px 3px rgba(0,0,0,0.9)" }}
              >
                Kopf & beide Schultern ins Bild
              </text>
            </svg>
          )}

          {/* Countdown Badge */}
          {countdown !== null && countdown > 0 && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-900/25">
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500 text-4xl font-extrabold text-white shadow-2xl">
                {countdown}
              </div>
            </div>
          )}

          {/* Capturing / Starting / Error overlays */}
          {(cameraState === "starting" || cameraState === "capturing") && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-900/90 text-white">
              {cameraState === "capturing" ? (
                <Loader2 className="h-8 w-8 animate-spin text-emerald-400" />
              ) : (
                <RefreshCw className="h-8 w-8 animate-spin text-blue-400" />
              )}
              <p className="text-xs font-medium sm:text-sm">
                {cameraState === "capturing"
                  ? "Foto wird in höchster Qualität aufgenommen..."
                  : "Kamera wird gestartet..."}
              </p>
            </div>
          )}

          {cameraState === "error" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-900/95 p-5 text-center text-white">
              <Camera className="h-9 w-9 text-red-400" />
              <p className="text-xs text-slate-200 sm:text-sm">{cameraError}</p>
              {onCancel && (
                <button
                  onClick={onCancel}
                  className="rounded-xl bg-white px-4 py-2 text-xs font-semibold text-slate-900 sm:text-sm"
                >
                  Stattdessen Foto hochladen
                </button>
              )}
            </div>
          )}
        </div>

        {/* Compact Camera Controls Bar */}
        {cameraState === "ready" && (
          <div className="flex items-center justify-between bg-slate-900 px-4 py-2.5 text-white">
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
              className={`flex h-13 w-13 items-center justify-center rounded-full border-4 transition active:scale-95 ${
                analysis?.overallPass
                  ? "border-emerald-300 bg-emerald-500 hover:bg-emerald-400"
                  : "border-white/75 bg-white text-slate-900 hover:bg-slate-100"
              }`}
              title="Foto aufnehmen"
            >
              <Camera
                className={`h-5 w-5 ${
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
        <div className="mx-auto grid w-full max-w-lg grid-cols-2 gap-1.5 sm:grid-cols-4">
          {analysis.checks
            .filter(
              (c) => c.id !== "face-detected" && c.id !== "single-person"
            )
            .slice(0, 4)
            .map((c) => (
              <div
                key={c.id}
                className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] ${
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

"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Loader2,
  Maximize2,
  Minimize2,
  RefreshCw,
  Smartphone,
  SwitchCamera,
  Timer,
  X,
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
  onNativePhotoFile?: (file: File) => void;
  onCancel?: () => void;
}

export default function CameraCapture({
  spec,
  onCapture,
  onNativePhotoFile,
  onCancel,
}: CameraCaptureProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const nativeInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastVideoTimeRef = useRef<number>(-1);
  const stableOkSinceRef = useRef<number | null>(null);

  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [cameraState, setCameraState] = useState<
    "starting" | "ready" | "capturing" | "error"
  >("starting");
  const [cameraError, setCameraError] = useState<string>("");
  const [aiStatus, setAiStatus] = useState<"loading" | "ready" | "fallback">(
    "loading"
  );
  const [videoAspect, setVideoAspect] = useState<string>("4 / 3");
  const [streamRes, setStreamRes] = useState<string>("");
  const [analysis, setAnalysis] = useState<BiometricAnalysisResult | null>(
    null
  );
  const [autoShutter, setAutoShutter] = useState<boolean>(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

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

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        const target = containerRef.current || document.documentElement;
        if (target.requestFullscreen) {
          await target.requestFullscreen();
          setIsFullscreen(true);
        }
      } else if (document.exitFullscreen) {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // Fullscreen API not supported (e.g., iOS Safari)
    }
  };

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const captureFrame = useCallback(async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

    setCameraState("capturing");

    let canvas: HTMLCanvasElement | null = null;

    // 1. Prefer native ImageCapture.takePhoto() at max sensor resolution & EXIF-aware orientation
    try {
      const track = streamRef.current?.getVideoTracks()?.[0];
      if (track && typeof (window as any).ImageCapture === "function") {
        const ic = new (window as any).ImageCapture(track);
        let photoSettings: Record<string, number> | undefined;
        try {
          const caps = await ic.getPhotoCapabilities();
          if (caps?.imageWidth?.max && caps?.imageHeight?.max) {
            photoSettings = {
              imageWidth: Math.min(3000, caps.imageWidth.max),
              imageHeight: Math.min(3000, caps.imageHeight.max),
            };
          }
        } catch {
          photoSettings = undefined;
        }
        const blob: Blob = await ic.takePhoto(photoSettings);
        const bitmap = await createImageBitmap(blob, {
          imageOrientation: "from-image",
        });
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

    // 2. Fallback: 3-frame burst averaging for low-noise high-resolution video capture (un-mirrored)
    if (!canvas) {
      const w = video.videoWidth;
      const h = video.videoHeight;
      canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";

      const frames = 3;
      const accum = new Float32Array(w * h * 3);
      for (let f = 0; f < frames; f++) {
        if (f > 0) {
          await new Promise((r) => setTimeout(r, 55));
        }
        ctx.drawImage(video, 0, 0, w, h);
        const frameData = ctx.getImageData(0, 0, w, h).data;
        for (let i = 0, j = 0; i < frameData.length; i += 4, j += 3) {
          accum[j] += frameData[i];
          accum[j + 1] += frameData[i + 1];
          accum[j + 2] += frameData[i + 2];
        }
      }
      const avgImg = ctx.createImageData(w, h);
      const out = avgImg.data;
      for (let i = 0, j = 0; i < out.length; i += 4, j += 3) {
        out[i] = Math.round(accum[j] / frames);
        out[i + 1] = Math.round(accum[j + 1] / frames);
        out[i + 2] = Math.round(accum[j + 2] / frames);
        out[i + 3] = 255;
      }
      ctx.putImageData(avgImg, 0, 0);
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
      // keep last live analysis
    }

    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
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

  // Initialize camera + enumerate devices + MediaPipe FaceLandmarker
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
        const videoConstraints: MediaTrackConstraints = selectedDeviceId
          ? {
              deviceId: { exact: selectedDeviceId },
              width: { ideal: 3840, min: 640 },
              height: { ideal: 2160, min: 480 },
            }
          : {
              facingMode: { ideal: facingMode },
              width: { ideal: 3840, min: 640 },
              height: { ideal: 2160, min: 480 },
            };

        const stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        // Request continuous autofocus, exposure & white balance if camera supports it
        try {
          const track = stream.getVideoTracks()?.[0];
          if (track && typeof track.applyConstraints === "function") {
            await track.applyConstraints({
              advanced: [
                {
                  focusMode: "continuous",
                  exposureMode: "continuous",
                  whiteBalanceMode: "continuous",
                } as MediaTrackConstraintSet,
              ],
            });
          }
        } catch {
          // Not all webcams/browsers support advanced focus/exposure modes
        }

        streamRef.current = stream;

        // Enumerate all available video devices (for PC/Laptop camera picker)
        try {
          const allDevices = await navigator.mediaDevices.enumerateDevices();
          const cams = allDevices.filter((d) => d.kind === "videoinput");
          if (!cancelled) {
            setVideoDevices(cams);
            const activeTrackDeviceId = stream
              .getVideoTracks()?.[0]
              ?.getSettings()?.deviceId;
            if (!selectedDeviceId && activeTrackDeviceId) {
              setSelectedDeviceId(activeTrackDeviceId);
            }
          }
        } catch {
          // ignore enumerateDevices error
        }

        if (videoRef.current) {
          const v = videoRef.current;
          v.srcObject = stream;
          v.onloadedmetadata = () => {
            if (v.videoWidth > 0 && v.videoHeight > 0) {
              setVideoAspect(`${v.videoWidth} / ${v.videoHeight}`);
              setStreamRes(`${v.videoWidth}×${v.videoHeight}`);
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
            : "Kamera konnte nicht gestartet werden. Prüfe Berechtigungen oder wähle eine andere Kamera.";
        setCameraError(msg);
        return;
      }

      // Load FaceLandmarker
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
              // ignore single-frame hiccup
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
  }, [facingMode, selectedDeviceId, spec, stopStream]);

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
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 flex flex-col bg-slate-950 sm:static sm:z-auto sm:gap-3 sm:bg-transparent"
    >
      {/* Hidden native mobile HD camera input (opens Samsung/iOS native HDR camera app) */}
      {onNativePhotoFile && (
        <input
          ref={nativeInputRef}
          type="file"
          accept="image/*"
          capture={facingMode}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) {
              stopStream();
              onNativePhotoFile(f);
            }
          }}
        />
      )}

      {/* Top Controls: Device Selector (Desktop/Multi-cam) + Status Banner + Close (Mobile) */}
      <div className="flex flex-col gap-2 bg-slate-950/90 px-3 py-2.5 sm:bg-transparent sm:p-0">
        <div className="flex items-center justify-between gap-2">
          {/* Camera Selector Dropdown for Laptop/PC with multiple cameras */}
          {videoDevices.length > 1 ? (
            <select
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              aria-label="Kamera auswählen"
              className="max-w-[230px] truncate rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white sm:max-w-xs sm:border-slate-300 sm:bg-white sm:text-slate-800"
            >
              {videoDevices.map((dev, i) => (
                <option key={dev.deviceId} value={dev.deviceId}>
                  {dev.label || `Kamera ${i + 1}`}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-xs font-semibold text-white sm:text-slate-700">
              {spec.countryFlag} {spec.documentName}
              {streamRes && (
                <span className="ml-1.5 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300 sm:bg-slate-100 sm:text-slate-600">
                  {streamRes}
                </span>
              )}
            </span>
          )}

          <div className="flex items-center gap-1.5">
            {onNativePhotoFile && (
              <button
                type="button"
                onClick={() => nativeInputRef.current?.click()}
                className="flex items-center gap-1 rounded-xl bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-500"
                title="Öffnet die native Handy-Kamera-App für maximale HDR-Qualität"
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span>Handy-Kamera (HD)</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              className="rounded-xl bg-slate-800 p-1.5 text-white hover:bg-slate-700 sm:border sm:border-slate-200 sm:bg-white sm:text-slate-700 sm:hover:bg-slate-50"
              title="Vollbild umschalten"
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
            </button>

            {onCancel && (
              <button
                type="button"
                onClick={() => {
                  if (document.fullscreenElement && document.exitFullscreen) {
                    document.exitFullscreen().catch(() => {});
                  }
                  stopStream();
                  onCancel();
                }}
                className="rounded-xl bg-slate-800 p-1.5 text-white hover:bg-slate-700 sm:hidden"
                aria-label="Kamera schließen"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Live Status Banner */}
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition ${
            cameraState === "error"
              ? "border-red-300 bg-red-50 text-red-800"
              : analysis?.overallPass
              ? "border-emerald-300 bg-emerald-50 text-emerald-900"
              : analysis?.faceDetected
              ? "border-amber-300 bg-amber-50 text-amber-900"
              : "border-slate-700 bg-slate-900 text-slate-200 sm:border-slate-200 sm:bg-slate-50 sm:text-slate-700"
          }`}
        >
          <div className="flex items-center gap-2">
            {cameraState === "error" ? (
              <XCircle className="h-4 w-4 shrink-0 text-red-600" />
            ) : analysis?.overallPass ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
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
            <span className="shrink-0 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-bold text-slate-900">
              {analysis.score}%
            </span>
          )}
        </div>
      </div>

      {/* Live Video Viewport — takes full remaining height on mobile, clean card on desktop */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-slate-950 sm:mx-auto sm:w-full sm:max-w-lg sm:flex-none sm:rounded-2xl sm:border-2 sm:border-slate-200 sm:shadow-xl">
        <div
          className="relative flex h-full max-h-full w-full items-center justify-center sm:max-h-[60dvh]"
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

          {countdown !== null && countdown > 0 && (
            <div className="absolute inset-0 flex items-center justify-center bg-slate-900/25">
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500 text-4xl font-extrabold text-white shadow-2xl">
                {countdown}
              </div>
            </div>
          )}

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
      </div>

      {/* Bottom Shutter & Switch Bar */}
      {cameraState === "ready" && (
        <div className="flex items-center justify-between bg-slate-900 px-5 py-3 text-white sm:mx-auto sm:w-full sm:max-w-lg sm:rounded-2xl">
          <button
            type="button"
            onClick={() => {
              setSelectedDeviceId("");
              setFacingMode((m) => (m === "user" ? "environment" : "user"));
            }}
            className="flex items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-2 text-xs font-medium hover:bg-slate-700"
            title="Kamera wechseln"
          >
            <SwitchCamera className="h-4 w-4" />
            <span>{facingMode === "user" ? "Rück" : "Front"}</span>
          </button>

          <button
            type="button"
            onClick={captureFrame}
            className={`flex h-14 w-14 items-center justify-center rounded-full border-4 transition active:scale-95 ${
              analysis?.overallPass
                ? "border-emerald-300 bg-emerald-500 hover:bg-emerald-400"
                : "border-white/75 bg-white text-slate-900 hover:bg-slate-100"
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
  );
}

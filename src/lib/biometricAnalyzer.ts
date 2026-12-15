import {
  FaceLandmarker,
  FilesetResolver,
  NormalizedLandmark,
} from "@mediapipe/tasks-vision";
import type { BiometricSpec } from "./biometricSpecs";

export interface BiometricCheckItem {
  id: string;
  label: string;
  passed: boolean;
  status: "ok" | "warn" | "error";
  hint: string;
}

export interface CropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  outOfBounds: boolean;
}

export interface BiometricAnalysisResult {
  faceDetected: boolean;
  multipleFaces: boolean;
  overallPass: boolean;
  score: number; // 0..100
  primaryHint: string;
  checks: BiometricCheckItem[];
  cropRect: CropRect | null;
  pose: {
    yaw: number;
    pitch: number;
    roll: number;
  };
  metrics: {
    faceHeightRatio: number;
    eyeLineRatio: number;
    lightingBalance: number; // 0..1 (1 = perfectly balanced)
  };
}

const MEDIAPIPE_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/wasm";
const FACE_LANDMARKER_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

let videoLandmarkerPromise: Promise<FaceLandmarker> | null = null;
let imageLandmarkerPromise: Promise<FaceLandmarker> | null = null;

export async function getVideoFaceLandmarker(): Promise<FaceLandmarker> {
  if (!videoLandmarkerPromise) {
    videoLandmarkerPromise = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      try {
        return await FaceLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: FACE_LANDMARKER_MODEL_URL,
            delegate: "GPU",
          },
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: true,
          runningMode: "VIDEO",
          numFaces: 2,
        });
      } catch {
        // Fallback to CPU delegate if WebGL/GPU fails on older mobile browsers
        return await FaceLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath: FACE_LANDMARKER_MODEL_URL,
            delegate: "CPU",
          },
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: true,
          runningMode: "VIDEO",
          numFaces: 2,
        });
      }
    })();
  }
  return videoLandmarkerPromise;
}

export async function getImageFaceLandmarker(): Promise<FaceLandmarker> {
  if (!imageLandmarkerPromise) {
    imageLandmarkerPromise = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
      return await FaceLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: FACE_LANDMARKER_MODEL_URL,
          delegate: "CPU",
        },
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
        runningMode: "IMAGE",
        numFaces: 2,
      });
    })();
  }
  return imageLandmarkerPromise;
}

function extractEulerAngles(matrixData: Float32Array): {
  yaw: number;
  pitch: number;
  roll: number;
} {
  // Column-major 4x4 matrix
  const r10 = matrixData[1];
  const r11 = matrixData[5];
  const r02 = matrixData[8];
  const r12 = matrixData[9];
  const r22 = matrixData[10];

  const pitch = (Math.asin(Math.max(-1, Math.min(1, -r12))) * 180) / Math.PI;
  const yaw = (Math.atan2(r02, r22) * 180) / Math.PI;
  const roll = (Math.atan2(r10, r11) * 180) / Math.PI;

  return { yaw, pitch, roll };
}

function getBlendshapeScore(
  categories: { categoryName: string; score: number }[] | undefined,
  name: string
): number {
  if (!categories) return 0;
  return categories.find((c) => c.categoryName === name)?.score ?? 0;
}

/**
 * Samples pixel brightness on left and right cheek regions to detect harsh side shadows.
 */
function estimateLightingBalance(
  source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement,
  landmarks: NormalizedLandmark[],
  width: number,
  height: number,
  scratchCanvas?: HTMLCanvasElement
): number {
  try {
    const canvas = scratchCanvas || document.createElement("canvas");
    const sampleW = 120;
    const sampleH = Math.max(60, Math.round((height / width) * sampleW));
    if (canvas.width !== sampleW || canvas.height !== sampleH) {
      canvas.width = sampleW;
      canvas.height = sampleH;
    }
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return 1;

    ctx.drawImage(source, 0, 0, sampleW, sampleH);
    // Cheek landmarks: 234 (left cheek/ear edge), 50 (left cheek), 280 (right cheek)
    const leftCheek = landmarks[50];
    const rightCheek = landmarks[280];
    if (!leftCheek || !rightCheek) return 1;

    const avgLuma = (cx: number, cy: number) => {
      const px = Math.max(2, Math.min(sampleW - 3, Math.round(cx * sampleW)));
      const py = Math.max(2, Math.min(sampleH - 3, Math.round(cy * sampleH)));
      const data = ctx.getImageData(px - 2, py - 2, 5, 5).data;
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) {
        sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      }
      return sum / (data.length / 4);
    };

    const lumaL = avgLuma(leftCheek.x, leftCheek.y);
    const lumaR = avgLuma(rightCheek.x, rightCheek.y);
    const maxL = Math.max(lumaL, lumaR, 1);
    const diffRatio = Math.abs(lumaL - lumaR) / maxL;
    return Math.max(0, 1 - diffRatio);
  } catch {
    return 1;
  }
}

export function evaluateFaceDetection(
  landmarksList: NormalizedLandmark[][] | undefined,
  blendshapesList: { categories: { categoryName: string; score: number }[] }[] | undefined,
  matricesList: { data: Float32Array | number[] }[] | undefined,
  imgWidth: number,
  imgHeight: number,
  spec: BiometricSpec,
  sourceElement?: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement,
  scratchCanvas?: HTMLCanvasElement,
  isLiveCamera = false
): BiometricAnalysisResult {
  if (!landmarksList || landmarksList.length === 0) {
    return {
      faceDetected: false,
      multipleFaces: false,
      overallPass: false,
      score: 0,
      primaryHint: "Kein Gesicht erkannt — bitte frontal in die Kamera schauen.",
      checks: [
        {
          id: "face",
          label: "Gesichtserkennung",
          passed: false,
          status: "error",
          hint: "Kein Gesicht im Bild gefunden",
        },
      ],
      cropRect: null,
      pose: { yaw: 0, pitch: 0, roll: 0 },
      metrics: { faceHeightRatio: 0, eyeLineRatio: 0, lightingBalance: 1 },
    };
  }

  if (landmarksList.length > 1) {
    return {
      faceDetected: true,
      multipleFaces: true,
      overallPass: false,
      score: 20,
      primaryHint: "Mehrere Personen erkannt — es darf nur 1 Person im Bild sein.",
      checks: [
        {
          id: "single-face",
          label: "Einzelperson",
          passed: false,
          status: "error",
          hint: "Bitte allein vor die Kamera stellen",
        },
      ],
      cropRect: null,
      pose: { yaw: 0, pitch: 0, roll: 0 },
      metrics: { faceHeightRatio: 0, eyeLineRatio: 0, lightingBalance: 1 },
    };
  }

  const landmarks = landmarksList[0];
  const blendshapes = blendshapesList?.[0]?.categories;
  const matrixRaw = matricesList?.[0]?.data;

  // Pose angles
  const pose = matrixRaw
    ? extractEulerAngles(
        matrixRaw instanceof Float32Array
          ? matrixRaw
          : new Float32Array(matrixRaw)
      )
    : { yaw: 0, pitch: 0, roll: 0 };

  // Key face landmarks in pixel coordinates
  const forehead = landmarks[10];
  const chin = landmarks[152];
  const leftEyeOuter = landmarks[33];
  const leftEyeInner = landmarks[133];
  const rightEyeInner = landmarks[362];
  const rightEyeOuter = landmarks[263];
  const noseTip = landmarks[1];

  const leftEyeX = ((leftEyeOuter.x + leftEyeInner.x) / 2) * imgWidth;
  const leftEyeY = ((leftEyeOuter.y + leftEyeInner.y) / 2) * imgHeight;
  const rightEyeX = ((rightEyeOuter.x + rightEyeInner.x) / 2) * imgWidth;
  const rightEyeY = ((rightEyeOuter.y + rightEyeInner.y) / 2) * imgHeight;

  const eyeCenterY = (leftEyeY + rightEyeY) / 2;
  const eyeCenterX = (leftEyeX + rightEyeX) / 2;
  const faceCenterX = (eyeCenterX + noseTip.x * imgWidth) / 2;

  const foreheadY = forehead.y * imgHeight;
  const chinY = chin.y * imgHeight;
  const foreheadToChin = Math.max(10, chinY - foreheadY);
  // Landmark 10 sits near upper forehead/hairline; crown (Scheitel) is ~18% higher
  const crownY = foreheadY - foreheadToChin * 0.18;
  const estimatedFaceHeight = chinY - crownY;

  // Compute ideal biometric crop rectangle
  const targetAspect = spec.widthMm / spec.heightMm;
  const sh = estimatedFaceHeight / spec.targetFaceHeightRatio;
  const sw = sh * targetAspect;
  const sx = faceCenterX - sw / 2;
  const sy = eyeCenterY - sh * spec.targetEyeLineRatio;

  const outOfBounds =
    sx < -sw * 0.04 ||
    sy < -sh * 0.04 ||
    sx + sw > imgWidth + sw * 0.04 ||
    sy + sh > imgHeight + sh * 0.04;

  const cropRect: CropRect = { sx, sy, sw, sh, outOfBounds };

  // Evaluate raw live framing (for camera) vs cropped framing (for uploaded image)
  const rawFaceRatio = estimatedFaceHeight / imgHeight;
  const rawEyeLineRatio = eyeCenterY / imgHeight;

  // 1. Head Pose Check
  const yawOk = Math.abs(pose.yaw) <= 8;
  const pitchOk = Math.abs(pose.pitch) <= 9;
  const rollOk = Math.abs(pose.roll) <= 5;
  const poseOk = yawOk && pitchOk && rollOk;

  let poseHint = "Kopf gerade und frontal";
  if (!rollOk) poseHint = "Kopf leicht neigen, damit er waagerecht ist";
  else if (!yawOk)
    poseHint =
      pose.yaw > 0
        ? "Kopf etwas nach links drehen"
        : "Kopf etwas nach rechts drehen";
  else if (!pitchOk)
    poseHint =
      pose.pitch > 0 ? "Kinn leicht senken" : "Kopf etwas anheben";

  // 2. Eyes Check
  const blinkL = getBlendshapeScore(blendshapes, "eyeBlinkLeft");
  const blinkR = getBlendshapeScore(blendshapes, "eyeBlinkRight");
  const eyesOpen = blinkL < 0.48 && blinkR < 0.48;

  // 3. Expression Check
  const jawOpen = getBlendshapeScore(blendshapes, "jawOpen");
  const smileL = getBlendshapeScore(blendshapes, "mouthSmileLeft");
  const smileR = getBlendshapeScore(blendshapes, "mouthSmileRight");
  const isSmiling = (smileL + smileR) / 2 > 0.36;
  const mouthOpen = jawOpen > 0.16;
  const expressionOk = spec.strictNeutralExpression
    ? !isSmiling && !mouthOpen
    : !mouthOpen;

  let expressionHint = "Neutraler Gesichtsausdruck";
  if (mouthOpen) expressionHint = "Bitte Mund schließen";
  else if (spec.strictNeutralExpression && isSmiling)
    expressionHint = "Bitte nicht lächeln (neutral schauen)";

  // 4. Resolution & Margin Check
  const minFacePx = isLiveCamera ? 120 : 220;
  const resolutionOk =
    estimatedFaceHeight >= minFacePx && imgWidth >= 360 && imgHeight >= 420;
  const marginOk = isLiveCamera
    ? !outOfBounds &&
      rawFaceRatio <= 0.78 &&
      rawFaceRatio >= 0.28 &&
      Math.abs(faceCenterX / imgWidth - 0.5) <= 0.16
    : !outOfBounds;

  let framingOk = resolutionOk && marginOk;
  let marginHint = "Genug Rand um Kopf & Schultern";
  if (!marginOk) {
    if (isLiveCamera && rawFaceRatio < 0.28) {
      marginHint = "Etwas näher an die Kamera";
    } else if (isLiveCamera && Math.abs(faceCenterX / imgWidth - 0.5) > 0.16) {
      marginHint = "Gesicht mittig im Oval platzieren";
    } else {
      marginHint = "Kopf zu nah am Bildrand — etwas mehr Abstand nötig";
    }
  }

  const resolutionHint = resolutionOk
    ? `${imgWidth} × ${imgHeight} px (ausreichend)`
    : "Auflösung zu gering — schärferes Foto nutzen";

  // 5. Lighting Balance Check
  const lightingBalance = sourceElement
    ? estimateLightingBalance(
        sourceElement,
        landmarks,
        imgWidth,
        imgHeight,
        scratchCanvas
      )
    : 1;
  const lightingOk = lightingBalance >= 0.72;
  const gazeOk = eyesOpen && Math.abs(pose.yaw) <= 8;

  const checks: BiometricCheckItem[] = [
    {
      id: "face-detected",
      label: "Gesicht erkannt",
      passed: true,
      status: "ok",
      hint: "Porträt eindeutig erfasst",
    },
    {
      id: "single-person",
      label: "Nur eine Person",
      passed: true,
      status: "ok",
      hint: "Keine weiteren Personen im Bild",
    },
    {
      id: "pose",
      label: "Gerade Haltung",
      passed: poseOk,
      status: poseOk ? "ok" : "warn",
      hint: poseHint,
    },
    {
      id: "gaze",
      label: "Blick in die Kamera",
      passed: gazeOk,
      status: gazeOk ? "ok" : "error",
      hint: !eyesOpen
        ? "Bitte Augen ganz öffnen"
        : !gazeOk
        ? "Direkt frontal in die Linse schauen"
        : "Augen offen, Blick frontal",
    },
    {
      id: "expression",
      label: "Mund geschlossen",
      passed: expressionOk,
      status: expressionOk ? "ok" : "warn",
      hint: expressionOk ? "Neutraler Gesichtsausdruck" : expressionHint,
    },
    {
      id: "lighting",
      label: "Gleichmäßige Ausleuchtung",
      passed: lightingOk,
      status: lightingOk ? "ok" : "warn",
      hint: lightingOk
        ? "Ohne harte Seitenschatten"
        : "Seitlicher Schatten — bitte frontal beleuchten",
    },
    {
      id: "margin",
      label: "Mit Rand im Bild",
      passed: marginOk,
      status: marginOk ? "ok" : "error",
      hint: marginHint,
    },
    {
      id: "resolution",
      label: "Ausreichende Auflösung",
      passed: resolutionOk,
      status: resolutionOk ? "ok" : "error",
      hint: resolutionHint,
    },
  ];

  const passedCount = checks.filter((c) => c.passed).length;
  const score = Math.round((passedCount / checks.length) * 100);

  // Critical blockers: framing (if upload), pose, eyes, expression
  const overallPass = poseOk && eyesOpen && expressionOk && framingOk;

  const firstFailure = checks.find((c) => !c.passed);
  const primaryHint = overallPass
    ? isLiveCamera
      ? "Perfekt! Ruhig halten für die Aufnahme."
      : "Foto ist pass-konform und optimal ausgerichtet."
    : firstFailure?.hint || "Bitte Position leicht korrigieren.";

  return {
    faceDetected: true,
    multipleFaces: false,
    overallPass,
    score,
    primaryHint,
    checks,
    cropRect,
    pose,
    metrics: {
      faceHeightRatio: rawFaceRatio,
      eyeLineRatio: rawEyeLineRatio,
      lightingBalance,
    },
  };
}

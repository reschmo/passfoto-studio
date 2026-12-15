import {
  FaceLandmarker,
  FilesetResolver,
  NormalizedLandmark,
} from "@mediapipe/tasks-vision";
import type { BiometricSpec } from "./biometricSpecs";
import { getTopMarginRatio } from "./biometricSpecs";

export interface FaceGeometry {
  /** All values in source image pixels */
  chinY: number;
  foreheadY: number;
  crownY: number; // estimated top of head (refined later via segmentation mask)
  centerX: number;
  eyeY: number;
  faceWidth: number;
}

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
  geometry: FaceGeometry | null;
  pose: {
    yaw: number;
    pitch: number;
    roll: number;
  };
  metrics: {
    faceHeightRatio: number;
    eyeLineRatio: number;
    lightingBalance: number; // 0..1
    sharpness: number; // Laplacian variance
  };
}

const MEDIAPIPE_WASM_URL = "/mediapipe/wasm";
const FACE_LANDMARKER_MODEL_URL = "/mediapipe/face_landmarker.task";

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
 * Samples pixel brightness (left vs right cheek) and Laplacian edge sharpness on the face.
 */
function analyzeFacePixels(
  source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement,
  landmarks: NormalizedLandmark[],
  width: number,
  height: number,
  scratchCanvas?: HTMLCanvasElement
): { lightingBalance: number; avgBrightness: number; sharpness: number } {
  try {
    const canvas = scratchCanvas || document.createElement("canvas");
    const sampleW = 140;
    const sampleH = Math.max(70, Math.round((height / width) * sampleW));
    if (canvas.width !== sampleW || canvas.height !== sampleH) {
      canvas.width = sampleW;
      canvas.height = sampleH;
    }
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return { lightingBalance: 1, avgBrightness: 128, sharpness: 100 };

    ctx.drawImage(source, 0, 0, sampleW, sampleH);

    // 1. Lighting balance between left and right cheek
    const leftCheek = landmarks[50];
    const rightCheek = landmarks[280];
    let lightingBalance = 1;
    let avgBrightness = 128;

    if (leftCheek && rightCheek) {
      const avgLuma = (cx: number, cy: number) => {
        const px = Math.max(3, Math.min(sampleW - 4, Math.round(cx * sampleW)));
        const py = Math.max(3, Math.min(sampleH - 4, Math.round(cy * sampleH)));
        const data = ctx.getImageData(px - 2, py - 2, 5, 5).data;
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) {
          sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        }
        return sum / (data.length / 4);
      };

      const lumaL = avgLuma(leftCheek.x, leftCheek.y);
      const lumaR = avgLuma(rightCheek.x, rightCheek.y);
      avgBrightness = (lumaL + lumaR) / 2;
      const maxL = Math.max(lumaL, lumaR, 1);
      const diffRatio = Math.abs(lumaL - lumaR) / maxL;
      lightingBalance = Math.max(0, 1 - diffRatio);
    }

    // 2. Laplacian variance sharpness check inside the face box
    const x1 = Math.max(1, Math.floor((landmarks[234]?.x ?? 0.3) * sampleW));
    const x2 = Math.min(sampleW - 2, Math.ceil((landmarks[454]?.x ?? 0.7) * sampleW));
    const y1 = Math.max(1, Math.floor((landmarks[10]?.y ?? 0.2) * sampleH));
    const y2 = Math.min(sampleH - 2, Math.ceil((landmarks[152]?.y ?? 0.8) * sampleH));

    const boxW = Math.max(8, x2 - x1);
    const boxH = Math.max(8, y2 - y1);
    const fullData = ctx.getImageData(0, 0, sampleW, sampleH).data;
    const grayAt = (gx: number, gy: number) => {
      const idx = (gy * sampleW + gx) * 4;
      return (
        0.299 * fullData[idx] +
        0.587 * fullData[idx + 1] +
        0.114 * fullData[idx + 2]
      );
    };

    let sumLap = 0;
    let sumLapSq = 0;
    let count = 0;
    for (let y = y1; y < y1 + boxH; y++) {
      for (let x = x1; x < x1 + boxW; x++) {
        const lap =
          4 * grayAt(x, y) -
          grayAt(x - 1, y) -
          grayAt(x + 1, y) -
          grayAt(x, y - 1) -
          grayAt(x, y + 1);
        sumLap += lap;
        sumLapSq += lap * lap;
        count++;
      }
    }
    const mean = count > 0 ? sumLap / count : 0;
    const sharpness = count > 0 ? sumLapSq / count - mean * mean : 100;

    return { lightingBalance, avgBrightness, sharpness };
  } catch {
    return { lightingBalance: 1, avgBrightness: 128, sharpness: 100 };
  }
}

/**
 * Computes the passport crop from real head measurements (crown -> chin),
 * exactly like the official BSI/ICAO template: head height = target ratio of photo height,
 * small margin above the hair, head horizontally centered, shoulders visible below.
 */
export function computePassportCrop(
  spec: BiometricSpec,
  crownY: number,
  chinY: number,
  centerX: number,
  imgWidth: number,
  imgHeight: number
): CropRect {
  const headH = Math.max(10, chinY - crownY);
  const sh = headH / spec.targetFaceHeightRatio;
  const sw = sh * (spec.widthMm / spec.heightMm);
  const sx = centerX - sw / 2;
  const sy = crownY - sh * getTopMarginRatio(spec);
  const outOfBounds =
    sx < -sw * 0.03 ||
    sy < -sh * 0.03 ||
    sx + sw > imgWidth + sw * 0.03 ||
    sy + sh > imgHeight + sh * 0.03;
  return { sx, sy, sw, sh, outOfBounds };
}

export function evaluateFaceDetection(
  landmarksList: NormalizedLandmark[][] | undefined,
  blendshapesList:
    | { categories: { categoryName: string; score: number }[] }[]
    | undefined,
  matricesList: { data: Float32Array | number[] }[] | undefined,
  imgWidth: number,
  imgHeight: number,
  spec: BiometricSpec,
  sourceElement?: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement,
  scratchCanvas?: HTMLCanvasElement,
  isLiveCamera = false,
  isMirrored = false
): BiometricAnalysisResult {
  if (!landmarksList || landmarksList.length === 0) {
    return {
      faceDetected: false,
      multipleFaces: false,
      overallPass: false,
      score: 0,
      primaryHint:
        "Kein Gesicht erkannt — bitte frontal in das Oval schauen.",
      checks: [
        {
          id: "face-detected",
          label: "Gesicht erkannt",
          passed: false,
          status: "error",
          hint: "Kein Gesicht im Bild gefunden",
        },
      ],
      cropRect: null,
      geometry: null,
      pose: { yaw: 0, pitch: 0, roll: 0 },
      metrics: {
        faceHeightRatio: 0,
        eyeLineRatio: 0,
        lightingBalance: 1,
        sharpness: 0,
      },
    };
  }

  if (landmarksList.length > 1) {
    return {
      faceDetected: true,
      multipleFaces: true,
      overallPass: false,
      score: 15,
      primaryHint:
        "Mehrere Personen erkannt — es darf nur 1 Person im Bild sein.",
      checks: [
        {
          id: "single-person",
          label: "Nur eine Person",
          passed: false,
          status: "error",
          hint: "Bitte allein vor die Kamera stellen",
        },
      ],
      cropRect: null,
      geometry: null,
      pose: { yaw: 0, pitch: 0, roll: 0 },
      metrics: {
        faceHeightRatio: 0,
        eyeLineRatio: 0,
        lightingBalance: 1,
        sharpness: 0,
      },
    };
  }

  const landmarks = landmarksList[0];
  const blendshapes = blendshapesList?.[0]?.categories;
  const matrixRaw = matricesList?.[0]?.data;

  const matrixPose = matrixRaw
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
  const leftCheekEdge = landmarks[234];
  const rightCheekEdge = landmarks[454];

  const leftEyeX = ((leftEyeOuter.x + leftEyeInner.x) / 2) * imgWidth;
  const leftEyeY = ((leftEyeOuter.y + leftEyeInner.y) / 2) * imgHeight;
  const rightEyeX = ((rightEyeOuter.x + rightEyeInner.x) / 2) * imgWidth;
  const rightEyeY = ((rightEyeOuter.y + rightEyeInner.y) / 2) * imgHeight;

  const eyeCenterY = (leftEyeY + rightEyeY) / 2;
  const eyeCenterX = (leftEyeX + rightEyeX) / 2;
  const faceCenterX = (eyeCenterX + noseTip.x * imgWidth) / 2;

  // Direct geometric roll from eye line (immune to matrix axis quirks)
  const eyeRollDeg =
    (Math.atan2(rightEyeY - leftEyeY, rightEyeX - leftEyeX) * 180) / Math.PI;

  // Direct geometric yaw asymmetry from nose tip to left/right cheek edges
  const distToLeftCheek = Math.max(
    1,
    (noseTip.x - leftCheekEdge.x) * imgWidth
  );
  const distToRightCheek = Math.max(
    1,
    (rightCheekEdge.x - noseTip.x) * imgWidth
  );
  const yawAsymmetry =
    (distToLeftCheek - distToRightCheek) /
    (distToLeftCheek + distToRightCheek);

  const pose = {
    yaw: matrixPose.yaw,
    pitch: matrixPose.pitch,
    roll: eyeRollDeg,
  };

  const foreheadY = forehead.y * imgHeight;
  const chinY = chin.y * imgHeight;
  const foreheadToChin = Math.max(10, chinY - foreheadY);
  // Landmark 10 sits on the upper forehead; the real crown (incl. hair) is ~38% higher.
  // This estimate is refined later with the segmentation mask (true top of hair).
  const crownY = foreheadY - foreheadToChin * 0.38;
  const estimatedFaceHeight = chinY - crownY;
  const faceWidth = Math.max(
    10,
    (rightCheekEdge.x - leftCheekEdge.x) * imgWidth
  );

  const cropRect: CropRect = computePassportCrop(
    spec,
    crownY,
    chinY,
    faceCenterX,
    imgWidth,
    imgHeight
  );
  const { outOfBounds } = cropRect;
  const geometry: FaceGeometry = {
    chinY,
    foreheadY,
    crownY,
    centerX: faceCenterX,
    eyeY: eyeCenterY,
    faceWidth,
  };

  const rawFaceRatio = estimatedFaceHeight / imgHeight;
  const rawEyeLineRatio = eyeCenterY / imgHeight;

  // 1. Strict Head Pose Check (Roll <= 4°, Yaw <= 6.5° & symmetry <= 0.16, Pitch <= 8°)
  const rollOk = Math.abs(eyeRollDeg) <= 4.0;
  const yawOk = Math.abs(pose.yaw) <= 6.5 && Math.abs(yawAsymmetry) <= 0.16;
  const pitchOk = Math.abs(pose.pitch) <= 8.0;
  const poseOk = rollOk && yawOk && pitchOk;

  let poseHint = "Kopf gerade und waagerecht";
  if (!rollOk) {
    // Tilt direction adjusted for mirrored preview
    const tiltLeft = isMirrored ? eyeRollDeg > 0 : eyeRollDeg < 0;
    poseHint = tiltLeft
      ? "Kopf ist schief — leicht nach rechts neigen"
      : "Kopf ist schief — leicht nach links neigen";
  } else if (!yawOk) {
    const turnRight = isMirrored ? yawAsymmetry < 0 : yawAsymmetry > 0;
    poseHint = turnRight
      ? "Kopf leicht nach rechts drehen"
      : "Kopf leicht nach links drehen";
  } else if (!pitchOk) {
    poseHint =
      pose.pitch > 0 ? "Kinn etwas senken" : "Kopf leicht anheben";
  }

  // 2. Eyes Open & Gaze Check
  const blinkL = getBlendshapeScore(blendshapes, "eyeBlinkLeft");
  const blinkR = getBlendshapeScore(blendshapes, "eyeBlinkRight");
  const eyesOpen = blinkL < 0.45 && blinkR < 0.45;
  const gazeOk = eyesOpen && yawOk;

  // 3. Expression Check
  const jawOpen = getBlendshapeScore(blendshapes, "jawOpen");
  const smileL = getBlendshapeScore(blendshapes, "mouthSmileLeft");
  const smileR = getBlendshapeScore(blendshapes, "mouthSmileRight");
  const isSmiling = (smileL + smileR) / 2 > 0.34;
  const mouthOpen = jawOpen > 0.14;
  const expressionOk = spec.strictNeutralExpression
    ? !isSmiling && !mouthOpen
    : !mouthOpen;

  let expressionHint = "Neutraler Gesichtsausdruck";
  if (mouthOpen) expressionHint = "Bitte Mund schließen";
  else if (spec.strictNeutralExpression && isSmiling)
    expressionHint = "Bitte nicht lächeln (neutral schauen)";

  // 4. Resolution & Shoulders/Margin Check
  const minFacePx = isLiveCamera ? 140 : 220;
  const resolutionOk =
    estimatedFaceHeight >= minFacePx && imgWidth >= 480 && imgHeight >= 480;

  // Check if bottom of crop leaves room for neck & shoulders (chin shouldn't sit near bottom edge)
  const chinRoomBelow = imgHeight - chinY;
  const enoughShoulderRoom = chinRoomBelow >= estimatedFaceHeight * 0.16;

  const marginAndShouldersOk = isLiveCamera
    ? !outOfBounds &&
      enoughShoulderRoom &&
      rawFaceRatio <= 0.66 &&
      rawFaceRatio >= 0.28 &&
      Math.abs(faceCenterX / imgWidth - 0.5) <= 0.14
    : !outOfBounds && enoughShoulderRoom;

  let marginHint = "Kopf & Schultern vollständig im Bild";
  if (!marginAndShouldersOk) {
    if (!enoughShoulderRoom || rawFaceRatio > 0.66) {
      marginHint =
        "Zu nah — weiter zurücktreten, damit Kopf & Schultern sichtbar sind";
    } else if (isLiveCamera && rawFaceRatio < 0.28) {
      marginHint = "Etwas näher an die Kamera kommen";
    } else if (isLiveCamera && Math.abs(faceCenterX / imgWidth - 0.5) > 0.14) {
      marginHint = "Kopf mittig in das Oval bewegen";
    } else {
      marginHint =
        "Kopf oder Schultern zu nah am Rand — Foto mit mehr Abstand wählen";
    }
  }

  const resolutionHint = resolutionOk
    ? `${imgWidth} × ${imgHeight} px (ausreichend)`
    : `Auflösung zu gering (${imgWidth}×${imgHeight} px)`;

  // 5. Lighting & Real Sharpness Check
  const pixelStats = sourceElement
    ? analyzeFacePixels(
        sourceElement,
        landmarks,
        imgWidth,
        imgHeight,
        scratchCanvas
      )
    : { lightingBalance: 1, avgBrightness: 128, sharpness: 100 };

  const lightingOk =
    pixelStats.lightingBalance >= 0.72 &&
    pixelStats.avgBrightness >= 55 &&
    pixelStats.avgBrightness <= 235;
  const sharpnessOk = pixelStats.sharpness >= 18;
  const lightAndSharpOk = lightingOk && sharpnessOk;

  let lightHint = "Gleichmäßiges Licht & scharf";
  if (!sharpnessOk) lightHint = "Bild wirkt unscharf — ruhig halten / besseres Licht";
  else if (pixelStats.avgBrightness < 55)
    lightHint = "Zu dunkel — Gesicht heller beleuchten";
  else if (pixelStats.avgBrightness > 235)
    lightHint = "Überbelichtet — direktes Gegenlicht vermeiden";
  else if (pixelStats.lightingBalance < 0.72)
    lightHint = "Seitlicher Schatten — bitte gleichmäßig von vorne beleuchten";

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
      label: "Kopf gerade",
      passed: poseOk,
      status: poseOk ? "ok" : "error",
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
        ? "Frontal direkt in die Linse schauen"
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
      label: "Licht & Bildschärfe",
      passed: lightAndSharpOk,
      status: lightAndSharpOk ? "ok" : "warn",
      hint: lightHint,
    },
    {
      id: "margin",
      label: "Kopf & Schultern im Bild",
      passed: marginAndShouldersOk,
      status: marginAndShouldersOk ? "ok" : "error",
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

  // Strict overallPass: pose, gaze, expression, shoulders/margin, and resolution MUST ALL pass!
  const overallPass =
    poseOk &&
    gazeOk &&
    expressionOk &&
    marginAndShouldersOk &&
    resolutionOk &&
    sharpnessOk;

  const firstFailure = checks.find((c) => !c.passed);
  const primaryHint = overallPass
    ? isLiveCamera
      ? "Perfekt! Position passt — ruhig halten zum Auslösen."
      : "Foto erfüllt alle Biometrie-Kriterien."
    : firstFailure?.hint || "Bitte Position korrigieren.";

  return {
    faceDetected: true,
    multipleFaces: false,
    overallPass,
    score,
    primaryHint,
    checks,
    cropRect,
    geometry,
    pose,
    metrics: {
      faceHeightRatio: rawFaceRatio,
      eyeLineRatio: rawEyeLineRatio,
      lightingBalance: pixelStats.lightingBalance,
      sharpness: pixelStats.sharpness,
    },
  };
}

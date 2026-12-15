export type CountryCode = "DE" | "AT" | "CH";

export interface BiometricSpec {
  id: string;
  country: CountryCode;
  countryName: string;
  countryFlag: string;
  documentName: string;
  subtitle: string;
  widthMm: number;
  heightMm: number;
  /** Pixel dimensions at 600 DPI (or 300 DPI scaled) for crisp export */
  exportWidthPx: number;
  exportHeightPx: number;
  /** Recommended minimum face height ratio (chin to crown) relative to photo height */
  faceHeightMinRatio: number;
  faceHeightMaxRatio: number;
  /** Recommended eye line position from top of image (ratio 0..1) */
  eyeLineMinRatio: number;
  eyeLineMaxRatio: number;
  /** Target eye line from top when auto-cropping */
  targetEyeLineRatio: number;
  /** Target face height ratio when auto-cropping */
  targetFaceHeightRatio: number;
  /** Whether strict neutral expression (no smile, closed mouth) is required */
  strictNeutralExpression: boolean;
  /** Allowed standard background colors */
  recommendedBgColors: { label: string; hex: string }[];
  /** Optional regulatory warning (e.g., Germany May 2025 E-Passfoto rule) */
  legalNotice?: {
    level: "warning" | "info";
    title: string;
    message: string;
  };
  rulesSummary: string[];
}

const MM_TO_PX_1200DPI = 1200 / 25.4;

/** 1200 DPI Ultra-HD pixel sizing (e.g. 1654 x 2126 px for 35 x 45 mm = 3.5 MP) */
export const mmToPx600 = (mm: number) => Math.round(mm * MM_TO_PX_1200DPI);

export const COUNTRIES: { code: CountryCode; name: string; flag: string }[] = [
  { code: "DE", name: "Deutschland", flag: "🇩🇪" },
  { code: "AT", name: "Österreich", flag: "🇦🇹" },
  { code: "CH", name: "Schweiz", flag: "🇨🇭" },
];

export const BIOMETRIC_SPECS: BiometricSpec[] = [
  // DEUTSCHLAND
  {
    id: "de-fuehrerschein",
    country: "DE",
    countryName: "Deutschland",
    countryFlag: "🇩🇪",
    documentName: "Führerschein",
    subtitle: "Ersterteilung, Verlängerung & Pflichtumtausch",
    widthMm: 35,
    heightMm: 45,
    exportWidthPx: mmToPx600(35), // 827 px
    exportHeightPx: mmToPx600(45), // 1063 px
    faceHeightMinRatio: 0.71, // ~32 mm
    faceHeightMaxRatio: 0.80, // ~36 mm
    eyeLineMinRatio: 0.36,
    eyeLineMaxRatio: 0.50,
    targetEyeLineRatio: 0.40,
    targetFaceHeightRatio: 0.745,
    strictNeutralExpression: true,
    recommendedBgColors: [
      { label: "Hellgrau (Empfohlen)", hex: "#F0F2F5" },
      { label: "Reinweiß", hex: "#FFFFFF" },
    ],
    legalNotice: {
      level: "info",
      title: "Papierfoto & Druckbogen weiterhin gültig",
      message:
        "Für den deutschen Führerschein werden gedruckte biometrische Passbilder (35 × 45 mm) von der Fahrerlaubnisbehörde weiterhin regulär akzeptiert.",
    },
    rulesSummary: [
      "Format: 35 × 45 mm (Hochformat ohne Rand)",
      "Gesichtshöhe: 32 – 36 mm (71 – 80 % der Bildhöhe)",
      "Kopf gerade, Blick direkt in die Kamera",
      "Neutraler Gesichtsausdruck, Mund geschlossen",
      "Einfarbiger heller Hintergrund ohne Schatten",
    ],
  },
  {
    id: "de-egk",
    country: "DE",
    countryName: "Deutschland",
    countryFlag: "🇩🇪",
    documentName: "Gesundheitskarte (eGK)",
    subtitle: "Digitaler Upload für Krankenkassen-Apps",
    widthMm: 35,
    heightMm: 45,
    exportWidthPx: mmToPx600(35),
    exportHeightPx: mmToPx600(45),
    faceHeightMinRatio: 0.65,
    faceHeightMaxRatio: 0.80,
    eyeLineMinRatio: 0.35,
    eyeLineMaxRatio: 0.52,
    targetEyeLineRatio: 0.40,
    targetFaceHeightRatio: 0.72,
    strictNeutralExpression: false,
    recommendedBgColors: [
      { label: "Reinweiß", hex: "#FFFFFF" },
      { label: "Hellgrau", hex: "#F0F2F5" },
      { label: "Soft-Blau", hex: "#E6F0FA" },
    ],
    rulesSummary: [
      "Format: 35 × 45 mm (Ideal für Online-Upload bei TK, AOK, Barmer etc.)",
      "Frontalaufnahme, Gesicht klar und schattenfrei",
      "Leichtes Lächeln bei Krankenkassen meist toleriert",
      "Ruhiger, einfarbiger Hintergrund",
    ],
  },
  {
    id: "de-visum-usa",
    country: "DE",
    countryName: "Deutschland",
    countryFlag: "🇩🇪",
    documentName: "US-Visum / ESTA / Green Card",
    subtitle: "Quadratisches US-Format (2 × 2 Zoll)",
    widthMm: 51,
    heightMm: 51,
    exportWidthPx: mmToPx600(51), // 1205 px
    exportHeightPx: mmToPx600(51),
    faceHeightMinRatio: 0.50,
    faceHeightMaxRatio: 0.69,
    eyeLineMinRatio: 0.31,
    eyeLineMaxRatio: 0.44,
    targetEyeLineRatio: 0.38,
    targetFaceHeightRatio: 0.60,
    strictNeutralExpression: true,
    recommendedBgColors: [
      { label: "Reinweiß (Pflicht)", hex: "#FFFFFF" },
    ],
    rulesSummary: [
      "Format: 51 × 51 mm (2 × 2 Inch, quadratisch)",
      "Gesichtshöhe: 50 – 69 % der Bildhöhe (25 – 35 mm)",
      "Reinweißer Hintergrund zwingend vorgeschrieben",
      "Keine Brille erlaubt (strenge US-Vorgabe)",
    ],
  },
  {
    id: "de-bewerbung",
    country: "DE",
    countryName: "Deutschland",
    countryFlag: "🇩🇪",
    documentName: "Bewerbung / Ausweise / ÖPNV",
    subtitle: "Deutschlandticket, Schüler- & Studentenausweis",
    widthMm: 35,
    heightMm: 45,
    exportWidthPx: mmToPx600(35),
    exportHeightPx: mmToPx600(45),
    faceHeightMinRatio: 0.55,
    faceHeightMaxRatio: 0.78,
    eyeLineMinRatio: 0.34,
    eyeLineMaxRatio: 0.52,
    targetEyeLineRatio: 0.42,
    targetFaceHeightRatio: 0.66,
    strictNeutralExpression: false,
    recommendedBgColors: [
      { label: "Reinweiß", hex: "#FFFFFF" },
      { label: "Studio-Grau", hex: "#E5E7EB" },
      { label: "Business-Blau", hex: "#DCE8F5" },
      { label: "Warm-Beige", hex: "#F5F0E8" },
    ],
    rulesSummary: [
      "Format: 35 × 45 mm",
      "Freundliches Lächeln erlaubt",
      "Hintergrundfarbe frei wählbar (z. B. Studio-Grau oder Business-Blau)",
    ],
  },
  {
    id: "de-reisepass",
    country: "DE",
    countryName: "Deutschland",
    countryFlag: "🇩🇪",
    documentName: "Reisepass / Personalausweis",
    subtitle: "Nur zur Vorprüfung (E-Passfoto-Hinweis)",
    widthMm: 35,
    heightMm: 45,
    exportWidthPx: mmToPx600(35),
    exportHeightPx: mmToPx600(45),
    faceHeightMinRatio: 0.71,
    faceHeightMaxRatio: 0.80,
    eyeLineMinRatio: 0.36,
    eyeLineMaxRatio: 0.50,
    targetEyeLineRatio: 0.40,
    targetFaceHeightRatio: 0.745,
    strictNeutralExpression: true,
    recommendedBgColors: [
      { label: "Hellgrau (Standard)", hex: "#F0F2F5" },
      { label: "Reinweiß", hex: "#FFFFFF" },
    ],
    legalNotice: {
      level: "warning",
      title: "Wichtiger Hinweis: E-Passfoto-Pflicht seit Mai 2025",
      message:
        "Deutsche Bürgerämter akzeptieren für Reisepass, Personalausweis und Aufenthaltstitel keine mitgebrachten Papierfotos oder normalen Downloads mehr (nur zertifizierte Cloud-Übermittlung via Studio/Drogerie oder Aufnahme am Amt-Terminal). Nutze diesen Modus gern zur Vorab-Prüfung oder für andere Zwecke.",
    },
    rulesSummary: [
      "Format: 35 × 45 mm (BSI-Biometrie-Schablone)",
      "Gesichtshöhe: 32 – 36 mm (71 – 80 %)",
      "Streng neutraler Blick, Mund geschlossen",
      "Amtlich nur via zertifiziertem E-Passfoto-Code im Bürgeramt",
    ],
  },

  // ÖSTERREICH
  {
    id: "at-reisepass",
    country: "AT",
    countryName: "Österreich",
    countryFlag: "🇦🇹",
    documentName: "Reisepass / Personalausweis",
    subtitle: "Gemäß Vorgaben des BMI (Österreich)",
    widthMm: 35,
    heightMm: 45,
    exportWidthPx: mmToPx600(35),
    exportHeightPx: mmToPx600(45),
    faceHeightMinRatio: 0.71, // 32-36 mm
    faceHeightMaxRatio: 0.80,
    eyeLineMinRatio: 0.36,
    eyeLineMaxRatio: 0.50,
    targetEyeLineRatio: 0.40,
    targetFaceHeightRatio: 0.745,
    strictNeutralExpression: true,
    recommendedBgColors: [
      { label: "Hellgrau (Optimal)", hex: "#F2F3F5" },
      { label: "Reinweiß", hex: "#FFFFFF" },
    ],
    legalNotice: {
      level: "info",
      title: "Österreich (BMI-Standard)",
      message:
        "Achte beim Ausdrucken auf glattes Fotopapier ohne Raster (kein Pearl/Seidenraster). Gesichtshöhe 32–36 mm, Augenabstand 8–12 mm.",
    },
    rulesSummary: [
      "Format: 35 × 45 mm ohne Rand",
      "Gesichtshöhe: 32 – 36 mm (ca. 2/3 bis 3/4 der Bildhöhe)",
      "Augenabstand (Pupille zu Pupille): 8 – 12 mm",
      "Neutraler Ausdruck, Mund geschlossen, schattenfreier heller Hintergrund",
    ],
  },
  {
    id: "at-fuehrerschein",
    country: "AT",
    countryName: "Österreich",
    countryFlag: "🇦🇹",
    documentName: "Führerschein / e-card",
    subtitle: "Scheckkartenführerschein & Ausweise",
    widthMm: 35,
    heightMm: 45,
    exportWidthPx: mmToPx600(35),
    exportHeightPx: mmToPx600(45),
    faceHeightMinRatio: 0.70,
    faceHeightMaxRatio: 0.80,
    eyeLineMinRatio: 0.36,
    eyeLineMaxRatio: 0.50,
    targetEyeLineRatio: 0.40,
    targetFaceHeightRatio: 0.745,
    strictNeutralExpression: true,
    recommendedBgColors: [
      { label: "Hellgrau", hex: "#F2F3F5" },
      { label: "Reinweiß", hex: "#FFFFFF" },
    ],
    rulesSummary: [
      "Format: 35 × 45 mm ohne Rand",
      "Gesichtshöhe: 32 – 36 mm",
      "Foto darf maximal 6 Monate alt sein",
    ],
  },

  // SCHWEIZ
  {
    id: "ch-reisepass",
    country: "CH",
    countryName: "Schweiz",
    countryFlag: "🇨🇭",
    documentName: "Reisepass / Identitätskarte",
    subtitle: "Fedpol-Biometrie (29–34 mm Gesichtshöhe)",
    widthMm: 35,
    heightMm: 45,
    exportWidthPx: mmToPx600(35),
    exportHeightPx: mmToPx600(45),
    faceHeightMinRatio: 0.64, // 29 mm / 45 mm
    faceHeightMaxRatio: 0.76, // 34 mm / 45 mm
    eyeLineMinRatio: 0.38,
    eyeLineMaxRatio: 0.52,
    targetEyeLineRatio: 0.41,
    targetFaceHeightRatio: 0.70, // ~31.5 mm (Fedpol 29-34 mm)
    strictNeutralExpression: true,
    recommendedBgColors: [
      { label: "Neutrales Hellgrau", hex: "#EFEFEF" },
      { label: "Reinweiß", hex: "#FFFFFF" },
    ],
    legalNotice: {
      level: "info",
      title: "Schweiz (Fedpol-Spezialmaß)",
      message:
        "In der Schweiz ist die vorgeschriebene Gesichtshöhe (29–34 mm) minimal kleiner als in Deutschland/Österreich. Unser Zuschnitt berücksichtigt das automatisch!",
    },
    rulesSummary: [
      "Format: 35 × 45 mm ohne Rand",
      "Gesichtshöhe: 29 – 34 mm (Kinn bis Scheitel)",
      "Farbfoto (wird im Pass als Graustufenbild gedruckt, Original muss farbig sein)",
      "Einfarbiger, neutraler, schattenfreier Hintergrund",
    ],
  },
  {
    id: "ch-fuehrerausweis",
    country: "CH",
    countryName: "Schweiz",
    countryFlag: "🇨🇭",
    documentName: "Führerausweis / SwissPass",
    subtitle: "Strassenverkehrsamt & ÖV-Ausweise",
    widthMm: 35,
    heightMm: 45,
    exportWidthPx: mmToPx600(35),
    exportHeightPx: mmToPx600(45),
    faceHeightMinRatio: 0.64,
    faceHeightMaxRatio: 0.76,
    eyeLineMinRatio: 0.36,
    eyeLineMaxRatio: 0.52,
    targetEyeLineRatio: 0.40,
    targetFaceHeightRatio: 0.70,
    strictNeutralExpression: false,
    recommendedBgColors: [
      { label: "Reinweiß", hex: "#FFFFFF" },
      { label: "Hellgrau", hex: "#EFEFEF" },
    ],
    rulesSummary: [
      "Format: 35 × 45 mm ohne Rand",
      "Gesichtshöhe: 29 – 34 mm",
      "Frontalaufnahme mit klarem Kontrast zum Hintergrund",
    ],
  },
];

export function getSpecsByCountry(country: CountryCode): BiometricSpec[] {
  return BIOMETRIC_SPECS.filter((s) => s.country === country);
}

/**
 * Space between the top edge of the photo and the top of the head (crown incl. hair),
 * as ratio of photo height. Matches the classic BSI/ICAO passport photo look:
 * small margin above the head, neck & shoulders visible below the chin.
 */
export function getTopMarginRatio(spec: BiometricSpec): number {
  return Math.max(0.06, (1 - spec.targetFaceHeightRatio) * 0.33);
}

export function getSpecById(id: string): BiometricSpec {
  return BIOMETRIC_SPECS.find((s) => s.id === id) || BIOMETRIC_SPECS[0];
}

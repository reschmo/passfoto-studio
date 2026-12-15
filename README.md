# Passfoto-Studio DACH

Eine browserbasierte Webanwendung zur Erstellung biometrischer Pass- und Bewerbungsfotos für **Deutschland, Österreich und die Schweiz** – optimiert für Handy-Browser (Chrome, Firefox, Safari) und Desktop.

## Features
- **Länder- & Dokumentprofile (DE / AT / CH):** Führerschein, Gesundheitskarte (eGK), US-Visum (51×51 mm), Bewerbungsfoto, AT/CH Reisepass & Führerschein (inkl. Hinweis zur deutschen E-Passfoto-Pflicht ab Mai 2025).
- **Live-Kamera-Assistent (`@mediapipe/tasks-vision`):** Echtzeit-Check von Kopfhaltung (Yaw/Pitch/Roll), Augenöffnung, neutralem Ausdruck, Abstand und Ausleuchtung – inkl. optionalem Auto-Auslöser (3s Countdown).
- **Foto-Upload & Konformitätsprüfung:** Prüft hochgeladene Bilder automatisch auf Gesicht, Ausrichtung und Auflösung und schneidet biometrisch zu.
- **Client-Side KI-Hintergrundeditor (`Xenova/modnet` + MediaPipe Fallback):** Läuft zu 100 % lokal im Browser (DSGVO-konform, 0 € Server-GPU-Kosten). Optionen: Original behalten, Transparent (PNG), Reinweiß, Hellgrau oder Wunschfarbe.
- **Export & Monetarisierung:**
  - Einzelbild (600 DPI JPG/PNG) + 10×15-cm-Druckbogen (300 DPI mit Schnittmarken)
  - PayPal-1-€-Spendenbox (per `.env.local` auf Phase-2-Bezahlpflicht umschaltbar)
  - Bestellformular für gedruckten Postversand (`/api/print-order`)

## Lokal starten

```bash
npm install
cp .env.example .env.local
npm run dev
```

Öffne `http://localhost:3000`.
*(Hinweis: Für Live-Kameratests direkt am Smartphone über WLAN ist HTTPS nötig – z. B. über `npx local-ssl-proxy` oder direkt nach dem Deployment.)*

## Hosting & Veröffentlichung

### Option 1: Vercel (Empfohlen, kostenlos startbar)
1. Projekt auf GitHub hochladen.
2. In [vercel.com](https://vercel.com) importieren („Next.js“ wird automatisch erkannt).
3. Umgebungsvariable `NEXT_PUBLIC_PAYPAL_ME_URL` setzen.
4. Auf **Deploy** klicken – automatisches HTTPS inklusive (wichtig für Handy-Kameras!).

### Option 2: Eigener Server in Deutschland (z. B. Hetzner + Docker/Node)
1. `npm run build` und `npm run start` hinter Caddy oder Nginx mit Let's Encrypt HTTPS-Zertifikat betreiben.
2. Impressum und Datenschutzerklärung vor dem öffentlichen Start ergänzen.

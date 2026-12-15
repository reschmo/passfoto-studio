import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Passfoto-Studio DACH | Biometrische Passbilder online erstellen",
  description:
    "Erstelle biometrische Passbilder für Deutschland, Österreich & Schweiz direkt im Browser – mit Live-Kamera-Check, KI-Hintergrundentfernung, 600-DPI-Download & Druckversand.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="de">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}

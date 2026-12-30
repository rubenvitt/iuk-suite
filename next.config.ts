import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  reactCompiler: true,
  output: "standalone",
  // Dev-only: the suite is exercised across multiple *.localtest.me hosts against a
  // single `next dev` server. Next dev blocks cross-origin requests to /_next/* dev
  // resources from any host other than the one it was started on (localhost), which
  // prevents client hydration on every *.localtest.me host. Allow the dev hosts so
  // interactivity (and dev-login) works on each subdomain. No effect on `next build`/`next start`.
  allowedDevOrigins: ["*.localtest.me"],
  // Der Bildoptimierer ist AUS (IDA-518), `/_next/image` antwortet 404. Er holt lokale Bilder intern ab und hält sie
  // trotz `no-store` mindestens vier Stunden vor: ein abgeschaltetes Wahlergebnis käme weiter aus seinem Cache, am
  // Proxy vorbei. Die Suite nutzt `next/image` nicht; statische Bilder liefert Next ohne ihn aus.
  images: { unoptimized: true },
  // `forbidden()` und `app/forbidden.tsx` (HTTP 403 mit Suite-Seite): der Proxy schreibt einen
  // verweigerten Seitenaufruf auf `/kein-zugriff` um, und die Seite dort wirft `forbidden()`.
  experimental: { authInterrupts: true },
  // Die Schrift des Ergebnisbilds (`abstimmen/_lib/wahl/schrift.ts`) wird zur Laufzeit von der Platte gelesen;
  // ohne diesen Eintrag fehlte sie im Standalone-Build (Docker) und das Bild bräche.
  outputFileTracingIncludes: {
    "/m/abstimmen/**": ["./src/app/m/abstimmen/_lib/wahl/schrift/*"],
  },
};
export default nextConfig;

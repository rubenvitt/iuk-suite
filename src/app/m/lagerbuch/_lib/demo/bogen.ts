import { qrSvg } from "@/core/qr";
import type { DemoErgebnis } from "./vorbereiten";

const maskiert = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Der Bogen mit den Übungscodes: eigenständige HTML-Seite, A4, QR als Inline-SVG.
 * Blau und mit der Aufschrift „Dienstabend“, damit kein Code mit einem echten Etikett
 * verwechselt wird. Reihenfolge: Teams, Handlager, Schränke, Entnahmebox.
 */
export async function demoBogenHtml(e: DemoErgebnis, basis: string): Promise<string> {
  const kaesten = await Promise.all([...e.teams, ...e.orte].map(async ({ name, code }) => {
    const adresse = `${basis.replace(/\/+$/, "")}/t/${code}`;
    return `<section class="kasten">
<div class="band">Dienstabend</div>
<div class="qr">${await qrSvg(adresse)}</div>
<p class="name">${maskiert(name)}</p>
<p class="code">${maskiert(code)}</p>
<p class="adresse">${maskiert(adresse)}</p>
</section>`;
  }));
  // Falle 18 (`CLAUDE.md`): `@page` mit ausgeschriebenen Kantenlängen.
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<title>Codes für den Dienstabend</title>
<style>
@page { size: 210mm 297mm; margin: 10mm; }
body { margin: 0; font-family: system-ui, sans-serif; color: #000000; background: #ffffff; }
main { display: grid; grid-template-columns: repeat(2, 90mm); gap: 6mm; justify-content: center; }
.kasten { border: 4mm solid #1d4ed8; text-align: center; break-inside: avoid; }
.band { background: #1d4ed8; color: #ffffff; font-size: 16pt; font-weight: 700; padding: 0 0 3mm; }
.qr svg { display: block; width: 45mm; height: 45mm; margin: 2mm auto 0; }
p { margin: 1mm 2mm; }
.name { font-size: 13pt; font-weight: 700; }
.code { font-family: ui-monospace, monospace; font-size: 8pt; }
.adresse { font-size: 6pt; overflow-wrap: anywhere; margin-bottom: 2mm; }
</style>
</head>
<body>
<main>
${kaesten.join("\n")}
</main>
</body>
</html>
`;
}

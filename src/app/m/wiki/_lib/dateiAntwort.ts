/**
 * DIE AUSLIEFERUNG EINER DATEI AN EINER SEITE — eine Stelle für jede Route, die Bytes herausgibt (Leseansicht,
 * später die App). Erst prüft der Vorgang `dateiLesen` das Leserecht; hier steht nur, WIE ausgeliefert wird:
 * `Content-Type` aus der Tabelle (nie aus der Endung), `nosniff`, ein Anhang (PDF) als Download, eine strenge CSP
 * (eine Datei ist nie ein Dokument mit Skripten). Nur serverseitig.
 */
import { readFile } from "node:fs/promises";
import type { DateiDTO } from "./typen";

function dateiname(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/** Die Antwort mit den Bytes, oder `null`, wenn die Datei in der Ablage fehlt. */
export async function dateiAntwort(datei: DateiDTO, ablage: string): Promise<Response | null> {
  let bytes: Buffer;
  try {
    bytes = await readFile(ablage);
  } catch {
    return null;
  }
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": datei.mime,
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": `${datei.art === "anhang" ? "attachment" : "inline"}; ${dateiname(datei.name)}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-store",
    },
  });
}

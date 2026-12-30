/**
 * EINE UNTERLAGE VON EINER ADRESSE HOLEN (MCP, IDA-367): ein Assistent findet das Handbuch beim Hersteller und
 * nennt die Adresse; die Suite lädt es selbst. Damit daraus kein Weg ins eigene Netz wird (SSRF), gilt:
 *
 * - nur `http`/`https` auf den üblichen Ports, keine Anmeldedaten in der Adresse;
 * - jede aufgelöste Adresse muss öffentlich sein, geprüft in `lookup` — also bei genau der Verbindung, die
 *   aufgebaut wird, auch nach einer Weiterleitung (kein Umweg über DNS-Rebinding);
 * - höchstens drei Weiterleitungen, eine Zeitgrenze und die Größengrenze der Unterlagen, schon beim Lesen.
 *
 * Was ankommt, prüft danach `pruefeUnterlage` wie beim Hochladen in der App.
 */
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { GESPERRT_CODE, istOeffentlich, sichererLookup } from "@/core/netz/oeffentlich";

export type Abruf = { ok: true; bytes: Uint8Array } | { ok: false; fehler: string };

export interface AbrufOptionen {
  maxBytes: number;
  zeitMs?: number;
  /** Nur für Tests: welche Adresse und welche Ports erlaubt sind. */
  erlaubt?: (ip: string) => boolean;
  ports?: readonly string[];
}

const WEITERLEITUNGEN = 3;

const ZU_LANGSAM = "Die Adresse antwortet nicht rechtzeitig.";

function einmal(url: URL, o: Required<AbrufOptionen>, signal: AbortSignal): Promise<{ weiter: string } | Abruf> {
  return new Promise((fertig) => {
    const modul = url.protocol === "https:" ? https : http;
    const anfrage = modul.get(url, {
      lookup: sichererLookup(o.erlaubt),
      // Eine Frist für den ganzen Abruf mit allen Weiterleitungen, nicht nur für den Leerlauf des Sockets.
      signal,
      headers: { "user-agent": "IUK-Suite Gerätewartung", accept: "application/pdf, image/*;q=0.9, */*;q=0.1" },
    }, (antwort) => {
      const status = antwort.statusCode ?? 0;
      if (status >= 300 && status < 400 && antwort.headers.location) {
        antwort.resume();
        // Ein kaputter `Location` wirft hier im Antwort-Callback, also außerhalb des Promise: selbst abfangen.
        try {
          return fertig({ weiter: new URL(antwort.headers.location, url).toString() });
        } catch {
          return fertig({ ok: false, fehler: "Die Weiterleitung führt zu keiner gültigen Adresse." });
        }
      }
      if (status !== 200) {
        antwort.resume();
        return fertig({ ok: false, fehler: `Die Adresse antwortet mit ${status}.` });
      }
      const laenge = Number(antwort.headers["content-length"] ?? 0);
      if (laenge > o.maxBytes) {
        fertig({ ok: false, fehler: "Die Datei ist zu groß." });
        return antwort.destroy();
      }
      const teile: Buffer[] = [];
      let summe = 0;
      antwort.on("data", (t: Buffer) => {
        summe += t.byteLength;
        if (summe > o.maxBytes) {
          fertig({ ok: false, fehler: "Die Datei ist zu groß." });
          antwort.destroy();
          return;
        }
        teile.push(t);
      });
      antwort.on("end", () => fertig({ ok: true, bytes: new Uint8Array(Buffer.concat(teile)) }));
      antwort.on("error", () => fertig({ ok: false, fehler: signal.aborted ? ZU_LANGSAM : "Die Datei kam nicht vollständig an." }));
      antwort.on("aborted", () => fertig({ ok: false, fehler: signal.aborted ? ZU_LANGSAM : "Die Datei kam nicht vollständig an." }));
    });
    anfrage.on("error", (e: NodeJS.ErrnoException) => fertig({
      ok: false,
      fehler: e.code === GESPERRT_CODE ? "Diese Adresse ist nicht öffentlich erreichbar."
        : signal.aborted ? ZU_LANGSAM : "Die Adresse ist nicht erreichbar.",
    }));
  });
}

/** Lädt eine Datei von einer öffentlichen Adresse. */
export async function ladeVonAdresse(adresse: string, optionen: AbrufOptionen): Promise<Abruf> {
  const o: Required<AbrufOptionen> = { zeitMs: 20_000, erlaubt: istOeffentlich, ports: ["80", "443"], ...optionen };
  const signal = AbortSignal.timeout(o.zeitMs);
  let ziel = adresse;
  for (let i = 0; i <= WEITERLEITUNGEN; i++) {
    let url: URL;
    try {
      url = new URL(ziel);
    } catch {
      return { ok: false, fehler: "Das ist keine gültige Adresse." };
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, fehler: "Nur http- und https-Adressen." };
    if (url.username || url.password) return { ok: false, fehler: "Adressen mit Anmeldedaten gehen nicht." };
    if (url.port && !o.ports.includes(url.port)) return { ok: false, fehler: "Nur die üblichen Ports 80 und 443." };
    // Eine Adresse als Zahl läuft nicht durch `lookup`: hier prüfen.
    const roh = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(roh) && !o.erlaubt(roh)) return { ok: false, fehler: "Diese Adresse ist nicht öffentlich erreichbar." };
    if (signal.aborted) return { ok: false, fehler: ZU_LANGSAM };
    const r = await einmal(url, o, signal);
    if ("weiter" in r) {
      ziel = r.weiter;
      continue;
    }
    return r;
  }
  return { ok: false, fehler: "Zu viele Weiterleitungen." };
}

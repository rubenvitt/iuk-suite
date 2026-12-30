/**
 * DER ABRUF BEI SUCHLAGE. Den Host nennt, wer den Großbild-Link einträgt; damit daraus kein Weg ins eigene
 * Netz wird (SSRF), gilt bei jeder Anfrage, auch für schon gespeicherte Adressen:
 *
 * - nur `https` auf Port 443, keine Anmeldedaten in der Adresse;
 * - jede Adresse, auf die der Name zeigt, ist öffentlich, geprüft in `lookup` bei genau der Verbindung,
 *   die aufgebaut wird (kein Umweg über DNS-Rebinding);
 * - keine Weiterleitung, eine Frist und eine Größengrenze.
 *
 * `node:https` statt `fetch`, weil `fetch` kein eigenes `lookup` annimmt. Jeder Verstoß ist ein Fehler wie
 * „nicht erreichbar“: Wer den Link einträgt, erfährt nicht, was im eigenen Netz antwortet.
 */
import https from "node:https";
import { isIP } from "node:net";
import { istOeffentlich, sichererLookup } from "@/core/netz/oeffentlich";

export interface SuchlageAnfrage {
  method?: "GET" | "POST";
  headers: Record<string, string>;
}

export interface SuchlageAbrufOptionen {
  zeitMs?: number;
  maxBytes?: number;
  /** Nur für Tests: erlaubte Adressen, Port und Zertifikat. */
  erlaubt?: (ip: string) => boolean;
  port?: string;
  ca?: string;
}

const ZEITLIMIT_MS = 10_000;
const MAX_BYTES = 2 * 1024 * 1024;

/** Ist das eine Adresse, die die Suite bei Suchlage abrufen darf? Einen Namen löst erst die Verbindung auf. */
export function istErlaubtesZiel(url: URL, erlaubt: (ip: string) => boolean = istOeffentlich, port = "443"): boolean {
  if (url.protocol !== "https:" || url.username || url.password) return false;
  if ((url.port || "443") !== port) return false;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  return isIP(host) === 0 || erlaubt(host);
}

export async function rufeSuchlage(adresse: string, anfrage: SuchlageAnfrage, optionen: SuchlageAbrufOptionen = {}): Promise<Response> {
  const { zeitMs = ZEITLIMIT_MS, maxBytes = MAX_BYTES, erlaubt = istOeffentlich, port = "443", ca } = optionen;
  const url = new URL(adresse);
  if (!istErlaubtesZiel(url, erlaubt, port)) throw new Error("kein erlaubtes Ziel");
  // Mit Kennung: `node:https` schickt sonst keinen User-Agent, und Cloudflare vor Suchlage kann das abweisen.
  const headers: Record<string, string> = { "User-Agent": "IUK-Suite Einsatztagebuch", ...anfrage.headers };
  if (anfrage.method === "POST") headers["Content-Length"] = "0";
  return new Promise((fertig, scheitert) => {
    const verbindung = https.request(url, {
      method: anfrage.method ?? "GET",
      headers,
      lookup: sichererLookup(erlaubt),
      // Eigene Verbindung je Anfrage: Eine offene aus dem gemeinsamen Agent hätte die Prüfung nicht durchlaufen.
      agent: false,
      signal: AbortSignal.timeout(zeitMs),
      ca,
    }, (antwort) => {
      const status = antwort.statusCode ?? 0;
      antwort.on("error", scheitert);
      if (status < 200 || (status >= 300 && status < 400)) {
        antwort.destroy();
        return scheitert(new Error("Weiterleitung"));
      }
      const teile: Buffer[] = [];
      let summe = 0;
      antwort.on("data", (teil: Buffer) => {
        summe += teil.byteLength;
        if (summe > maxBytes) return void antwort.destroy(new Error("zu groß"));
        teile.push(teil);
      });
      antwort.on("end", () => {
        // 204 und 205 dürfen keinen Körper tragen, sonst wirft `Response` hier außerhalb des Promise.
        const leer = status === 204 || status === 205;
        try {
          fertig(new Response(leer ? null : Buffer.concat(teile), { status }));
        } catch (fehler) {
          scheitert(fehler);
        }
      });
    });
    verbindung.on("error", scheitert);
    verbindung.end();
  });
}

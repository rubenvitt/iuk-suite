/**
 * DER ZUGANG ZUM TECHNISCHEN CHECK OHNE KONTO (IDA-490, Etappe 2). Zwei Stücke, beide signiert:
 *
 * 1. Der ÜBERGANG — ein kurzlebiges Token (`UEBERGANG_SEKUNDEN`), das das Lagerbuch nach dem Fahrzeug-QR
 *    ausstellt (`stelleUebergangAus`, herausgegeben NUR über `_lib/bereitstellung.ts`). Es trägt das
 *    Stammfahrzeug und die Herkunft (die Beschriftung der Lagerbuch-Karte) und gilt nur für den Übergang
 *    (`aud`), nicht als Sitzung.
 * 2. Die SITZUNG — ein host-gebundenes Cookie (`core/helferlink/sitzung.ts`), das `technik/uebergang` gegen
 *    ein gültiges Übergangs-Token setzt. Es bindet an GENAU EIN Stammfahrzeug; ein `?fahrzeug=` in der
 *    Adresse ändert daran nichts.
 *
 * Das Geheimnis: eigener Wert `FAHRZEUGE_TECHNIK_SITZUNG_SECRET`, sonst aus `AUTH_SECRET` abgeleitet (HMAC
 * mit eigenem Zweck je Stück, wie `verpflegung/_lib/helfer.ts#helferGeheimnis`). Im Thunk gelesen, nie auf
 * Modulebene (`next build` wertet Modulebene ohne Secrets aus). Kein `"use client"` (Falle 6).
 */
import { createHmac } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { devLoginEnabled } from "@/core/auth/devLogin";
import { helferCookieAttribute, pruefeHelferSitzung, stelleHelferSitzungAus } from "@/core/helferlink/sitzung";

/** Host-gebunden, nur dieses Modul liest ihn. */
export const TECHNIK_COOKIE = "fahrzeuge_technik";
/** So lange gilt die Sitzung am Fahrzeug; danach den QR-Code erneut scannen. */
export const SITZUNG_SEKUNDEN = 2 * 3600;
/** So lange gilt das Übergangs-Token aus dem Lagerbuch. */
export const UEBERGANG_SEKUNDEN = 120;

const ZWECK_UEBERGANG = "fahrzeuge:technik-uebergang";
const ZWECK_SITZUNG = "fahrzeuge:technik-sitzung";
/** Höchstlänge der Herkunft (Beschriftung der Lagerbuch-Karte). */
export const QUELLE_MAX = 120;
const ID_MUSTER = /^[A-Za-z0-9_-]{1,64}$/;

type EnvLike = Record<string, string | undefined>;

/** Das Geheimnis für einen Zweck. Wirft, wenn weder der eigene Wert noch `AUTH_SECRET` gesetzt ist (außer im Dev-Login). */
export function technikGeheimnis(zweck: "uebergang" | "sitzung", env: EnvLike = process.env): string {
  const label = zweck === "uebergang" ? ZWECK_UEBERGANG : ZWECK_SITZUNG;
  const eigen = env.FAHRZEUGE_TECHNIK_SITZUNG_SECRET?.trim();
  const basis = eigen || env.AUTH_SECRET?.trim() || (devLoginEnabled() ? "dev-only-insecure-secret-not-for-production" : "");
  if (!basis) throw new Error("Weder FAHRZEUGE_TECHNIK_SITZUNG_SECRET noch AUTH_SECRET ist gesetzt.");
  return createHmac("sha256", basis).update(label).digest("base64url");
}

const schluessel = (g: string) => new TextEncoder().encode(g);

export interface Uebergang {
  stammId: string;
  /** Woher die Person kommt (Beschriftung der Lagerbuch-Karte); landet als `quelle_id` am Check. */
  quelle: string;
  /** Was die Karte darf: `melden` nur Mängel melden, `check` (Vorgabe) auch prüfen und sperren. */
  umfang?: Umfang;
  /** Die Lagerbuch-Einheit, von der es herging — für den Weg zurück; `null` = unbekannt. */
  einheit?: string | null;
  /** Die Lagerbuch-Karte, mit der es herüberging: gesperrt beendet sie die Sitzung. `null` = Lagerbuch-Konto. */
  karte?: string | null;
  /** Bis wann der Zugang im Lagerbuch gilt (Unix-Sekunden), nur für die Kopfzeile; `null` = Konto oder unbekannt. */
  bis?: number | null;
}

export const UMFAENGE = ["check", "melden"] as const;
export type Umfang = (typeof UMFAENGE)[number];
const umfangAus = (w: unknown): Umfang => (w === undefined || w === "check" ? "check" : "melden");
const bisAus = (b: unknown): number | null => (typeof b === "number" && Number.isSafeInteger(b) && b > 0 && b < 1e11 ? b : null);
const einheitAus = (e: unknown): string | null => (typeof e === "string" && ID_MUSTER.test(e) ? e : null);

/** Stellt das Übergangs-Token aus. Nur `_lib/bereitstellung.ts` gibt das an andere Module weiter. */
export async function stelleUebergangAus(u: Uebergang, jetzt = Date.now()): Promise<string> {
  if (!ID_MUSTER.test(u.stammId)) throw new Error("Ungültige Fahrzeugkennung.");
  return new SignJWT({ s: u.stammId, q: u.quelle.trim().slice(0, QUELLE_MAX), w: u.umfang ?? "check", ...(u.einheit ? { e: u.einheit } : {}), ...(u.karte ? { k: u.karte } : {}), ...(u.bis ? { b: u.bis } : {}) })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(ZWECK_UEBERGANG)
    .setIssuedAt(Math.floor(jetzt / 1000))
    .setExpirationTime(Math.floor(jetzt / 1000) + UEBERGANG_SEKUNDEN)
    .sign(schluessel(technikGeheimnis("uebergang")));
}

/** Prüft ein Übergangs-Token. Wirft nie: der Wert ist Nutzereingabe. */
export async function pruefeUebergang(wert: string | null | undefined, jetzt = Date.now()): Promise<Required<Uebergang> | null> {
  if (!wert || wert.length > 2048) return null;
  try {
    const { payload } = await jwtVerify(wert, schluessel(technikGeheimnis("uebergang")), {
      algorithms: ["HS256"], audience: ZWECK_UEBERGANG, currentDate: new Date(jetzt),
    });
    const { s, q, w, e, k, b } = payload as { s?: unknown; q?: unknown; w?: unknown; e?: unknown; k?: unknown; b?: unknown };
    if (typeof s !== "string" || !ID_MUSTER.test(s)) return null;
    return { stammId: s, quelle: typeof q === "string" ? q.slice(0, QUELLE_MAX) : "", umfang: umfangAus(w), einheit: einheitAus(e), karte: typeof k === "string" && k !== "" ? k : null, bis: bisAus(b) };
  } catch {
    return null;
  }
}

/*
 * Die Sitzung trägt in `tokenId` Fahrzeug, Herkunft, Umfang, Einheit, Karte und das Ende des Lagerbuch-Zugangs:
 * `<stammId>:<Herkunft, URI-kodiert>:<Umfang>:<Einheit oder leer>:<Karte, URI-kodiert, oder leer>:<bis oder leer>`. Kein Teil enthält einen Doppelpunkt. Eine
 * Sitzung ohne die letzten Teile stammt aus der Zeit davor und gilt als `check` ohne Karte, höchstens zwei Stunden.
 */
const alsTokenId = (u: Uebergang) => [u.stammId, encodeURIComponent(u.quelle), u.umfang ?? "check", u.einheit ?? "", encodeURIComponent(u.karte ?? ""), u.bis ?? ""].join(":");

export async function stelleSitzungAus(u: Uebergang): Promise<string> {
  return stelleHelferSitzungAus(technikGeheimnis("sitzung"), alsTokenId(u), SITZUNG_SEKUNDEN);
}

export interface TechnikSitzung extends Required<Uebergang> {
  laeuftAb: Date;
}

/** Die Sitzung hinter dem Cookie; `null` bei fehlendem, falschem oder abgelaufenem Wert. Wirft nie. */
export async function leseSitzung(wert: string | null | undefined): Promise<TechnikSitzung | null> {
  if (!wert) return null;
  let geheimnis: string;
  try { geheimnis = technikGeheimnis("sitzung"); } catch { return null; }
  const s = await pruefeHelferSitzung(geheimnis, wert);
  if (!s) return null;
  const [stammId, roheQuelle = "", umfang, einheit, roheKarte = "", bis = ""] = s.tokenId.split(":");
  if (!ID_MUSTER.test(stammId)) return null;
  let karte: string | null;
  try { karte = decodeURIComponent(roheKarte) || null; } catch { return null; }
  let quelle = "";
  try { quelle = decodeURIComponent(roheQuelle); } catch { quelle = ""; }
  return { stammId, quelle: quelle.slice(0, QUELLE_MAX), umfang: umfangAus(umfang), einheit: einheitAus(einheit), karte, bis: bisAus(Number(bis)), laeuftAb: s.laeuftAb };
}

export const sitzungCookieAttribute = (sekunden = SITZUNG_SEKUNDEN) => helferCookieAttribute(sekunden);

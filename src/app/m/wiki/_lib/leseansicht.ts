/**
 * DER RIEGEL DER LESEANSICHT `/o/<token>` — nur Server. Der Token IST der Zugang; es gibt keine Anmeldung.
 *
 * - Falsch geformt, unbekannt, abgeschaltet, abgelaufen: immer `null` und damit dieselbe neutrale 404-Seite, ohne
 *   Auskunft, ob es den Bereich gibt (`freigabeOeffnen`).
 * - Notbremse (`core/ratelimit`): eine Adresse mit zu vielen Fehlversuchen bekommt eine Weile für JEDEN Token
 *   `null` — auch für einen gültigen, sonst wäre die Sperre ein Orakel. Ein Token hat 144 Bit; die Bremse schützt
 *   Datenbank und Protokoll, nicht das Geheimnis.
 * - Aufrufe: je Seitenaufruf einer (`freigabeAufrufZaehlen`), dieselbe Adresse auf derselben Seite binnen einer
 *   Minute nur einmal (Neuladen zählt nicht). Dateien zählen nie.
 * - Layout und Seite rendern parallel und fragen beide: `freigabeAbruf` ist je Anfrage gecacht (React `cache`).
 *   `notFound()` rufen nur Layout und Seiten (Falle 23: das Layout liegt über jeder `loading.tsx`).
 */
import { cache } from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { clientIpAus, RateLimiter } from "@/core/ratelimit";
import { getDb, type WikiDb } from "../_db/client";
import { istWikiHost } from "./host";
import { WikiFehler, type Akteur, type BereichDTO, type SeitenKnoten } from "./typen";
import { ladeBereich } from "./seiten";
import type { Verweisziel } from "./verweise";
import { freigabeAufrufZaehlen, freigabeOeffnen, seiteNachSlug, seitenbaum, suchen, verweisziele } from "./vorgaenge";

export type FreigabeAkteur = Extract<Akteur, { art: "freigabe" }>;
export interface Freigabe { akteur: FreigabeAkteur; bereich: BereichDTO }

export const LESE_SCHRANKE = { fehlFensterMs: 10 * 60_000, fehlMax: 60, aufrufFensterMs: 60_000 } as const;

export interface LeseSchranken { fehlversuche: RateLimiter; aufrufe: RateLimiter }

export function neueLeseSchranken(now?: () => number): LeseSchranken {
  return {
    fehlversuche: new RateLimiter({ windowMs: LESE_SCHRANKE.fehlFensterMs, max: LESE_SCHRANKE.fehlMax, now }),
    aufrufe: new RateLimiter({ windowMs: LESE_SCHRANKE.aufrufFensterMs, max: 1, now }),
  };
}
const SCHRANKEN = neueLeseSchranken();

/** Rein (ohne Next): der Bereich hinter dem Token oder `null`, mit Notbremse je Absender. */
export function pruefeFreigabe(db: WikiDb, token: string, absender: string, jetzt: number, s: LeseSchranken): Freigabe | null {
  if (s.fehlversuche.istGesperrt(absender)) return null;
  const f = freigabeOeffnen(db, token, jetzt);
  if (!f) s.fehlversuche.check(absender);
  return f;
}

/** Rein: zählt einen Seitenaufruf, außer dieselbe Adresse hat dieselbe Seite eben schon geöffnet. */
export function zaehleSeitenaufruf(db: WikiDb, f: Freigabe, absender: string, seite: string, jetzt: number, s: LeseSchranken): void {
  if (s.aufrufe.check(`${absender}|${f.bereich.id}|${seite}`)) freigabeAufrufZaehlen(db, f.akteur, jetzt);
}

export const freigabeAbruf = cache(async (token: string): Promise<Freigabe | null> => {
  const kopf = await headers();
  if (!istWikiHost(kopf)) return null;
  return pruefeFreigabe(getDb(), token, clientIpAus(kopf), Date.now(), SCHRANKEN);
});

/** Für `o/[token]/layout.tsx` und jede Seite darunter: dieselbe Freigabe, sonst ein echtes 404. */
export async function freigabeOder404(token: string): Promise<Freigabe> {
  const f = await freigabeAbruf(token);
  if (!f) notFound();
  return f;
}

/** Zählt den Aufruf der Seite `seite` (Slug, `""` = Start), einmal je Anfrage. */
export const aufrufZaehlen = cache(async (token: string, seite: string): Promise<void> => {
  const f = await freigabeAbruf(token);
  if (!f) return;
  zaehleSeitenaufruf(getDb(), f, clientIpAus(await headers()), seite, Date.now(), SCHRANKEN);
});

// ---------------------------------------------------------------- Was die Seite zeigt

export interface LeseEintrag { slug: string; titel: string; tiefe: number }
export interface LeseSeite { slug: string; titel: string; inhalt: string; geaendertAm: number }
export interface LeseDaten {
  bereich: string;
  /** Die Seitenliste: ohne Suche alle Seiten in Baumordnung, mit Suche die Treffer. */
  liste: LeseEintrag[];
  seite: LeseSeite | null;
  suche: string;
  /** Heutiger und frühere Slugs des Bereichs, für Links `/b/<bereich>/…` im Text. */
  bereichSlugs: string[];
  /** Für `[[Titel]]`: die Seiten dieses Bereichs, `pfad` ist der Slug. Leer, wenn der Text keinen solchen Link hat. */
  ziele: Verweisziel[];
}

function flach(knoten: readonly SeitenKnoten[], tiefe = 0): LeseEintrag[] {
  return knoten.flatMap((k) => [{ slug: k.slug, titel: k.titel, tiefe }, ...flach(k.kinder, tiefe + 1)]);
}

/**
 * Rein: was die Leseansicht zeigt — nur über die Vorgänge mit dem Akteur der Freigabe, also nie mehr als dieser
 * eine Bereich. `seitenSlug` `null` = Start (die erste Seite, mit Suche der erste Treffer). `null` als Ergebnis:
 * diese Seite gibt es hier nicht (→ 404). Ohne Personenbezug: kein „geändert von“.
 */
export function ladeLeseansicht(db: WikiDb, f: Freigabe, seitenSlug: string | null, suche: string): LeseDaten | null {
  const q = suche.trim().slice(0, 200);
  const alle = flach(seitenbaum(db, f.akteur, f.bereich.id));
  const liste = q
    ? suchen(db, f.akteur, q, { bereichId: f.bereich.id, grenze: 50 }).map((t) => ({ slug: t.slug, titel: t.titel, tiefe: 0 }))
    : alle;
  const slug = seitenSlug ?? liste[0]?.slug ?? null;
  let seite: LeseSeite | null = null;
  if (slug !== null) {
    try {
      const s = seiteNachSlug(db, f.akteur, f.bereich.slug, slug).seite;
      seite = { slug: s.slug, titel: s.titel, inhalt: s.inhalt, geaendertAm: s.geaendertAm };
    } catch (e) {
      if (e instanceof WikiFehler && e.code === "nicht_gefunden") {
        if (seitenSlug !== null) return null;
      } else throw e;
    }
  }
  return {
    bereich: f.bereich.name, liste, seite, suche: q,
    bereichSlugs: [f.bereich.slug, ...(ladeBereich(db, f.bereich.id)?.alteSlugs ?? [])],
    ziele: seite?.inhalt.includes("[[") ? verweisziele(db, f.akteur, f.bereich.id, (_, slug) => slug) : [],
  };
}

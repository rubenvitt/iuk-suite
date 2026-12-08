import { ImageResponse } from "next/og";
import { SIGNAL, TINTE } from "@/core/favicon/zeichen";
import { SUITE_NAME } from "@/core/vorschau";
import type { Ergebnis } from "./auszaehlung";
import {
  ergebnisAnzeige, GLEICHSTAND_TITEL, zahlenZeile, type ErgebnisWahl, type ErgebnisZeileAnzeige,
} from "./ergebnisAnzeige";

/**
 * DAS ERGEBNISBILD (Spec Teil 1, „Ergebnis“): ein PNG zum Teilen, gezeichnet von `next/og` — Vorbild
 * `core/vorschau/bild.tsx`. `hoch` 1080 × 1350 für Messenger und Instagram, `quer` 1200 × 630 für
 * Linkvorschauen und Folien.
 *
 * FEST HELL wie das Vorschaubild: ein geteiltes Bild weiß nichts vom Farbschema der Person, die es ansieht.
 * Rot trägt nur die Fahne oben (Falle 3). Gewählte stehen in Tinte mit Plakette „Gewählt“, alle anderen
 * zurückgenommen grau — die Bedeutung trägt immer der Text, nie die Farbe allein.
 *
 * SCHRIFT: nur die mitgelieferte von `next/og` (Geist Regular), kein Abruf. Sie deckt Umlaute, ß und den
 * Gedankenstrich ab (`bild.test.tsx` lässt `fetch` scheitern und zeichnet trotzdem). Zeichen außerhalb ihres
 * Bestands (✓, Emoji) lädt `next/og` sonst nach — darum hier keine. Eine Schrift, ein Gewicht: Rang über
 * Größe und Farbe.
 *
 * SATORI: jedes `div` mit mehr als einem Kind braucht `display: flex`; Text darum als EIN Template-String.
 */
export type BildWahl = ErgebnisWahl;
export type Bildformat = "hoch" | "quer";

export const BILD_MASSE: Record<Bildformat, { width: number; height: number }> = {
  hoch: { width: 1080, height: 1350 },
  quer: { width: 1200, height: 630 },
};

/**
 * Nur Zeichen, die die mitgelieferte Schrift sicher hat: Latein mit Latin-1 und Latin Extended-A, dazu
 * Gedankenstriche, Anführungszeichen, Aufzählungspunkt, Auslassung und Euro. Alles andere (Emoji, ✓, fremde Schriften)
 * fällt weg — sonst lädt `next/og` eine Schrift aus dem Netz nach, und ein Emoji ohne Netz bricht das ganze
 * Bild (gemessen: HTTP 500 statt PNG). `bild.test.tsx` zeichnet den ganzen Bestand ohne Abruf.
 */
const ERLAUBT = /[\u0020-\u007e\u00a0-\u017f\u2013\u2014\u2018-\u201a\u201c-\u201e\u2022\u2026\u20ac]/u;
/** Im Bereich oben, aber nicht in der Schrift (gemessen mit `BILD_ZEICHEN_PROBE`). */
const FEHLT = /[\u00ad\u0114\u0115\u012c\u012d\u0138\u013f\u0140\u0149\u014e\u014f\u017f]/u;
const sicher = (z: string) => ERLAUBT.test(z) && !FEHLT.test(z);

/** Jedes Zeichen, das `bildText` stehen lässt — `bild.test.tsx` zeichnet sie alle ohne Abruf. */
export const BILD_ZEICHEN_PROBE = [
  ...Array.from({ length: 0x180 - 0x20 }, (_, i) => String.fromCharCode(0x20 + i)),
  ...Array.from({ length: 0x20ad - 0x2000 }, (_, i) => String.fromCharCode(0x2000 + i)),
].filter(sicher).join("");

export function bildText(text: string): string {
  return Array.from(text).filter(sicher).join("").replace(/\s+/g, " ").trim();
}

/** `?format=` → Format; alles Unbekannte ist Hochformat. */
export function bildformatAus(wert: string | null): Bildformat {
  return wert === "quer" ? "quer" : "hoch";
}

const PAPIER = "#fbfaf7";
const GRAU = "#5e625f";
const SPUR = "#e9e5dc";
const LINIE = "#ddd8ce";
const BALKEN = "#9a9e9b";
const NEIN = "#c9c3b7";
const BRAUN = "#7a4f12";

function spaltenZahl(format: Bildformat, zeilen: number): number {
  if (format === "hoch") return zeilen > 10 ? 2 : 1;
  return zeilen <= 4 ? 1 : zeilen <= 10 ? 2 : 3;
}

function titelGroesse(format: Bildformat, titel: string): number {
  const basis = format === "hoch" ? 64 : 44;
  if (titel.length > 70) return Math.round(basis * 0.7);
  if (titel.length > 40) return Math.round(basis * 0.82);
  return basis;
}

function Plakette({ text, gefuellt, groesse }: { text: string; gefuellt: boolean; groesse: number }) {
  return (
    <div
      style={{
        display: "flex",
        padding: `${Math.round(groesse * 0.18)}px ${Math.round(groesse * 0.45)}px`,
        borderRadius: 999,
        fontSize: groesse * 0.62,
        letterSpacing: 1,
        background: gefuellt ? TINTE : "transparent",
        color: gefuellt ? "#ffffff" : BRAUN,
        border: gefuellt ? `2px solid ${TINTE}` : `2px solid ${BRAUN}`,
      }}
    >
      {text}
    </div>
  );
}

function Zeile({ z, art, hoehe }: { z: ErgebnisZeileAnzeige; art: ErgebnisWahl["art"]; hoehe: number }) {
  const name = Math.max(16, Math.min(40, Math.round(hoehe * 0.34)));
  const balken = Math.max(8, Math.min(22, Math.round(hoehe * 0.17)));
  const fuell = z.gewaehlt ? TINTE : BALKEN;
  return (
    <div style={{ display: "flex", flexDirection: "column", height: hoehe, justifyContent: "center", gap: Math.round(hoehe * 0.08) }}>
      <div style={{ display: "flex", alignItems: "center", gap: Math.round(name * 0.4) }}>
        <div style={{ display: "flex", fontSize: name, color: z.gewaehlt ? TINTE : "#3a3f44", lineHeight: 1.1 }}>{z.name}</div>
        {z.zusatz ? <div style={{ display: "flex", fontSize: name * 0.62, color: GRAU }}>{z.zusatz}</div> : null}
        {z.gewaehlt ? <Plakette text="Gewählt" gefuellt groesse={name} /> : null}
        {z.stichwahl ? <Plakette text="Stichwahl" gefuellt={false} groesse={name} /> : null}
        <div style={{ display: "flex", flex: 1 }} />
        <div style={{ display: "flex", fontSize: name * 0.72, color: z.gewaehlt ? TINTE : GRAU }}>{z.zahlText}</div>
      </div>
      <div style={{ display: "flex", height: balken, borderRadius: balken, background: SPUR, overflow: "hidden" }}>
        <div style={{ display: "flex", width: `${z.anteil * 100}%`, background: fuell }} />
        {art === "einzeln" ? (
          <div style={{ display: "flex", width: `${z.anteilNein * 100}%`, background: NEIN }} />
        ) : null}
      </div>
    </div>
  );
}

export async function zeichneErgebnisbild(wahl: BildWahl, ergebnis: Ergebnis, format: Bildformat): Promise<Response> {
  const a = ergebnisAnzeige(
    {
      ...wahl,
      titel: bildText(wahl.titel) || "Wahl",
      kandidaten: wahl.kandidaten.map((k) => ({ ...k, name: bildText(k.name) || "—", zusatz: k.zusatz ? bildText(k.zusatz) || null : null })),
    },
    ergebnis,
  );
  const { width, height } = BILD_MASSE[format];
  const hoch = format === "hoch";
  const rand = hoch ? 80 : 56;
  const spalten = spaltenZahl(format, a.zeilen.length);
  const jeSpalte = Math.max(1, Math.ceil(a.zeilen.length / spalten));
  // Was über und unter den Zeilen steht, grob in px; der Rest gehört den Balken.
  const titel = titelGroesse(format, a.titel);
  const titelZeilen = Math.min(3, Math.ceil(a.titel.length / (hoch ? 26 : 42)));
  const oben = 14 + rand + (hoch ? 44 : 30) + titel * 1.15 * titelZeilen + (hoch ? 48 : 24);
  const unten = (hoch ? 150 : 84) + (a.gleichstand ? (hoch ? 84 : 52) : 0);
  const zeilenHoehe = Math.min(hoch ? 128 : 96, Math.floor((height - oben - unten) / jeSpalte));
  const gruppen = Array.from({ length: spalten }, (_, i) => a.zeilen.slice(i * jeSpalte, (i + 1) * jeSpalte));
  const klein = hoch ? 28 : 20;

  const bild = new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: PAPIER, color: TINTE }}>
        <div style={{ display: "flex", height: 14, background: SIGNAL }} />
        <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: `${rand}px ${rand}px ${Math.round(rand * 0.7)}px` }}>
          <div style={{ display: "flex", fontSize: hoch ? 26 : 18, letterSpacing: 4, color: GRAU }}>ERGEBNIS DER WAHL</div>
          <div style={{ display: "flex", fontSize: titel, lineHeight: 1.12, letterSpacing: -1, marginTop: hoch ? 18 : 10 }}>{a.titel}</div>
          {a.gleichstand ? (
            <div
              style={{
                display: "flex",
                marginTop: hoch ? 28 : 14,
                padding: hoch ? "14px 20px" : "8px 14px",
                borderLeft: `6px solid ${BRAUN}`,
                background: "#f3ece0",
                fontSize: hoch ? 30 : 20,
                color: BRAUN,
              }}
            >
              {GLEICHSTAND_TITEL}
            </div>
          ) : null}
          <div style={{ display: "flex", flex: 1, gap: hoch ? 48 : 36, marginTop: hoch ? 36 : 18, marginBottom: hoch ? 36 : 18, alignItems: "center" }}>
            {gruppen.map((g, i) => (
              <div key={i} style={{ display: "flex", flexDirection: "column", flex: 1 }}>
                {g.map((z) => <Zeile key={z.kandidatId} z={z} art={a.art} hoehe={zeilenHoehe} />)}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", height: 2, background: LINIE, marginBottom: hoch ? 24 : 14 }} />
          <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
            <div style={{ display: "flex", flex: 1, fontSize: klein, color: TINTE }}>{zahlenZeile(a)}</div>
            <div style={{ display: "flex", flexShrink: 0, fontSize: klein * 0.8, color: GRAU }}>{`${SUITE_NAME} · Abstimmen`}</div>
          </div>
        </div>
      </div>
    ),
    { width, height },
  );
  return bild;
}

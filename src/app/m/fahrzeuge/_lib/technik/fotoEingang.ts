/**
 * Die Fotos einer Sendung des technischen Checks (IDA-490): Feld `foto:<schlüssel>:<n>` je Mangel, `n` ab 0.
 * Erst werden alle auf Viren geprüft und neu gerechnet (ein Fund oder ein unlesbares Bild lehnt die Sendung ab, bevor etwas liegt), dann abgelegt;
 * scheitert danach die Transaktion, räumt `entferneFotos` sie wieder weg. Nur serverseitig.
 */
import { pruefeFoto } from "@/core/av/upload";
import { KEIN_PLATZ_FUER_FOTOS, platzFuerDateien } from "@/core/speicherplatz";
import { MAX_FOTOS_JE_SENDUNG } from "./grenzen";
import { datei } from "./zugriff";
import { legeFotoAb, MAX_FOTOS, rechneFotoNeu, type FotoArt } from "./fotos";

export interface FotoZiel {
  art: FotoArt;
  id: string;
  /** So viele Fotos meldet die Sendung für diesen Mangel. */
  anzahl: number;
}

export type FotoEingang = { ok: true; abgelegt: { art: FotoArt; id: string; nummer: number }[] } | { ok: false; schluessel: string; status: number; fehler: string };

export async function nimmFotos(formular: FormData, ziele: ReadonlyMap<string, FotoZiel>): Promise<FotoEingang> {
  const eingang: { schluessel: string; ziel: FotoZiel; d: File }[] = [];
  for (const [schluessel, ziel] of ziele) {
    for (let n = 0; n < Math.min(ziel.anzahl, MAX_FOTOS); n++) {
      const d = datei(formular.get(`foto:${schluessel}:${n}`));
      if (d) eingang.push({ schluessel, ziel, d });
    }
  }
  if (eingang.length > 0) {
    const { schluessel } = eingang[0];
    if (eingang.length > MAX_FOTOS_JE_SENDUNG) return { ok: false, schluessel, status: 400, fehler: `Höchstens ${MAX_FOTOS_JE_SENDUNG} Fotos auf einmal.` };
    if (!(await platzFuerDateien())) return { ok: false, schluessel, status: 507, fehler: KEIN_PLATZ_FUER_FOTOS };
  }
  const bereit: { art: FotoArt; id: string; nummer: number; jpeg: Buffer }[] = [];
  const nummern = new Map<string, number>();
  for (const { schluessel, ziel, d } of eingang) {
    const bytes = new Uint8Array(await d.arrayBuffer());
    const ablehnung = await pruefeFoto(bytes, "fahrzeuge");
    if (ablehnung) return { ok: false, schluessel, status: ablehnung.status, fehler: ablehnung.fehler };
    const jpeg = await rechneFotoNeu(bytes);
    if (!jpeg) return { ok: false, schluessel, status: 400, fehler: "Ein Foto ließ sich nicht lesen. Bitte ein anderes wählen." };
    const nummer = nummern.get(schluessel) ?? 0;
    nummern.set(schluessel, nummer + 1);
    bereit.push({ art: ziel.art, id: ziel.id, nummer, jpeg });
  }
  for (const b of bereit) await legeFotoAb(b.art, b.id, b.nummer, b.jpeg);
  return { ok: true, abgelegt: bereit.map(({ art, id, nummer }) => ({ art, id, nummer })) };
}

/** Wie viele Fotos tatsächlich ankamen, je Kennung. */
export function gezaehlt(abgelegt: readonly { id: string }[]): Map<string, number> {
  const z = new Map<string, number>();
  for (const a of abgelegt) z.set(a.id, (z.get(a.id) ?? 0) + 1);
  return z;
}

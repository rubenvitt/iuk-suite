/** Bausteine der Verwaltung (IDA-520) — ohne `"use client"` und ohne antd, für Server- und Client-Seiten (Falle 1, Falle 6). */
import Link from "next/link";
import type { Takt } from "../_lib/pruefplan";
import { standName, type FristStand } from "../_lib/fristen";
import { zahlwort } from "../_lib/geraeteFilter";
import type { GeraetZeile } from "../_lib/typen";
import { ArtZeichen, Chip, STUFE_FARBE } from "./teile";
import p from "./pult.module.css";

/** Welche Farbe ein Intervall hat: dunkler = seltener; ohne Monate grau. */
export const farbeVon = (monate: number | null): string => (monate === null ? "x" : monate >= 24 ? "24" : monate >= 12 ? "12" : monate >= 6 ? "6" : monate >= 3 ? "3" : "1");

/** Ein Block je Schritt, der seltenste oben. */
export function Stapel({ schritte }: { schritte: readonly (Takt & { id: string })[] }) {
  return (
    <span className={p.stapel} aria-hidden>
      {[...schritte].sort((a, b) => (b.monate ?? 0) - (a.monate ?? 0)).slice(0, 14).map((s) => <b key={s.id} data-takt={farbeVon(s.monate)} />)}
    </span>
  );
}

/** Der Termin, den man selbst macht und der jetzt ansteht. */
export const selbstDran = (g: Pick<GeraetZeile, "staende">): FristStand | null => {
  const l = g.staende.filter((f) => f.vorlage.wer === "intern" && f.stufe !== "ok");
  return l.find((f) => f.stufe === "ueberfaellig") ?? l[0] ?? null;
};

export const startText = (g: Pick<GeraetZeile, "kiste">, f: FristStand): string =>
  g.kiste ? "Durchzählen" : f.vorlage.anlass ? `${f.vorlage.name} prüfen` : "Wartung starten";

export const startHref = (id: string, f: FristStand, von: "uebersicht" | "geraete" | "akte"): string => `/g/${id}/pruefung?art=${f.vorlage.id}&von=${von}`;

/** Ein Gerät: was als Nächstes ansteht, und der Knopf dazu, wenn man es selbst macht. */
export function GeraetKachel({ g, href, von }: { g: GeraetZeile; href: string; von: "uebersicht" | "geraete" }) {
  const dran = selbstDran(g);
  const f = dran ?? g.naechste;
  const schritte = f ? g.schritte.filter((x) => f.schritte.includes(x.id)) : [];
  return (
    <div className={`${p.kachel} ${dran ? p.dran : ""}`} data-geraet={g.id}>
      <Link href={href} className={p.flaeche} aria-label={g.name} />
      <div className={p.oben}><ArtZeichen ikone={g.ikone} groesse={28} />{f && <Chip farbe={f.stufe === "ok" ? "grau" : STUFE_FARBE[f.stufe]}>{f.text}</Chip>}</div>
      <div className={p.mitte}>
        <div>
          <strong className={p.gross}>{g.name}</strong>
          {f && <span className={p.leise}>{f.umfang || standName(f)}</span>}
          {g.offeneMaengel > 0 && <span className={p.warnung}>{g.offeneMaengel} {zahlwort(g.offeneMaengel, "Mangel", "Mängel")} offen{g.zustand === "defekt" ? ", nicht einsatzbereit" : ""}</span>}
          {(g.unterwegs || g.imEinsatz) && <span className={p.leise}>{g.kiste ? "Unterwegs" : "Im Einsatz"}</span>}
        </div>
        {schritte.length > 0 && !g.kiste && <Stapel schritte={schritte} />}
      </div>
      {dran && <Link href={startHref(g.id, dran, von)} prefetch={false} className={`${p.los} ${dran.stufe === "ueberfaellig" ? "" : p.ruhig}`}>{startText(g, dran)}</Link>}
    </div>
  );
}

/** Geräte nach ihrem Ort, Fahrzeuge zuerst. */
export function nachOrt(geraete: readonly GeraetZeile[]): { ort: string; ortArt: "lager" | "fahrzeug"; geraete: GeraetZeile[] }[] {
  const orte = new Map<string, { ort: string; ortArt: "lager" | "fahrzeug"; geraete: GeraetZeile[] }>();
  for (const g of geraete) {
    const k = `${g.ortArt} ${g.ort}`;
    if (!orte.has(k)) orte.set(k, { ort: g.ort, ortArt: g.ortArt, geraete: [] });
    orte.get(k)!.geraete.push(g);
  }
  return [...orte.values()].sort((a, b) => a.ortArt.localeCompare(b.ortArt) || a.ort.localeCompare(b.ort, "de", { numeric: true }));
}

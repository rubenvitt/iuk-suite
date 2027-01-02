/**
 * IDA-538 — DAS FACHBLATT LESEN: alles, was die Seite eines Fahrzeugs, einer Tasche oder einer
 * Vorlage zeigt, als serialisierbare Daten für `_ui/fachblatt/`. Kein "use client" (Falle 6).
 *
 * DER BESTAND HÄNGT AM ARTIKEL UND AN DER EINHEIT, nicht am Fach. Liegt ein Artikel in mehreren
 * Fächern, vergleicht `da` deshalb mit `sollGesamt`; das ist dieselbe Rechnung wie „unter Soll" in
 * `fahrzeugUebersicht`.
 */
import { and, eq } from "drizzle-orm";
import { artikel, bzGeraete, fachplaene, fahrzeugTemplates, lagerorte, o2Flaschen, sollPositionen, templatePositionen } from "../../_db/schema";
import { mitKasten, type Kasten, type Umriss } from "../domain/grundriss";
import { fachSchluessel, laufwegFolge, type Seite } from "../domain/laufweg";
import { sollMaxNorm, sollText } from "../domain/sollBereich";
import type { Ziel } from "../fachpflege";
import { chargeText, type AmpelTon } from "../format";
import { istEntnahmebox } from "../konstanten";
import { wieVorlage } from "../schreibpfade/fachinhalt";
import { verwaltungDetailPfad } from "../verwaltungPfad";
import { fmtDatumZeit } from "../zeit";
import { bestandJeArtikelUndLagerort, type Leser } from "./bestand";
import { bzGeraeteUebersicht } from "./bz";
import { faecherVonPlan, umrissVon } from "./fachplaene";
import { amFahrzeug } from "../domain/taschen";
import { geraeteUebersicht } from "./geraete";
import { o2FlaschenUebersicht } from "./o2";
import { plombenFuerLagerort } from "./plomben";
import { fachVerfallFuerLagerort, verfallFuerLagerort } from "./verfall";
import { verfallSchwellen, verfallStatus } from "../domain/verfall";
import { planDerVorlage } from "./vorlagenPlan";

export type BlattFach = {
  name: string;
  /** IDA-540: die Tasche, zu der das Fach gehört (bei ihr selbst ihr Name); `umriss` nur an der Tasche. */
  tasche: string | null;
  umriss: Umriss | null;
  /** Liegt das Fach in einer Tasche, ist das sein Platz auf deren Umriss. */
  kasten: Kasten | null;
  /** Was hier zu tun ist („2 fehlen, 1 abgelaufen"), sonst `null`. */
  hinweis: string | null;
  anzahl: number;
  /** Nur an der Tasche: dasselbe über alle ihre Fächer. */
  ganz?: { anzahl: number; hinweis: string | null };
};
export type BlattPosition = {
  id: string; fach: string; artikelId: string; name: string; einheit: string;
  soll: number; sollMax: number | null; immerZaehlen: boolean;
  /** An einer Vorlage liegt nichts. */
  da: number | null;
  sollGesamt: number;
  /** In wie vielen Fächern der Artikel steht. */
  faecher: number;
  verfall: { monat: string; text: string; ton: AmpelTon } | null;
  /** Was die Vorlage hier will, wenn es davon abweicht („4"). */
  vorlage: string | null;
};
export type BlattGestrichen = { templatePositionId: string; fach: string; name: string; soll: string };
export type BlattDing = {
  art: "geraet" | "bz" | "flasche"; id: string; name: string; fach: string | null;
  nr: string | null; hinweis: { text: string; rot: boolean } | null; href: string;
};
export type BlattPlombe = { id: string; bezeichnung: string; fach: string | null; nummer: string | null; aktiv: boolean };
export type BlattVorrat = {
  artikel: { id: string; name: string }[];
  dinge: { art: BlattDing["art"]; id: string; name: string; nr: string | null; ort: string; hier: boolean; fach: string | null }[];
};
export type FachBlattDaten = {
  ziel: Ziel;
  name: string;
  /** Die Vorlage der Einheit, oder die Vorlage selbst. */
  vorlage: { id: string; name: string } | null;
  /** Nutzt außer diesem Ziel noch eine Einheit die Vorlage? */
  vorlageGeteilt: boolean;
  /** Wer dieselben Fächer hat: eine Änderung an ihnen gilt auch dort. */
  auchAuf: string[];
  umriss: Umriss;
  /** Ist die Einheit selbst eine Tasche? Dann bekommt sie deren Umrisse zur Wahl. */
  istTasche: boolean;
  faecher: BlattFach[];
  positionen: BlattPosition[];
  gestrichen: BlattGestrichen[];
  /** Fächer, deren Reihenfolge sich hier ändern lässt (an der Einheit nur ohne Zeile aus der Vorlage). */
  sortierbar: string[];
  dinge: BlattDing[];
  plomben: BlattPlombe[];
  vorrat: BlattVorrat;
  /** Geräte, die nur die Gerätewartung kennt, je Fach; nur lesend. */
  wartung: readonly { fach: string; namen: string[] }[];
};

/** Rot heißt hier abgelaufen; was erst bald abläuft, ist gelb. */
const verfallTon = (v: { abgelaufen: boolean; ampel: string }): AmpelTon => (v.abgelaufen ? "rot" : v.ampel === "gruen" ? "ok" : "gelb");
const k = fachSchluessel;

/** Jede Abweichung einer Einheit von ihrer Vorlage. Was nur an der Einheit liegt, zählt nicht. */
export type Abweichung = {
  templatePositionId: string; name: string; hier: string; vorlage: string;
  /** An der Einheit so gewollt; „Auf alle übertragen" lässt sie stehen. */
  bewusst: boolean;
};

export function abweichungen(db: Leser, einheitId: string): Abweichung[] {
  const e = db.select({ t: lagerorte.templateId }).from(lagerorte).where(eq(lagerorte.id, einheitId)).get();
  if (!e?.t) return [];
  const namen = new Map(db.select({ id: artikel.id, name: artikel.name }).from(artikel).all().map((a) => [a.id, a.name]));
  const zeilen = new Map(db.select().from(sollPositionen).where(eq(sollPositionen.fahrzeugId, einheitId)).all()
    .flatMap((z) => (z.templatePositionId ? [[z.templatePositionId, z] as const] : [])));
  return db.select().from(templatePositionen).where(eq(templatePositionen.templateId, e.t)).all()
    .sort((a, b) => a.fachLabel.localeCompare(b.fachLabel, "de", { numeric: true }) || a.sort - b.sort)
    .flatMap((tp) => {
      const z = zeilen.get(tp.id);
      const name = namen.get(tp.artikelId) ?? "–";
      const vorlage = sollText(tp.soll, tp.sollMax);
      if (!z || z.entfernt) return [{ templatePositionId: tp.id, name, hier: z ? "gestrichen" : "fehlt", vorlage, bewusst: !!z }];
      if (wieVorlage(z, tp)) return [];
      const hier = z.artikelId !== tp.artikelId ? namen.get(z.artikelId) ?? "–"
        : k(z.fachLabel) !== k(tp.fachLabel) ? `in ${z.fachLabel}`
          : sollText(z.soll, z.sollMax) !== vorlage ? sollText(z.soll, z.sollMax)
            : z.immerZaehlen ? "immer gezählt" : "nicht immer gezählt";
      const dort = z.artikelId !== tp.artikelId ? name
        : k(z.fachLabel) !== k(tp.fachLabel) ? tp.fachLabel
          : sollText(z.soll, z.sollMax) !== vorlage ? vorlage
            : tp.immerZaehlen ? "immer gezählt" : "nicht immer gezählt";
      return [{ templatePositionId: tp.id, name, hier, vorlage: dort, bewusst: z.ueberschrieben }];
    });
}

function dingeVon(db: Leser, jetzt: Date): (BlattDing & { lagerortId: string; ort: string })[] {
  const bzOrt = new Map(db.select({ id: bzGeraete.id, o: bzGeraete.lagerortId }).from(bzGeraete).all().map((b) => [b.id, b.o]));
  const o2 = new Map(db.select({ id: o2Flaschen.id, o: o2Flaschen.lagerortId, f: o2Flaschen.fachLabel }).from(o2Flaschen).all().map((f) => [f.id, f]));
  const geraete = geraeteUebersicht(db, jetzt).filter((g) => g.aktiv).map((g) => ({
    art: "geraet" as const, id: g.id, name: g.name, fach: g.fachLabel, nr: g.barcode, lagerortId: g.lagerortId, ort: g.lagerortName,
    hinweis: g.chip && g.chip.ton !== "ok" && g.chip.ton !== "grau" ? { text: g.chip.text, rot: g.chip.ton === "rot" } : null,
    href: verwaltungDetailPfad("geraete", g.id),
  }));
  const bz = bzGeraeteUebersicht(db, jetzt).filter((g) => g.aktiv).map((g) => ({
    art: "bz" as const, id: g.id, name: g.name, fach: g.fachLabel, nr: g.barcode, lagerortId: bzOrt.get(g.id) ?? "", ort: g.lagerortName,
    hinweis: g.faelligkeit.ueberfaellig || g.faelligkeit.nieGeprueft
      ? { text: g.faelligkeit.nieBestanden ? "Kontrolle nicht bestanden" : g.faelligkeit.nieGeprueft ? "noch nie kontrolliert" : "Kontrolle überfällig", rot: true }
      : g.beachtung.hinweis ? { text: g.beachtung.hinweis, rot: false } : null,
    href: verwaltungDetailPfad("bz", g.id),
  }));
  const flaschen = o2FlaschenUebersicht(db, { jetzt }).filter((f) => f.aktiv).map((f) => ({
    art: "flasche" as const, id: f.id, name: f.name, fach: o2.get(f.id)?.f ?? null, lagerortId: o2.get(f.id)?.o ?? "", ort: f.lagerortName,
    nr: f.letzterDruck === null ? null : `${f.letzterDruck} bar`,
    hinweis: f.verfallStatus?.abgelaufen ? { text: "abgelaufen", rot: true } : f.status?.wechseln ? { text: "Wechsel fällig", rot: true } : null,
    href: verwaltungDetailPfad("sauerstoff", f.id),
  }));
  return [...geraete, ...bz, ...flaschen].sort((a, b) => a.name.localeCompare(b.name, "de", { numeric: true }));
}

const mal = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`;

/** Was für jede Einheit gleich ist; die Übersicht liest es einmal statt je Karte. */
export type Geteilt = { bestand: ReturnType<typeof bestandJeArtikelUndLagerort>; dinge: ReturnType<typeof dingeVon> };
export const geteilt = (db: Leser, jetzt: Date): Geteilt => ({ bestand: bestandJeArtikelUndLagerort(db), dinge: dingeVon(db, jetzt) });

export function fachBlatt(
  db: Leser, ziel: Ziel, jetzt: Date = new Date(), wartung: FachBlattDaten["wartung"] = [], g?: Geteilt,
): FachBlattDaten | null {
  const einheit = ziel.art === "einheit"
    ? db.select().from(lagerorte).where(and(eq(lagerorte.id, ziel.id), eq(lagerorte.typ, "fahrzeug"))).get()
    : undefined;
  const vorlageId = ziel.art === "vorlage" ? ziel.id : einheit?.templateId ?? null;
  const v = vorlageId ? db.select().from(fahrzeugTemplates).where(eq(fahrzeugTemplates.id, vorlageId)).get() : undefined;
  if (ziel.art === "einheit" ? !einheit : !v) return null;

  const planId = einheit ? einheit.fachplanId : planDerVorlage(db, ziel.id);
  const plan = planId ? faecherVonPlan(db, planId) : [];
  const eigen = planId ? db.select({ e: fachplaene.einheitId }).from(fachplaene).where(eq(fachplaene.id, planId)).get()?.e ?? null : null;
  const auchAuf = planId && eigen === null
    ? db.select({ id: lagerorte.id, name: lagerorte.name }).from(lagerorte).where(eq(lagerorte.fachplanId, planId)).all()
      .filter((e) => e.id !== ziel.id).map((e) => e.name).sort((a, b) => a.localeCompare(b, "de", { numeric: true }))
    : [];

  const arts = new Map(db.select().from(artikel).all().map((a) => [a.id, a]));
  const tps = v ? db.select().from(templatePositionen).where(eq(templatePositionen.templateId, v.id)).all() : [];
  const tpJe = new Map(tps.map((t) => [t.id, t]));
  const zeilen = einheit ? db.select().from(sollPositionen).where(eq(sollPositionen.fahrzeugId, einheit.id)).all() : [];
  const aktiv = einheit
    ? zeilen.filter((z) => !z.entfernt)
    : tps.map((t) => ({ ...t, templatePositionId: null as string | null }));
  const bestand = einheit ? (g?.bestand ?? bestandJeArtikelUndLagerort(db)).get(einheit.id) : undefined;
  const verfall: ReturnType<typeof verfallFuerLagerort> = einheit ? verfallFuerLagerort(db, einheit.id, jetzt) : new Map();
  const jeFach = einheit ? fachVerfallFuerLagerort(db, einheit.id) : new Map<string, string>();
  const schwellen = verfallSchwellen();
  /** IDA-548: gewarnt wird an dem Fach mit dem Datum. Ist es keinem Fach zugeordnet, sagt die Zeile das. */
  const verfallIn = (p: { id: string; artikelId: string }): BlattPosition["verfall"] => {
    const ort = verfall.get(p.artikelId);
    if (!ort) return null;
    const faecher = aktiv.filter((x) => x.artikelId === p.artikelId);
    if (faecher.length === 1) return { monat: ort.verfall, text: ort.text, ton: verfallTon(ort) };
    if (!faecher.some((x) => jeFach.get(x.id) === ort.verfall)) {
      return { monat: ort.verfall, text: `${ort.text}, Fach nicht erfasst`, ton: verfallTon(ort) };
    }
    const monat = jeFach.get(p.id);
    if (!monat) return null;
    const status = verfallStatus(monat, schwellen, jetzt);
    return { monat, text: chargeText(status, monat), ton: verfallTon(status) };
  };
  const gesamt = new Map<string, { soll: number; n: number }>();
  for (const p of aktiv) {
    const g = gesamt.get(p.artikelId) ?? { soll: 0, n: 0 };
    gesamt.set(p.artikelId, { soll: g.soll + p.soll, n: g.n + 1 });
  }

  const alleDinge = einheit ? g?.dinge ?? dingeVon(db, jetzt) : [];
  const dinge = alleDinge.filter((d) => d.lagerortId === ziel.id);
  const plomben = einheit ? plombenFuerLagerort(db, einheit.id, { nurAktive: false }).map((p) => ({
    id: p.id, bezeichnung: p.bezeichnung, fach: p.fachLabel, aktiv: p.aktiv,
    nummer: p.nummer === null ? null : p.gesetztAt ? `${p.nummer}, gesetzt ${fmtDatumZeit(p.gesetztAt)}` : p.nummer,
  })) : [];

  const positionen: BlattPosition[] = aktiv.map((p) => {
    const tp = p.templatePositionId ? tpJe.get(p.templatePositionId) : undefined;
    const sollMax = sollMaxNorm(p.soll, p.sollMax);
    const anders = tp && !wieVorlage(p, tp);
    return {
      id: p.id, fach: p.fachLabel, artikelId: p.artikelId, name: arts.get(p.artikelId)?.name ?? "–",
      einheit: arts.get(p.artikelId)?.einheit ?? "", soll: p.soll, sollMax, immerZaehlen: p.immerZaehlen,
      da: einheit ? bestand?.get(p.artikelId) ?? 0 : null,
      sollGesamt: gesamt.get(p.artikelId)!.soll, faecher: gesamt.get(p.artikelId)!.n,
      verfall: verfallIn(p),
      vorlage: !anders ? null
        : k(p.fachLabel) !== k(tp.fachLabel) ? `in ${tp.fachLabel}`
          : sollText(p.soll, sollMax) !== sollText(tp.soll, tp.sollMax) ? sollText(tp.soll, tp.sollMax)
            : p.artikelId !== tp.artikelId ? arts.get(tp.artikelId)?.name ?? "–" : tp.immerZaehlen ? "immer zählen" : "nicht immer zählen",
      sort: p.sort,
    };
  }).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, "de")).map(({ sort: _sort, ...p }) => p);

  const verbunden = new Map(zeilen.flatMap((z) => (z.templatePositionId ? [[z.templatePositionId, z] as const] : [])));
  const gestrichen: BlattGestrichen[] = einheit ? tps.filter((t) => { const z = verbunden.get(t.id); return !z || z.entfernt; })
    .map((t) => ({
      templatePositionId: t.id, fach: verbunden.get(t.id)?.fachLabel ?? t.fachLabel,
      name: arts.get(t.artikelId)?.name ?? "–", soll: sollText(t.soll, t.sollMax),
    })) : [];

  // Die Fächer des Plans im Laufweg, dahinter Namen, die nur der Inhalt kennt (Altdaten).
  const namen = new Map<string, string>(plan.map((f) => [k(f.name), f.name]));
  const weitere = [
    ...positionen.map((p) => p.fach), ...dinge.map((d) => d.fach), ...plomben.filter((p) => p.aktiv).map((p) => p.fach),
    ...gestrichen.map((g) => g.fach),
  ].filter((f): f is string => f !== null && f.trim() !== "");
  const lagen = new Map(plan.map((f) => [k(f.name), f]));
  const nurInhalt = [...new Map(weitere.filter((f) => !namen.has(k(f))).map((f) => [k(f), f])).values()].sort(laufwegFolge(lagen));
  const kaesten = new Map([...plan.filter((f) => !amFahrzeug(f)), ...mitKasten([
    ...plan.filter(amFahrzeug),
    ...nurInhalt.map((name, i) => ({ name, seite: "innen" as Seite, reihenfolge: 900 + i, schritt: 9000 + i, kasten: null })),
  ])].map((f) => [k(f.name), f.kasten]));

  const inhaltVon = (namen: readonly string[]) => {
    const hier = new Set(namen.map(k));
    const im = positionen.filter((p) => hier.has(k(p.fach)));
    const gDinge = dinge.filter((d) => d.fach !== null && hier.has(k(d.fach)));
    const fehlt = im.filter((p) => p.da !== null && p.da < p.sollGesamt).length;
    const ab = im.filter((p) => p.verfall?.ton === "rot").length;
    const ger = gDinge.filter((d) => d.hinweis?.rot).length;
    return {
      anzahl: im.length + gDinge.length,
      hinweis: [
        fehlt ? mal(fehlt, "fehlt", "fehlen") : "", ab ? `${ab} abgelaufen` : "", ger ? mal(ger, "Gerät fällig", "Geräte fällig") : "",
      ].filter(Boolean).join(", ") || null,
    };
  };
  const faecher = [...plan.map((f) => f.name), ...nurInhalt].map((name): BlattFach => {
    const f = lagen.get(k(name));
    return {
      name, tasche: f?.tasche ?? null, umriss: f?.umriss ?? null, kasten: kaesten.get(k(name)) ?? null, ...inhaltVon([name]),
      ...(f?.umriss ? { ganz: inhaltVon(plan.filter((x) => x.tasche === f.name).map((x) => x.name)) } : {}),
    };
  });

  const arten = einheit ? [einheit.einheitenart]
    : db.select({ art: lagerorte.einheitenart }).from(lagerorte).where(eq(lagerorte.templateId, v!.id)).all().map((e) => e.art);
  const ausVorlage = new Set(einheit ? aktiv.filter((p) => p.templatePositionId).map((p) => k(p.fachLabel)) : []);
  return {
    ziel, name: einheit?.name ?? v!.name, vorlage: v ? { id: v.id, name: v.name } : null,
    vorlageGeteilt: v !== undefined && db.select({ id: lagerorte.id }).from(lagerorte).where(eq(lagerorte.templateId, v.id)).all().some((e) => e.id !== ziel.id),
    auchAuf, umriss: planId ? umrissVon(db, planId) : einheit?.einheitenart === "tasche" ? "ohne" : "lang",
    istTasche: arten.length > 0 && arten.every((a) => a === "tasche"),
    faecher, positionen, gestrichen,
    sortierbar: faecher.map((f) => f.name).filter((f) => !ausVorlage.has(k(f))),
    dinge: dinge.map(({ lagerortId: _l, ort: _o, ...d }) => d),
    plomben,
    vorrat: {
      artikel: [...arts.values()].filter((a) => a.aktiv).map((a) => ({ id: a.id, name: a.name })).sort((a, b) => a.name.localeCompare(b.name, "de", { numeric: true })),
      dinge: alleDinge.filter((d) => !istEntnahmebox(d.lagerortId)).map((d) => ({
        art: d.art, id: d.id, name: d.name, nr: d.art === "flasche" ? null : d.nr, ort: d.ort, hier: d.lagerortId === ziel.id,
        fach: d.lagerortId === ziel.id ? d.fach : null,
      })),
    },
    wartung,
  };
}

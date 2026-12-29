"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Result, Select } from "antd";
import { EntwurfHinweis } from "@/core/entwurf/EntwurfHinweis";
import { useEntwurf } from "@/core/entwurf/useEntwurf";
import { randomId } from "@/core/zufallsId";
import { KM_NIEDRIGER, kmHinweisFuer, pruefeCheckEingabe, type CheckFehler } from "../../_lib/technik/checkRegeln";
import { BEGRUENDUNG_MAX, BEMERKUNG_MAX, BESCHREIBUNG_MAX, NAME_MAX, STELLE_MAX } from "../../_lib/technik/grenzen";
import {
  EINSCHAETZUNGEN, FUELLSTUFE_WORT, FUELLSTUFEN, MELDUNG_STATUS_WORT,
  type BekannteMeldung, type CheckEingabe, type CheckKontext, type Einschaetzung, type Ergebnis, type Fuellstufe, type MangelEintrag,
} from "../../_lib/technik/typen";
import { EinsatzChip, zeitText } from "../technik/teile";
import { FotoWahl, verkleinere } from "./Fotos";
import s from "./check.module.css";

/** Die Wörter der vier Ergebnisse auf dem Knopf. */
const ERGEBNIS_KNOPF: Record<Ergebnis, string> = { ok: "In Ordnung", mangel: "Mangel", fehlt: "Nicht vorhanden", nicht_geprueft: "Nicht geprüft" };
const ERGEBNIS_REIHE: Ergebnis[] = ["ok", "mangel", "fehlt", "nicht_geprueft"];
/** Die Farbe eines gewählten Knopfs: grün in Ordnung, gelb ein Mangel, sonst Tinte — nie Rot (Falle 3). */
const ERGEBNIS_TON: Record<Ergebnis, Ton> = { ok: "ok", mangel: "gelb", fehlt: "tinte", nicht_geprueft: "tinte" };
type Ton = "ok" | "gelb" | "tinte";
const EINSCHAETZUNG_KNOPF: Record<Einschaetzung, string> = { einsatzbereit: "Einsatzbereit", unklar: "Unklar", nicht_einsatzbereit: "Nicht einsatzbereit" };
const EINSCHAETZUNG_TON: Record<Einschaetzung, Ton> = { einsatzbereit: "ok", unklar: "gelb", nicht_einsatzbereit: "gelb" };

/**
 * Eine Wahl aus wenigen Knöpfen, wie im Check des Lagerbuchs: große Flächen im Raster, die gewählte gefüllt.
 * Eigenes Markup statt antd, damit Bediendichte und Farben die des Helfer-Wegs sind (Falle 5).
 */
function Wahl<T extends string>({ name, wert, optionen, onWahl, spalten }: {
  name: string; wert: T | null; spalten: 1 | 2 | 4;
  optionen: { wert: T; text: string; ton?: Ton }[]; onWahl: (w: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={name} className={s.wahl} data-spalten={spalten}>
      {optionen.map((o) => (
        <button
          key={o.wert} type="button" role="radio" aria-checked={wert === o.wert} className={s.wahlKnopf}
          data-ton={o.ton ?? "tinte"} onClick={() => onWahl(o.wert)}
        >
          {o.text}
        </button>
      ))}
    </div>
  );
}

/** Ein Mangel im Formular. `art: null` = noch nicht gewählt (nur, wenn es bekannte Meldungen gibt). */
interface MangelEntwurf {
  schluessel: string;
  art: "neu" | "bekannt" | null;
  meldungId: string | null;
  beobachtung: string;
  beschreibung: string;
  schadensstelle: string;
  einschaetzung: Einschaetzung | null;
  /** „Mangel melden und Fahrzeug sperren“: der eigene Vorgang und, sobald bestätigt, die Meldung. */
  sperre: { vorgangId: string; meldungId: string | null } | null;
}

interface PunktStand {
  ergebnis?: Ergebnis;
  begruendung?: string;
  stufe?: Fuellstufe;
  maengel: MangelEntwurf[];
}

interface Stand {
  name: string;
  km: string;
  kmBestaetigt: number | null;
  bemerkung: string;
  punkte: Record<string, PunktStand>;
  frei: MangelEntwurf[];
}

type Antwort = { ok: true; checkId?: string; meldungId?: string } | { ok: false; fehler: string; feld?: string };

const leererMangel = (mitWahl: boolean): MangelEntwurf => ({
  schluessel: randomId().replace(/[^A-Za-z0-9_-]/g, ""), art: mitWahl ? null : "neu", meldungId: null, beobachtung: "", beschreibung: "",
  schadensstelle: "", einschaetzung: null, sperre: null,
});

/** Eine Antwort der Route oder ein Wurf (nicht angekommen: `useEntwurf` versucht es erneut). */
async function sendeAnRoute(url: string, daten: FormData): Promise<Antwort> {
  const r = await fetch(url, { method: "POST", body: daten });
  const a = (await r.json().catch(() => null)) as Antwort | null;
  if (!a || typeof a.ok !== "boolean") throw new Error(`Keine Antwort der Route (HTTP ${r.status})`);
  return a;
}

const kmZahl = (km: string): number | null => (/^\d{1,7}$/.test(km) ? Number(km) : null);
const kmText = (km: number): string => `${new Intl.NumberFormat("de-DE").format(km)} km`;

/**
 * Der technische Check am Telefon (IDA-490, Etappe 2). Jeder sichtbare Punkt braucht ein Ergebnis; ein Mangel
 * ist „Bereits gemeldet“ (Ergänzung an einer offenen Meldung) oder „Neuer Mangel“. Der Stand liegt auf
 * dem Gerät (`useEntwurf`, Sendungs-ID = Vorgang), Fotos nicht. Client-Insel mit serialisierbaren Props.
 */
export function TechnikCheck({ kontext, name: namensVorschlag, fahrzeuge, angemeldet }: {
  kontext: CheckKontext;
  name: string;
  /** Angemeldet: die Fahrzeuge zum Wechseln; mit Sitzung aus dem Übergang `null`. */
  fahrzeuge: { id: string; titel: string }[] | null;
  angemeldet: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState(namensVorschlag);
  const [km, setKm] = useState("");
  const [kmBestaetigt, setKmBestaetigt] = useState<number | null>(null);
  const [bemerkung, setBemerkung] = useState("");
  const [punkte, setPunkte] = useState<Record<string, PunktStand>>({});
  const [frei, setFrei] = useState<MangelEntwurf[]>([]);
  const [fotos, setFotos] = useState<Record<string, File[]>>({});
  const [fehler, setFehler] = useState<CheckFehler | null>(null);
  const [offen, setOffen] = useState<string | null>(null);
  const [sperrt, setSperrt] = useState<string | null>(null);
  const [fertig, setFertig] = useState(false);
  const fotosRef = useRef(fotos);
  useLayoutEffect(() => { fotosRef.current = fotos; });

  const alleMaengel = [...Object.values(punkte).flatMap((p) => p.maengel), ...frei];
  const eigeneSperren = new Set(alleMaengel.flatMap((m) => (m.sperre?.meldungId ? [m.sperre.meldungId] : [])));
  /** Bekannte Mängel ohne die, die dieser Check selbst gesperrt hat. */
  const bekannt = kontext.bekannt.filter((b) => !eigeneSperren.has(b.id));
  const punktSchluessel = new Set(kontext.vorlage.flatMap((k) => k.punkte.map((p) => p.schluessel)));
  const kategorieSchluessel = new Set(kontext.vorlage.map((k) => k.schluessel));
  const amPunkt = (p: string) => bekannt.filter((b) => b.punkt === p && punktSchluessel.has(p));
  const anKategorie = (k: string) => bekannt.filter((b) => b.kategorie === k && !(b.punkt && punktSchluessel.has(b.punkt)));
  const oben = bekannt.filter((b) => !(b.punkt && punktSchluessel.has(b.punkt)) && !(b.kategorie && kategorieSchluessel.has(b.kategorie)));

  function alsEintrag(m: MangelEntwurf, anzahl: number): MangelEintrag | null {
    if (m.sperre?.meldungId) return { art: "gesperrt", schluessel: m.schluessel, meldungId: m.sperre.meldungId };
    if (m.art === "bekannt") return { art: "bekannt", schluessel: m.schluessel, meldungId: m.meldungId ?? "", beobachtung: m.beobachtung, fotos: anzahl };
    if (m.art === "neu" && m.einschaetzung) {
      return { art: "neu", schluessel: m.schluessel, beschreibung: m.beschreibung, schadensstelle: m.schadensstelle, einschaetzung: m.einschaetzung, fotos: anzahl };
    }
    return null;
  }

  /** Die Sendung ohne Vorgang; `fotos` zählt, was gerade am Formular hängt. */
  function baueEingabe(): Omit<CheckEingabe, "vorgangId"> {
    const n = (m: MangelEntwurf) => fotosRef.current[m.schluessel]?.length ?? 0;
    return {
      stammId: kontext.stammId, name: name.trim(), km: kontext.anhaenger ? null : kmZahl(km),
      kmNiedrigerBestaetigt: kmBestaetigt !== null && kmBestaetigt === kmZahl(km), bemerkung,
      punkte: kontext.vorlage.flatMap((k) => k.punkte.flatMap((v) => {
        const p = punkte[v.schluessel];
        if (!p?.ergebnis) return [];
        return [{
          punkt: v.schluessel, ergebnis: p.ergebnis,
          ...(p.ergebnis === "nicht_geprueft" ? { begruendung: p.begruendung ?? "" } : {}),
          ...(v.stufe && p.stufe ? { stufe: p.stufe } : {}),
          maengel: p.ergebnis === "mangel" ? p.maengel.flatMap((m) => { const e = alsEintrag(m, n(m)); return e ? [e] : []; }) : [],
        }];
      })),
      frei: frei.flatMap((m) => { const e = alsEintrag(m, n(m)); return e ? [e] : []; }),
    };
  }

  const entwurf = useEntwurf<Stand, Omit<CheckEingabe, "vorgangId">, Antwort>({
    schluessel: `fahrzeuge:technik:${kontext.stammId}`,
    stand: { name, km, kmBestaetigt, bemerkung, punkte, frei },
    wiederherstellen: (w) => {
      setName(w.name || namensVorschlag); setKm(w.km ?? ""); setKmBestaetigt(w.kmBestaetigt ?? null); setBemerkung(w.bemerkung ?? "");
      // Punkte, die es an diesem Fahrzeug nicht mehr gibt, fallen weg.
      setPunkte(Object.fromEntries(Object.entries(w.punkte ?? {}).filter(([p]) => punktSchluessel.has(p))));
      setFrei(w.frei ?? []);
    },
    senden: async (eingabe, sendung) => {
      const daten = new FormData();
      const mitVorgang: CheckEingabe = { ...structuredClone(eingabe), vorgangId: sendung };
      // Fotos liegen nicht im Entwurf: nach dem Neuladen geht der Check ohne sie.
      for (const m of [...mitVorgang.punkte.flatMap((p) => p.maengel), ...mitVorgang.frei]) {
        if (m.art === "gesperrt") continue;
        const liste = fotosRef.current[m.schluessel] ?? [];
        m.fotos = liste.length;
        for (const [i, f] of liste.entries()) daten.set(`foto:${m.schluessel}:${i}`, await verkleinere(f), `foto-${i}.jpg`);
      }
      daten.set("daten", JSON.stringify(mitVorgang));
      return sendeAnRoute("/technik/senden", daten);
    },
    antwort: (a) => {
      if (!a.ok) { setFehler({ feld: a.feld ?? "senden", fehler: a.fehler }); return false; }
      setFertig(true);
      router.refresh();
      return true;
    },
  });
  const laeuft = entwurf.zustand === "sendet";

  const setPunkt = (p: string, patch: Partial<PunktStand>) =>
    setPunkte((alt) => ({ ...alt, [p]: { ...alt[p], ...patch, maengel: patch.maengel ?? alt[p]?.maengel ?? [] } }));
  const aendereMangel = (ort: string | null, schluessel: string, patch: Partial<MangelEntwurf>) => {
    const um = (liste: MangelEntwurf[]) => liste.map((m) => (m.schluessel === schluessel ? { ...m, ...patch } : m));
    if (ort === null) setFrei(um);
    else setPunkte((alt) => ({ ...alt, [ort]: { ...alt[ort], maengel: um(alt[ort]?.maengel ?? []) } }));
  };
  const entferneMangel = (ort: string | null, schluessel: string) => {
    const ohne = (liste: MangelEntwurf[]) => liste.filter((m) => m.schluessel !== schluessel);
    if (ort === null) setFrei(ohne);
    else setPunkte((alt) => ({ ...alt, [ort]: { ...alt[ort], maengel: ohne(alt[ort]?.maengel ?? []) } }));
    setFotos((alt) => Object.fromEntries(Object.entries(alt).filter(([k]) => k !== schluessel)));
  };
  const neuerMangel = (ort: string | null) => {
    const m = leererMangel(bekannt.length > 0);
    if (ort === null) setFrei((alt) => [...alt, m]);
    else setPunkte((alt) => ({ ...alt, [ort]: { ...alt[ort], ergebnis: "mangel", maengel: [...(alt[ort]?.maengel ?? []), m] } }));
  };

  const fehlerAn = (feld: string) => (fehler && (fehler.feld === feld || fehler.feld.startsWith(`${feld}.`))
    ? <div className={s.fehler} role="alert" data-rolle="fehler">{fehler.fehler}</div> : null);

  function vorpruefen(): CheckFehler | null {
    for (const m of alleMaengel) {
      const sichtbar = frei.includes(m) || Object.entries(punkte).some(([, p]) => p.ergebnis === "mangel" && p.maengel.includes(m));
      if (!sichtbar || m.sperre?.meldungId) continue;
      if (m.sperre) return { feld: `mangel.${m.schluessel}`, fehler: "Die Sperre ist noch nicht bestätigt. Tippe noch einmal auf „Mangel melden und Fahrzeug sperren“." };
      if (m.art === null) return { feld: `mangel.${m.schluessel}`, fehler: "Wähl „Bereits gemeldet“ oder „Neuer Mangel“." };
      if (m.art === "bekannt" && !m.meldungId) return { feld: `mangel.${m.schluessel}`, fehler: "Wähl die Meldung." };
      if (m.art === "neu" && !m.beschreibung.trim()) return { feld: `mangel.${m.schluessel}.beschreibung`, fehler: "Beschreibung fehlt." };
      if (m.art === "neu" && !m.einschaetzung) return { feld: `mangel.${m.schluessel}.einschaetzung`, fehler: "Wähl eine Einschätzung." };
    }
    return pruefeCheckEingabe(baueEingabe(), kontext);
  }

  function abschliessen() {
    if (laeuft) return;
    const f = vorpruefen();
    setFehler(f);
    if (f) {
      document.querySelector(`[data-feld="${CSS.escape(f.feld.split(".").slice(0, 2).join("."))}"]`)?.scrollIntoView({ block: "center" });
      return;
    }
    entwurf.sende(baueEingabe());
  }

  async function sperren(ort: string | null, m: MangelEntwurf) {
    if (sperrt) return;
    if (!name.trim()) { setFehler({ feld: "name", fehler: "Name fehlt." }); return; }
    if (!m.beschreibung.trim()) { setFehler({ feld: `mangel.${m.schluessel}.beschreibung`, fehler: "Beschreibung fehlt." }); return; }
    const vorgangId = m.sperre?.vorgangId ?? randomId();
    aendereMangel(ort, m.schluessel, { sperre: { vorgangId, meldungId: null } });
    setSperrt(m.schluessel);
    setFehler(null);
    try {
      const daten = new FormData();
      const liste = fotosRef.current[m.schluessel] ?? [];
      for (const [i, f] of liste.entries()) daten.set(`foto:m:${i}`, await verkleinere(f), `foto-${i}.jpg`);
      daten.set("daten", JSON.stringify({
        stammId: kontext.stammId, vorgangId, name: name.trim(), punkt: ort, beschreibung: m.beschreibung, schadensstelle: m.schadensstelle, fotos: liste.length,
      }));
      const a = await sendeAnRoute("/technik/sperren", daten);
      if (!a.ok) { setFehler({ feld: `mangel.${m.schluessel}`, fehler: a.fehler }); return; }
      aendereMangel(ort, m.schluessel, { sperre: { vorgangId, meldungId: a.meldungId ?? null }, art: "neu", einschaetzung: "nicht_einsatzbereit" });
      router.refresh();
    } catch {
      setFehler({ feld: `mangel.${m.schluessel}`, fehler: "Keine Verbindung. Bitte noch einmal tippen." });
    } finally {
      setSperrt(null);
    }
  }

  const bekanntPunkt = (b: BekannteMeldung) => (
    <li key={b.id} className={s.bekannt} data-rolle="bekannt" data-meldung={b.id}>
      <button type="button" className={s.bekanntKnopf} aria-expanded={offen === b.id} onClick={() => setOffen(offen === b.id ? null : b.id)}>
        <span><span className={s.bekanntKurz}>{b.kurz}</span> · {MELDUNG_STATUS_WORT[b.status]}</span>
      </button>
      {offen === b.id && (
        <div className={s.bekanntDetail} data-rolle="bekannt-detail">
          <span>{b.beschreibung}</span>
          {b.schadensstelle ? <span className={s.unter}>Schadensstelle: {b.schadensstelle}</span> : null}
          <span className={s.unter}>Gemeldet {zeitText(b.gemeldetAm)}{b.punktTitel ? ` · ${b.punktTitel}` : ""}</span>
          {b.fotos > 0 && (
            <div className={s.fotos}>
              {Array.from({ length: b.fotos }, (_, n) => (
                // eslint-disable-next-line @next/next/no-img-element -- Foto aus der eigenen Route, ohne Bildoptimierung
                <a key={n} href={`/technik/foto?m=${encodeURIComponent(b.id)}&n=${n}`} target="_blank" rel="noreferrer"><img src={`/technik/foto?m=${encodeURIComponent(b.id)}&n=${n}`} alt={`Foto ${n + 1}`} className={s.foto} /></a>
              ))}
            </div>
          )}
        </div>
      )}
    </li>
  );
  const bekanntListe = (liste: BekannteMeldung[]) => (liste.length === 0 ? null : <ul className={s.bekanntListe} aria-label="Bekannte Mängel">{liste.map(bekanntPunkt)}</ul>);

  function mangelFormular(ort: string | null, m: MangelEntwurf, index: number) {
    const gesperrt = m.sperre?.meldungId != null;
    const gewaehlt = new Set(alleMaengel.filter((x) => x !== m && x.art === "bekannt" && x.meldungId).map((x) => x.meldungId));
    const auswahl = [...(ort ? amPunkt(ort) : []), ...bekannt.filter((b) => !(ort && b.punkt === ort))].filter((b) => !gewaehlt.has(b.id));
    return (
      <div key={m.schluessel} className={s.mangel} data-rolle="mangel" data-feld={`mangel.${m.schluessel}`}>
        <div className={s.reihe} style={{ justifyContent: "space-between" }}>
          <span className={s.feldTitel}>Mangel {index + 1}</span>
          <Button type="text" onClick={() => entferneMangel(ort, m.schluessel)} aria-label={`Mangel ${index + 1} entfernen`}>Entfernen</Button>
        </div>
        {gesperrt ? (
          <div className={s.reihe} data-rolle="gesperrt"><EinsatzChip einsatz={{ status: "nicht_einsatzbereit", text: null, seit: null }} /><span>{m.beschreibung}</span></div>
        ) : (
          <>
            {bekannt.length > 0 && (
              <Wahl
                name="Art des Mangels" wert={m.art} spalten={2}
                onWahl={(art) => aendereMangel(ort, m.schluessel, { art })}
                optionen={[{ wert: "bekannt", text: "Bereits gemeldet" }, { wert: "neu", text: "Neuer Mangel" }]}
              />
            )}
            {m.art === "bekannt" && (
              <>
                <Wahl
                  name="Welche Meldung?" wert={m.meldungId} spalten={1}
                  onWahl={(meldungId) => aendereMangel(ort, m.schluessel, { meldungId })}
                  optionen={auswahl.map((b) => ({ wert: b.id, text: `${b.kurz} · ${MELDUNG_STATUS_WORT[b.status]}` }))}
                />
                <label className={s.feldTitel} htmlFor={`beob-${m.schluessel}`}>Was hast du gesehen?</label>
                <Input.TextArea id={`beob-${m.schluessel}`} autoSize={{ minRows: 2 }} maxLength={BESCHREIBUNG_MAX} value={m.beobachtung} onChange={(e) => aendereMangel(ort, m.schluessel, { beobachtung: e.target.value })} />
                <FotoWahl name={`foto-${m.schluessel}`} dateien={fotos[m.schluessel] ?? []} setDateien={(d) => setFotos((alt) => ({ ...alt, [m.schluessel]: d }))} />
              </>
            )}
            {m.art === "neu" && (
              <>
                <label className={s.feldTitel} htmlFor={`beschr-${m.schluessel}`}>Beschreibung</label>
                <Input.TextArea id={`beschr-${m.schluessel}`} autoSize={{ minRows: 2 }} maxLength={BESCHREIBUNG_MAX} value={m.beschreibung} data-rolle="beschreibung" onChange={(e) => aendereMangel(ort, m.schluessel, { beschreibung: e.target.value })} />
                <label className={s.feldTitel} htmlFor={`stelle-${m.schluessel}`}>Schadensstelle</label>
                <Input id={`stelle-${m.schluessel}`} maxLength={STELLE_MAX} value={m.schadensstelle} onChange={(e) => aendereMangel(ort, m.schluessel, { schadensstelle: e.target.value })} />
                <FotoWahl name={`foto-${m.schluessel}`} dateien={fotos[m.schluessel] ?? []} setDateien={(d) => setFotos((alt) => ({ ...alt, [m.schluessel]: d }))} />
                <span className={s.feldTitel}>Einschätzung</span>
                <Wahl
                  name="Einschätzung" wert={m.einschaetzung} spalten={1}
                  onWahl={(einschaetzung) => aendereMangel(ort, m.schluessel, { einschaetzung })}
                  optionen={EINSCHAETZUNGEN.map((x) => ({ wert: x, text: EINSCHAETZUNG_KNOPF[x], ton: EINSCHAETZUNG_TON[x] }))}
                />
                {m.einschaetzung === "nicht_einsatzbereit" && (
                  <Button block loading={sperrt === m.schluessel} onClick={() => void sperren(ort, m)} data-rolle="sperren">Mangel melden und Fahrzeug sperren</Button>
                )}
              </>
            )}
          </>
        )}
        {fehlerAn(`mangel.${m.schluessel}`)}
      </div>
    );
  }

  if (fertig) {
    return (
      <div className={s.telefon}>
        <section className={s.karte} role="status" data-rolle="check-fertig">
          <Result
            status="success" title="Check gespeichert"
            subTitle={<span className={s.reihe} style={{ justifyContent: "center" }}>{kontext.titel} <EinsatzChip einsatz={kontext.einsatz} /></span>}
            extra={angemeldet ? <Button href={`/fahrzeug/${encodeURIComponent(kontext.stammId)}`}>Zum Fahrzeug</Button> : null}
          />
        </section>
      </div>
    );
  }

  const kmWert = kmZahl(km);
  const kmNiedriger = !kontext.anhaenger && kmHinweisFuer(false, kmWert, kontext.kmAkte) === "niedriger";

  return (
    <div className={s.telefon} data-rolle="technik-check">
      <section className={s.karte}>
        <h1 className={s.titel} data-rolle="fahrzeug-titel">{kontext.titel}</h1>
        <div className={s.reihe}>
          {kontext.kennzeichen ? <span className={s.kennzeichen}>{kontext.kennzeichen}</span> : null}
          <EinsatzChip einsatz={kontext.einsatz} />
        </div>
        {kontext.einsatz.text ? <p className={s.einsatzText} data-rolle="einsatz-text">{kontext.einsatz.text}</p> : null}
        {fahrzeuge && fahrzeuge.length > 1 && (
          <Select
            aria-label="Fahrzeug" value={kontext.stammId} showSearch optionFilterProp="label"
            options={fahrzeuge.map((f) => ({ value: f.id, label: f.titel }))}
            onChange={(id: string) => router.push(`/technik?${new URLSearchParams({ fahrzeug: id })}`)}
          />
        )}
        {oben.length > 0 && (
          <div data-rolle="bekannt-oben">
            <span className={s.feldTitel}>Bekannte Mängel</span>
            {bekanntListe(oben)}
          </div>
        )}
      </section>

      <section className={s.karte} data-feld="name">
        <label className={s.feldTitel} htmlFor="technik-name">Vor- und Nachname</label>
        <Input id="technik-name" autoComplete="name" maxLength={NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} />
        {fehlerAn("name")}
        {!kontext.anhaenger && (
          <div data-feld="km" style={{ display: "grid", gap: 8 }}>
            <label className={s.feldTitel} htmlFor="technik-km">Kilometerstand</label>
            {kontext.kmAkte !== null ? <span className={s.unter} data-rolle="km-akte">Zuletzt {kmText(kontext.kmAkte)}</span> : null}
            <Input
              id="technik-km" inputMode="numeric" autoComplete="off" value={km} data-rolle="km"
              onChange={(e) => setKm(e.target.value.replace(/\D/g, "").slice(0, 7))}
            />
            {kmNiedriger && kmWert !== null && kmBestaetigt !== kmWert && (
              <div className={s.reihe} data-rolle="km-niedriger">
                <span className={s.fehler}>{KM_NIEDRIGER}</span>
                <Button onClick={() => setKmBestaetigt(kmWert)} data-rolle="km-stimmt">Stimmt so</Button>
              </div>
            )}
            {fehlerAn("km")}
          </div>
        )}
      </section>

      {kontext.vorlage.map((k) => (
        <section key={k.schluessel} className={s.karte} data-rolle="kategorie" data-kategorie={k.schluessel}>
          <h2 className={s.kategorieTitel}>{k.titel}</h2>
          {bekanntListe(anKategorie(k.schluessel))}
          {k.punkte.map((v) => {
            const p = punkte[v.schluessel];
            return (
              <div key={v.schluessel} className={s.punkt} data-rolle="punkt" data-punkt={v.schluessel} data-feld={`punkt.${v.schluessel}`}>
                <div className={s.punktTitel}>{v.titel}</div>
                {bekanntListe(amPunkt(v.schluessel))}
                {v.stufe && (
                  <Wahl
                    name={`${v.titel}: Füllstand`} wert={p?.stufe ?? null} spalten={4}
                    onWahl={(stufe) => setPunkt(v.schluessel, { stufe })}
                    optionen={FUELLSTUFEN.map((st) => ({ wert: st, text: FUELLSTUFE_WORT[st] }))}
                  />
                )}
                <Wahl
                  name={`${v.titel}: Ergebnis`} wert={p?.ergebnis ?? null} spalten={2}
                  onWahl={(ergebnis) => {
                    if (ergebnis === "mangel" && (p?.maengel.length ?? 0) === 0) neuerMangel(v.schluessel);
                    else setPunkt(v.schluessel, { ergebnis });
                  }}
                  optionen={ERGEBNIS_REIHE.map((x) => ({ wert: x, text: ERGEBNIS_KNOPF[x], ton: ERGEBNIS_TON[x] }))}
                />
                {p?.ergebnis === "nicht_geprueft" && (
                  <Input
                    aria-label={`${v.titel}: Begründung`} placeholder="Begründung" maxLength={BEGRUENDUNG_MAX} value={p.begruendung ?? ""}
                    onChange={(e) => setPunkt(v.schluessel, { begruendung: e.target.value })}
                  />
                )}
                {p?.ergebnis === "mangel" && (
                  <>
                    {p.maengel.map((m, i) => mangelFormular(v.schluessel, m, i))}
                    <Button onClick={() => neuerMangel(v.schluessel)}>Weiteren Mangel hinzufügen</Button>
                  </>
                )}
                {fehlerAn(`punkt.${v.schluessel}`)}
              </div>
            );
          })}
        </section>
      ))}

      <section className={s.karte} data-feld="frei">
        <h2 className={s.kategorieTitel}>Weitere Mängel</h2>
        {frei.map((m, i) => mangelFormular(null, m, i))}
        <Button onClick={() => neuerMangel(null)} data-rolle="frei-dazu">Mangel ohne Prüfpunkt melden</Button>
      </section>

      <section className={s.karte}>
        <label className={s.feldTitel} htmlFor="technik-bemerkung">Bemerkung</label>
        <Input.TextArea id="technik-bemerkung" autoSize={{ minRows: 2 }} maxLength={BEMERKUNG_MAX} value={bemerkung} onChange={(e) => setBemerkung(e.target.value)} />
      </section>

      <div className={s.fuss}>
        <EntwurfHinweis entwurf={entwurf} />
        {fehler && <div className={s.fehler} role="alert" data-rolle="fehler-fuss">{fehler.fehler}</div>}
        <Button type="primary" block loading={laeuft} onClick={abschliessen} data-rolle="abschliessen">Check abschließen</Button>
      </div>
    </div>
  );
}

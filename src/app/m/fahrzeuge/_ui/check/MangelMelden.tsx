"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Result, Select } from "antd";
import { EntwurfHinweis } from "@/core/entwurf/EntwurfHinweis";
import { useEntwurf } from "@/core/entwurf/useEntwurf";
import { TURNSTILE_AKTIONEN, TURNSTILE_FELD } from "@/core/turnstile/aktionen";
import { Turnstile } from "@/core/turnstile/Turnstile";
import { randomId } from "@/core/zufallsId";
import { BESCHREIBUNG_MAX, NAME_MAX, STELLE_MAX } from "../../_lib/technik/grenzen";
import {
  EINSCHAETZUNGEN, MELDUNG_STATUS_WORT, type BekannteMeldung, type DirektEingabe, type Einschaetzung, type MeldeKontext,
} from "../../_lib/technik/typen";
import { EinsatzChip } from "../technik/teile";
import { FotoWahl, verkleinere } from "./Fotos";
import { BekannteMaengel, sendeAnRoute, Wahl, type Antwort, type Ton } from "./teile";
import s from "./check.module.css";

/** Der Schlüssel des Eintrags ohne Punkt; mit `~` kann kein Punkt des Katalogs so heißen. */
const ANDERER = "~anderer";
const FAHREN: Record<Einschaetzung, { text: string; ton: Ton }> = {
  einsatzbereit: { text: "Ja", ton: "ok" }, unklar: { text: "Unklar", ton: "gelb" }, nicht_einsatzbereit: { text: "Nein", ton: "gelb" },
};

interface Eintrag {
  schluessel: string;
  /** `null` = noch nicht gewählt (nur, wenn es zu diesem Punkt schon offene Meldungen gibt). */
  art: "neu" | "bekannt" | null;
  meldungId: string | null;
  text: string;
  stelle: string;
  fahren: Einschaetzung | null;
}

interface Stand {
  name: string;
  eintraege: Record<string, Eintrag>;
  schritt: "wahl" | "form";
}

const anzahlText = (n: number) => (n === 1 ? "1 Punkt melden" : `${n} Punkte melden`);

/**
 * Mangel am Fahrzeug melden (IDA-490, Etappe 3), ohne Check: erst die Punkte antippen, dann je Punkt ein kurzes
 * Formular. Gibt es zum Punkt schon eine offene Meldung, wählt man „Neuer Mangel“ oder „Ergänzen“. Der Stand liegt
 * auf dem Gerät (`useEntwurf`, Sendungs-ID = Vorgang), Fotos nicht. Client-Insel mit serialisierbaren Props.
 */
export function MangelMelden({ kontext, name: namensVorschlag, fahrzeuge, meldelink, turnstile, ausruestung, zurueck }: {
  kontext: MeldeKontext;
  name: string;
  /** Zum Wechseln (Konto, Meldelink); mit der Sitzung aus dem Lagerbuch `null`. */
  fahrzeuge: { id: string; titel: string }[] | null;
  /** Der Schlüssel des Meldelinks, wenn er der Zugang ist. */
  meldelink: string | null;
  /** Site-Key, wenn über den Meldelink gemeldet wird und Turnstile aktiv ist. */
  turnstile: string | null;
  /** „Ausrüstung“ führt ins Lagerbuch; `null` = kein Weg dorthin bekannt. */
  ausruestung: string | null;
  zurueck: { href: string; text: string } | null;
}) {
  const router = useRouter();
  const [name, setName] = useState(namensVorschlag);
  const [eintraege, setEintraege] = useState<Record<string, Eintrag>>({});
  const [schritt, setSchritt] = useState<"wahl" | "form">("wahl");
  const [fotos, setFotos] = useState<Record<string, File[]>>({});
  const [fehler, setFehler] = useState<{ feld: string; fehler: string } | null>(null);
  const [fertig, setFertig] = useState(false);
  // Das Token liegt nicht im Entwurf (es gilt nur einmal), es wird beim Senden gelesen.
  const token = useRef<string | null>(null);
  const [runde, setRunde] = useState(0);
  const fotosRef = useRef(fotos);
  useLayoutEffect(() => { fotosRef.current = fotos; });

  const bekannterPunkt = new Set(kontext.kategorien.flatMap((k) => k.punkte.map((p) => p.schluessel)));
  const bekannteKategorie = new Set(kontext.kategorien.map((k) => k.schluessel));
  const ohneOrt = kontext.bekannt.filter((b) => !(b.kategorie && bekannteKategorie.has(b.kategorie)));
  /** Was sich an diesem Punkt ergänzen lässt: seine Meldungen und die seiner Kategorie ohne Punkt. */
  const ergaenzbar = (punkt: string): BekannteMeldung[] => {
    if (punkt === ANDERER) return ohneOrt;
    const k = kontext.kategorien.find((x) => x.punkte.some((p) => p.schluessel === punkt))?.schluessel;
    return kontext.bekannt.filter((b) => b.punkt === punkt || (b.kategorie === k && !(b.punkt && bekannterPunkt.has(b.punkt))));
  };
  /** Die gewählten Punkte in der Reihenfolge des Bildschirms. */
  const gewaehlt = [
    ...kontext.kategorien.flatMap((k) => k.punkte.map((p) => ({ punkt: p.schluessel, titel: p.titel, kategorie: k.titel }))),
    { punkt: ANDERER, titel: "Anderer Schaden", kategorie: "" },
  ].flatMap((x) => (eintraege[x.punkt] ? [{ ...x, e: eintraege[x.punkt] }] : []));

  const entwurf = useEntwurf<Stand, Omit<DirektEingabe, "vorgangId">, Antwort>({
    schluessel: `fahrzeuge:melden:${kontext.stammId}`,
    stand: { name, eintraege, schritt },
    wiederherstellen: (w) => {
      const da = Object.fromEntries(Object.entries(w.eintraege ?? {}).filter(([p]) => p === ANDERER || bekannterPunkt.has(p)));
      setName(w.name || namensVorschlag);
      setEintraege(da);
      setSchritt(w.schritt === "form" && Object.keys(da).length > 0 ? "form" : "wahl");
    },
    senden: async (eingabe, sendung) => {
      const daten = new FormData();
      const mitVorgang: DirektEingabe = { ...structuredClone(eingabe), vorgangId: sendung };
      // Fotos liegen nicht im Entwurf: nach dem Neuladen geht die Meldung ohne sie.
      for (const { mangel: m } of mitVorgang.eintraege) {
        const liste = fotosRef.current[m.schluessel] ?? [];
        m.fotos = liste.length;
        for (const [i, f] of liste.entries()) daten.set(`foto:${m.schluessel}:${i}`, await verkleinere(f), `foto-${i}.jpg`);
      }
      daten.set("daten", JSON.stringify(mitVorgang));
      if (token.current) daten.set(TURNSTILE_FELD, token.current);
      return sendeAnRoute(`/melden/senden${meldelink ? `?${new URLSearchParams({ k: meldelink })}` : ""}`, daten);
    },
    antwort: (a) => {
      if (!a.ok) {
        setFehler({ feld: a.feld ?? "senden", fehler: a.fehler });
        setRunde((n) => n + 1);
        return false;
      }
      setFertig(true);
      router.refresh();
      return true;
    },
  });
  const laeuft = entwurf.zustand === "sendet";

  const umschalten = (punkt: string) => setEintraege((alt) => {
    if (alt[punkt]) return Object.fromEntries(Object.entries(alt).filter(([p]) => p !== punkt));
    const neu: Eintrag = {
      schluessel: randomId().replace(/[^A-Za-z0-9_-]/g, ""), art: ergaenzbar(punkt).length > 0 ? null : "neu", meldungId: null, text: "", stelle: "", fahren: null,
    };
    return { ...alt, [punkt]: neu };
  });
  const aendere = (punkt: string, patch: Partial<Eintrag>) => setEintraege((alt) => ({ ...alt, [punkt]: { ...alt[punkt], ...patch } }));

  function pruefe(): { feld: string; fehler: string } | null {
    for (const { e } of gewaehlt) {
      const feld = `mangel.${e.schluessel}`;
      if (e.art === null) return { feld, fehler: "Wähl „Neuer Mangel“ oder „Ergänzen“." };
      if (e.art === "bekannt" && !e.meldungId) return { feld, fehler: "Wähl die Meldung." };
      if (!e.text.trim()) return { feld, fehler: "Beschreibung fehlt." };
      if (e.art === "neu" && !e.fahren) return { feld, fehler: "Wähl, ob das Fahrzeug fahren kann." };
    }
    return name.trim() ? null : { feld: "name", fehler: "Name fehlt." };
  }

  function senden() {
    if (laeuft) return;
    const f = pruefe();
    setFehler(f);
    if (f) {
      document.querySelector(`[data-feld="${CSS.escape(f.feld)}"]`)?.scrollIntoView({ block: "center" });
      return;
    }
    entwurf.sende({
      stammId: kontext.stammId, name: name.trim(),
      eintraege: gewaehlt.map(({ punkt, e }) => ({
        punkt: punkt === ANDERER ? null : punkt,
        mangel: e.art === "bekannt"
          ? { art: "bekannt", schluessel: e.schluessel, meldungId: e.meldungId!, beobachtung: e.text, fotos: 0 }
          : { art: "neu", schluessel: e.schluessel, beschreibung: e.text, schadensstelle: e.stelle, einschaetzung: e.fahren!, fotos: 0 },
      })),
    });
  }

  function nochEiner() {
    setEintraege({});
    setFotos({});
    setFehler(null);
    setSchritt("wahl");
    setFertig(false);
  }

  const schrittZu = (x: "wahl" | "form") => {
    setFehler(null);
    setSchritt(x);
    window.scrollTo({ top: 0 });
  };

  const fehlerAn = (feld: string) => (fehler?.feld === feld ? <div className={s.fehler} role="alert" data-rolle="fehler">{fehler.fehler}</div> : null);

  if (fertig) {
    return (
      <div className={s.telefon}>
        <section className={s.karte} role="status" data-rolle="melden-fertig">
          <Result
            status="success" title="Mangel gemeldet"
            subTitle={<span className={s.reihe} style={{ justifyContent: "center" }}>{kontext.titel} <EinsatzChip einsatz={kontext.einsatz} /></span>}
            extra={
              <div style={{ display: "grid", gap: 8 }}>
                <Button block onClick={nochEiner}>Weiteren Mangel melden</Button>
                {zurueck ? <Button block href={zurueck.href}>{zurueck.text}</Button> : null}
              </div>
            }
          />
        </section>
      </div>
    );
  }

  const marke = (punkt: string, titel: string) => (
    <button key={punkt} type="button" className={s.marke} aria-pressed={!!eintraege[punkt]} data-punkt={punkt} onClick={() => umschalten(punkt)}>{titel}</button>
  );

  return (
    <div className={s.telefon} data-rolle="mangel-melden">
      <section className={s.karte}>
        <h1 className={s.titel} data-rolle="fahrzeug-titel">{kontext.titel}</h1>
        <div className={s.reihe}>
          {kontext.kennzeichen ? <span className={s.kennzeichen}>{kontext.kennzeichen}</span> : null}
          <EinsatzChip einsatz={kontext.einsatz} />
        </div>
        {kontext.einsatz.text ? <p className={s.einsatzText}>{kontext.einsatz.text}</p> : null}
        {fahrzeuge && fahrzeuge.length > 1 && schritt === "wahl" && (
          <Select
            aria-label="Fahrzeug" value={kontext.stammId} showSearch optionFilterProp="label"
            options={fahrzeuge.map((f) => ({ value: f.id, label: f.titel }))}
            onChange={(id: string) => router.push(`/melden?${new URLSearchParams({ ...(meldelink ? { k: meldelink } : {}), fahrzeug: id })}`)}
          />
        )}
      </section>

      {schritt === "wahl" ? (
        <>
          {ausruestung && (
            <nav className={s.segment} aria-label="Woran?">
              <span aria-current="page">Fahrzeug</span>
              <a href={ausruestung} data-rolle="zu-ausruestung">Ausrüstung</a>
            </nav>
          )}
          {kontext.kategorien.map((k) => (
            <section key={k.schluessel} className={s.karte} data-rolle="kategorie" data-kategorie={k.schluessel}>
              <h2 className={s.kategorieTitel}>{k.titel}</h2>
              <div className={s.marken}>{k.punkte.map((p) => marke(p.schluessel, p.titel))}</div>
              <BekannteMaengel liste={kontext.bekannt.filter((b) => b.kategorie === k.schluessel)} />
            </section>
          ))}
          <section className={s.karte}>
            <h2 className={s.kategorieTitel}>Sonstiges</h2>
            <div className={s.marken}>{marke(ANDERER, "Anderer Schaden")}</div>
            <BekannteMaengel liste={ohneOrt} />
          </section>
          <div className={s.fuss}>
            <EntwurfHinweis entwurf={entwurf} />
            <Button type="primary" block disabled={gewaehlt.length === 0} onClick={() => schrittZu("form")} data-rolle="weiter">
              {gewaehlt.length === 0 ? "Punkt wählen" : anzahlText(gewaehlt.length)}
            </Button>
          </div>
        </>
      ) : (
        <>
          {gewaehlt.map(({ punkt, titel, kategorie, e }) => {
            const da = ergaenzbar(punkt);
            const anderswo = new Set(gewaehlt.filter((x) => x.e !== e && x.e.art === "bekannt").map((x) => x.e.meldungId));
            const auswahl = da.filter((b) => !anderswo.has(b.id));
            return (
              <section key={e.schluessel} className={s.karte} data-rolle="mangel" data-punkt={punkt} data-feld={`mangel.${e.schluessel}`}>
                <div>
                  {kategorie ? <div className={s.kategorieTitel}>{kategorie}</div> : null}
                  <h2 className={s.punktTitel} style={{ margin: 0 }}>{titel}</h2>
                </div>
                {da.length > 0 && (
                  <Wahl
                    name={`${titel}: neu oder ergänzen`} wert={e.art} spalten={2}
                    onWahl={(art) => aendere(punkt, { art, meldungId: art === "bekannt" && auswahl.length === 1 ? auswahl[0].id : e.meldungId })}
                    optionen={[{ wert: "neu", text: "Neuer Mangel" }, { wert: "bekannt", text: "Ergänzen" }]}
                  />
                )}
                {e.art === "bekannt" && (
                  <Wahl
                    name={`${titel}: welche Meldung?`} wert={e.meldungId} spalten={1}
                    onWahl={(meldungId) => aendere(punkt, { meldungId })}
                    optionen={auswahl.map((b) => ({ wert: b.id, text: `${b.kurz} · ${MELDUNG_STATUS_WORT[b.status]}` }))}
                  />
                )}
                {e.art !== null && (
                  <>
                    <label className={s.feldTitel} htmlFor={`text-${e.schluessel}`}>{e.art === "neu" ? "Was ist kaputt?" : "Was hast du gesehen?"}</label>
                    <Input.TextArea id={`text-${e.schluessel}`} autoSize={{ minRows: 2 }} maxLength={BESCHREIBUNG_MAX} value={e.text} data-rolle="beschreibung" onChange={(x) => aendere(punkt, { text: x.target.value })} />
                    <FotoWahl name={`foto-${e.schluessel}`} dateien={fotos[e.schluessel] ?? []} setDateien={(d) => setFotos((alt) => ({ ...alt, [e.schluessel]: d }))} />
                  </>
                )}
                {e.art === "neu" && (
                  <>
                    <label className={s.feldTitel} htmlFor={`stelle-${e.schluessel}`}>Wo am Fahrzeug?</label>
                    <Input id={`stelle-${e.schluessel}`} maxLength={STELLE_MAX} value={e.stelle} onChange={(x) => aendere(punkt, { stelle: x.target.value })} />
                    <span className={s.feldTitel}>Kann das Fahrzeug fahren?</span>
                    <Wahl
                      name={`${titel}: Kann das Fahrzeug fahren?`} wert={e.fahren} spalten={3} onWahl={(fahren) => aendere(punkt, { fahren })}
                      optionen={EINSCHAETZUNGEN.map((x) => ({ wert: x, text: FAHREN[x].text, ton: FAHREN[x].ton }))}
                    />
                  </>
                )}
                {fehlerAn(`mangel.${e.schluessel}`)}
              </section>
            );
          })}
          <section className={s.karte} data-feld="name">
            <label className={s.feldTitel} htmlFor="melden-name">Vor- und Nachname</label>
            <Input id="melden-name" autoComplete="name" maxLength={NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} />
            {fehlerAn("name")}
          </section>
          <div className={s.fuss}>
            <EntwurfHinweis entwurf={entwurf} />
            {fehler && <div className={s.fehler} role="alert" data-rolle="fehler-fuss">{fehler.fehler}</div>}
            {turnstile && <Turnstile siteKey={turnstile} aktion={TURNSTILE_AKTIONEN.fahrzeug} runde={runde} beiToken={(t) => { token.current = t; }} />}
            <div className={s.fussReihe}>
              <Button disabled={laeuft} onClick={() => schrittZu("wahl")} data-rolle="zurueck">Zurück</Button>
              <Button type="primary" loading={laeuft} onClick={senden} data-rolle="senden">
                {gewaehlt.length === 1 ? "Mangel melden" : `${gewaehlt.length} Mängel melden`}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

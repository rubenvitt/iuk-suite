"use client";

/**
 * IDA-485 — „ZÄHLUNG ERFASSEN": der Zählzettel einer Einheit wird abgetippt und mit ihrem Soll
 * abgeglichen. Links die Einheit, in der Mitte das Abtippen (Artikel, Anzahl, Enter), rechts
 * der Vergleich mit den Entscheidungen im Klartext.
 *
 * Das Abgetippte liegt je Einheit als Entwurf auf dem Gerät (`useEntwurf`, ohne Senden): ein
 * Neuladen oder der Wechsel zu einer anderen Einheit verliert nichts. Gespeichert wird in einem
 * Schritt über `zaehlzettelSpeichern`; danach ist der Entwurf der Einheit weg.
 */
import { App, AutoComplete, Button, Input, InputNumber, Modal, Select } from "antd";
import { useRouter } from "next/navigation";
import {
  useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition, type ReactNode,
} from "react";
import { ladeEntwurf } from "@/core/entwurf/ablage";
import { useEntwurf } from "@/core/entwurf/useEntwurf";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { randomId } from "@/core/zufallsId";
import { zaehlzettelSpeichern } from "../../../_actions/zaehlzettel";
import {
  aehnlichster, leereErfassung, mehrzahl, neuerArtikel, neuesSoll, norm, offen, plane, positionFuer,
  vergleich, vorschlaege,
  type Erfassung, type Fall, type FallArt, type NeuerArtikel, type Wahl, type ZaehlzettelDaten,
  type ZzArtikel, type ZzFahrzeug,
} from "../../../_lib/zaehlzettel";
import { EinheitEingabe } from "../../../_ui/EinheitEingabe";
import { KategorieEingabe } from "../../../_ui/KategorieEingabe";
import s from "./zaehlung.module.css";

const schluesselFuer = (fahrzeugId: string) => `lagerbuch:zaehlzettel:${fahrzeugId}`;

type Aendere = (f: (e: Erfassung) => Erfassung) => void;

const keinAbo = () => () => {};

/** Zeilen je Einheit aus den Entwürfen, als Zeichenkette (ein stabiler Schnappschuss). */
function entwurfStand(ids: string): string {
  const aus: Record<string, number> = {};
  for (const id of ids.split("|")) {
    const n = ladeEntwurf<Erfassung>(schluesselFuer(id))?.stand.zeilen?.length ?? 0;
    if (n) aus[id] = n;
  }
  return JSON.stringify(aus);
}

export function ZaehlzettelErfassung({ daten, start }: { daten: ZaehlzettelDaten; start: string | null }) {
  const erste = daten.fahrzeuge.find((f) => f.id === start) ?? daten.fahrzeuge[0] ?? null;
  const [fahrzeugId, setFahrzeugId] = useState<string | null>(erste?.id ?? null);
  const fahrzeug = daten.fahrzeuge.find((f) => f.id === fahrzeugId) ?? null;
  // Wie viele Zeilen je Einheit schon abgetippt sind: aus den Entwürfen (erst im Browser), die
  // gerade offene Einheit meldet ihren Stand selbst.
  const ids = daten.fahrzeuge.map((f) => f.id).join("|");
  const ausEntwuerfen = useSyncExternalStore(keinAbo, () => entwurfStand(ids), () => "{}");
  const [live, setLive] = useState<Record<string, number>>({});
  const merke = useCallback(
    (id: string, n: number) => setLive((alt) => (alt[id] === n ? alt : { ...alt, [id]: n })),
    [],
  );
  const stand: Record<string, number> = { ...(JSON.parse(ausEntwuerfen) as Record<string, number>), ...live };

  const waehle = (id: string) => {
    setFahrzeugId(id);
    const adresse = new URL(window.location.href);
    adresse.searchParams.set("einheit", id);
    window.history.replaceState(null, "", adresse);
  };

  if (!fahrzeug) return <p className={s.leer}>Es gibt noch keine aktive Einheit.</p>;

  return (
    <div className={s.raster}>
      <nav className={s.einheiten} aria-label="Einheiten">
        <p className={s.kicker}>Einheiten</p>
        {daten.fahrzeuge.map((f) => (
          <button
            key={f.id}
            type="button"
            className={s.einheit}
            aria-current={f.id === fahrzeug.id}
            onClick={() => waehle(f.id)}
          >
            <span>{f.name}</span>
            <span className={s.einheitStand}>{stand[f.id] ? `${stand[f.id]} gezählt` : " "}</span>
          </button>
        ))}
      </nav>
      <EinheitZaehlung
        key={fahrzeug.id}
        fahrzeug={fahrzeug}
        daten={daten}
        zeilenGezaehlt={merke}
      />
    </div>
  );
}

function EinheitZaehlung({ fahrzeug, daten, zeilenGezaehlt }: {
  fahrzeug: ZzFahrzeug;
  daten: ZaehlzettelDaten;
  zeilenGezaehlt: (fahrzeugId: string, n: number) => void;
}) {
  const { message } = App.useApp();
  const router = useRouter();
  const [e, setE] = useState<Erfassung>(leereErfassung);
  const entwurf = useEntwurf<Erfassung>({ schluessel: schluesselFuer(fahrzeug.id), stand: e, wiederherstellen: setE });
  const aendere: Aendere = (f) => setE((alt) => f(alt));
  const [rueckfrage, setRueckfrage] = useState(false);
  const [sendet, starte] = useTransition();

  useEffect(() => { zeilenGezaehlt(fahrzeug.id, e.zeilen.length); }, [fahrzeug.id, e.zeilen.length, zeilenGezaehlt]);

  const artikel = useMemo(() => new Map(daten.artikel.map((a) => [a.id, a])), [daten.artikel]);
  const faelle = useMemo(() => vergleich(e, fahrzeug.positionen), [e, fahrzeug.positionen]);
  const geplant = plane(e, faelle, artikel);
  const unvollstaendig = geplant.filter((g) => g.fehlt);
  const nochOffen = offen(e, faelle);
  const gruppe = (art: FallArt) => faelle.filter((f) => f.art === art);

  const speichern = () => {
    starte(async () => {
      const r = await zaehlzettelSpeichern({
        fahrzeugId: fahrzeug.id,
        aenderungen: geplant.flatMap((g) => g.aenderungen),
      });
      if (!r.ok) {
        message.error(r.fehler);
        return;
      }
      setRueckfrage(false);
      entwurf.verwerfen();
      message.success(`${fahrzeug.name}: ${r.wert.geaendert} ${mehrzahl(r.wert.geaendert, "Änderung", "Änderungen")} gespeichert`);
      router.refresh();
    });
  };

  return (
    <>
      <Erfassen fahrzeug={fahrzeug} artikel={daten.artikel} e={e} aendere={aendere} />
      <section className={s.vergleich} aria-label="Vergleich mit dem Lagerbuch">
        <div className={s.vergleichKopf}>
          <h2>{fahrzeug.name}</h2>
          <span className={s.stand}>
            {nochOffen ? `${nochOffen} offen` : e.zeilen.length ? "alles entschieden" : ""}
          </span>
          <Button
            type="primary"
            className={s.speichern}
            disabled={geplant.length === 0}
            onClick={() => setRueckfrage(true)}
          >
            {geplant.length} {mehrzahl(geplant.length, "Änderung", "Änderungen")} speichern
          </Button>
        </div>
        {e.zeilen.length === 0 ? (
          <p className={s.leer}>Noch nichts erfasst</p>
        ) : (
          <div className={s.gruppen}>
            <Gruppe titel="Nicht im Artikelstamm" faelle={gruppe("neu")} {...{ e, aendere, fahrzeug, daten, artikel }} />
            <Gruppe titel="Andere Anzahl als im Lagerbuch" faelle={gruppe("anders")} {...{ e, aendere, fahrzeug, daten, artikel }} />
            <Gruppe titel="Gezählt, aber nicht auf dem Fahrzeug" faelle={gruppe("fehlt")} {...{ e, aendere, fahrzeug, daten, artikel }} />
            {gruppe("nicht").length > 0 ? (
              <details className={s.zugeklappt}>
                <summary>
                  Im Lagerbuch, aber nicht gezählt <span className={s.anzahl}>{gruppe("nicht").length}</span>
                </summary>
                <Gruppe titel="" faelle={gruppe("nicht")} {...{ e, aendere, fahrzeug, daten, artikel }} />
              </details>
            ) : null}
            {gruppe("stimmt").length > 0 ? (
              <details className={s.zugeklappt}>
                <summary>
                  Stimmt mit dem Lagerbuch überein <span className={s.anzahl}>{gruppe("stimmt").length}</span>
                </summary>
                <ul className={s.stimmtListe}>
                  {gruppe("stimmt").map((f) => f.art === "stimmt" ? (
                    <li key={f.key}>{artikel.get(f.artikelId)?.name} <span className={s.anzahl}>{f.gezaehlt}</span></li>
                  ) : null)}
                </ul>
              </details>
            ) : null}
          </div>
        )}
      </section>

      <Modal
        open={rueckfrage}
        title={`${fahrzeug.name} speichern`}
        okText="Speichern"
        cancelText="Abbrechen"
        okButtonProps={{ disabled: unvollstaendig.length > 0, loading: sendet }}
        onOk={speichern}
        onCancel={() => setRueckfrage(false)}
      >
        <ul className={s.saetze}>
          {geplant.map((g) => (
            <li key={g.key}>
              {g.satz}
              {g.fehlt ? <span className={s.fehlt}> · {g.fehlt}</span> : null}
            </li>
          ))}
        </ul>
      </Modal>
    </>
  );
}

// ---------------------------------------------------------------- Abtippen

type Gewaehlt = { artikelId: string | null; text: string };

function Erfassen({ fahrzeug, artikel, e, aendere }: {
  fahrzeug: ZzFahrzeug;
  artikel: readonly ZzArtikel[];
  e: Erfassung;
  aendere: Aendere;
}) {
  const [text, setText] = useState("");
  const [gewaehlt, setGewaehlt] = useState<Gewaehlt | null>(null);
  const [anzahl, setAnzahl] = useState<number | null>(null);
  const [offenListe, setOffenListe] = useState(false);
  const nameRef = useRef<{ focus: () => void } | null>(null);
  const zahlRef = useRef<{ focus: () => void } | null>(null);
  const aufFahrzeug = useMemo(() => new Set(fahrzeug.positionen.map((p) => p.artikelId)), [fahrzeug.positionen]);
  const schon = new Set(e.zeilen.map((z) => z.artikelId).filter((id): id is string => id !== null));
  const name = (id: string) => artikel.find((a) => a.id === id)?.name ?? "–";

  const treffer = vorschlaege(text, artikel, aufFahrzeug, schon);
  const exakt = treffer.some((v) => norm(v.name) === norm(text));
  const optionen = [
    ...treffer.map((v) => ({
      value: `a:${v.artikelId}`,
      // Der Wert ist eine Kennung; Vorlesen soll den Namen, nicht `a:…`.
      "aria-label": [v.name, v.aufFahrzeug ? "auf dem Fahrzeug" : "", v.schonGezaehlt ? "schon gezählt" : ""]
        .filter(Boolean).join(", "),
      label: (
        <span className={s.vorschlag}>
          {v.name}
          {v.aufFahrzeug ? <span className={s.marke}>auf dem Fahrzeug</span> : null}
          {v.schonGezaehlt ? <span className={s.marke}>schon gezählt</span> : null}
        </span>
      ),
    })),
    ...(norm(text).length >= 2 && !exakt
      ? [{ value: "neu:", "aria-label": `„${text.trim()}“ ist neu`, label: <span className={s.vorschlag}>„{text.trim()}“ ist neu</span> }]
      : []),
  ];

  const nimm = (wert: string) => {
    const g: Gewaehlt = wert.startsWith("a:")
      ? { artikelId: wert.slice(2), text: name(wert.slice(2)) }
      : { artikelId: null, text: text.trim() };
    setGewaehlt(g);
    setText(g.text);
    setOffenListe(false);
    setTimeout(() => zahlRef.current?.focus(), 0);
  };

  const hinzu = () => {
    if (!gewaehlt || anzahl === null || anzahl < 0) return;
    const zeile = { id: randomId(), artikelId: gewaehlt.artikelId, text: gewaehlt.artikelId ? "" : gewaehlt.text, anzahl };
    aendere((x) => ({ ...x, zeilen: [zeile, ...x.zeilen] }));
    setText("");
    setGewaehlt(null);
    setAnzahl(null);
    nameRef.current?.focus();
  };

  return (
    <section className={s.erfassen} aria-label="Zählzettel abtippen">
      <p className={s.kicker}>Zählzettel abtippen</p>
      <div className={s.eingabe}>
        <div className={s.feld}>
          <AutoComplete
            ref={nameRef as never}
            value={text}
            options={optionen}
            open={offenListe && !gewaehlt && optionen.length > 0}
            defaultActiveFirstOption
            onChange={(wert) => {
              // Die Wahl eines Vorschlags meldet seinen Wert; die Beschriftung setzt `nimm`.
              if (wert.startsWith("a:") || wert === "neu:") return;
              setText(wert);
              setGewaehlt(null);
              setOffenListe(true);
            }}
            onSelect={(wert) => nimm(String(wert))}
            onBlur={() => setOffenListe(false)}
            onFocus={() => setOffenListe(true)}
            onKeyDown={(ev) => {
              if (ev.key === "Escape") {
                setText("");
                setGewaehlt(null);
              }
            }}
            placeholder="Artikel"
            aria-label="Artikel"
            autoFocus
            style={{ width: "100%" }}
          />
        </div>
        <InputNumber
          ref={zahlRef as never}
          value={anzahl}
          min={0}
          max={9999}
          precision={0}
          controls={false}
          inputMode="numeric"
          placeholder="Anzahl"
          aria-label="Anzahl"
          style={{ width: 96 }}
          onChange={(wert) => setAnzahl(typeof wert === "number" ? wert : null)}
          onPressEnter={hinzu}
        />
        <Button onClick={hinzu} disabled={!gewaehlt || anzahl === null}>Hinzufügen</Button>
      </div>

      <div className={s.zeilenKopf}>{e.zeilen.length} {mehrzahl(e.zeilen.length, "Zeile", "Zeilen")}</div>
      <ul className={s.zeilen}>
        {e.zeilen.map((z) => {
          const zugeordnet = z.artikelId ?? e.zuordnung[norm(z.text)] ?? null;
          return (
            <li key={z.id} className={s.zeile}>
              <span className={s.zeileName}>
                {z.artikelId ? name(z.artikelId) : z.text}
                {zugeordnet ? null : <span className={s.neuMarke}>neu</span>}
              </span>
              <InputNumber
                value={z.anzahl}
                min={0}
                max={9999}
                precision={0}
                controls={false}
                inputMode="numeric"
                aria-label={`Anzahl ${z.artikelId ? name(z.artikelId) : z.text}`}
                style={{ width: 72 }}
                onChange={(wert) => {
                  const n = typeof wert === "number" ? wert : 0;
                  aendere((x) => ({ ...x, zeilen: x.zeilen.map((y) => (y.id === z.id ? { ...y, anzahl: n } : y)) }));
                }}
              />
              <Button
                type="text"
                aria-label="Zeile löschen"
                icon={<Icons8Ikone name="close" />}
                onClick={() => aendere((x) => ({ ...x, zeilen: x.zeilen.filter((y) => y.id !== z.id) }))}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------- Vergleich

const ALLE: Record<FallArt, string> = {
  neu: "Alle anlegen",
  anders: "Bei allen Soll ändern",
  fehlt: "Alle aufs Fahrzeug",
  nicht: "Alle vom Fahrzeug streichen",
  stimmt: "",
};

function Gruppe({ titel, faelle, e, aendere, fahrzeug, daten, artikel }: {
  titel: string;
  faelle: Fall[];
  e: Erfassung;
  aendere: Aendere;
  fahrzeug: ZzFahrzeug;
  daten: ZaehlzettelDaten;
  artikel: ReadonlyMap<string, ZzArtikel>;
}) {
  if (faelle.length === 0) return null;
  const waehle = (key: string, w: Wahl) => aendere((x) => {
    const wahl = { ...x.wahl };
    if (wahl[key] === w) delete wahl[key];
    else wahl[key] = w;
    return { ...x, wahl };
  });
  const alleJa = () => aendere((x) => {
    const wahl = { ...x.wahl };
    for (const f of faelle) if (!wahl[f.key]) wahl[f.key] = "ja";
    return { ...x, wahl };
  });
  const setzeZiel = (key: string, wert: string) => aendere((x) => ({ ...x, ziel: { ...x.ziel, [key]: wert } }));
  const fachOptionen = fahrzeug.faecher.map((f) => ({ value: f, label: `Fach ${f}` }));
  const name = (id: string) => artikel.get(id)?.name ?? "–";

  const zwei = (key: string, ja: string, nein: string) => (
    <div className={s.wahl} role="group">
      <Button type={e.wahl[key] === "ja" ? "primary" : "default"} aria-pressed={e.wahl[key] === "ja"} onClick={() => waehle(key, "ja")}>
        {ja}
      </Button>
      <Button type={e.wahl[key] === "nein" ? "primary" : "default"} aria-pressed={e.wahl[key] === "nein"} onClick={() => waehle(key, "nein")}>
        {nein}
      </Button>
    </div>
  );

  const fachWahl = (key: string) => (
    <Select
      aria-label="Fach"
      placeholder="Fach"
      value={e.ziel[key] || undefined}
      options={fachOptionen}
      showSearch={{ optionFilterProp: "label" }}
      status={e.wahl[key] === "ja" && !e.ziel[key] ? "error" : undefined}
      style={{ width: 160 }}
      onChange={(wert: string) => setzeZiel(key, wert)}
      notFoundContent={null}
    />
  );

  const zeile = (f: Fall, text: ReactNode, mitte: ReactNode, wahl: ReactNode) => (
    <div key={f.key} className={s.fall} data-entschieden={Boolean(e.wahl[f.key])}>
      <div className={s.fallText}>{text}</div>
      {mitte}
      {wahl}
    </div>
  );

  return (
    <div>
      <h3 className={s.gruppeKopf}>
        {titel ? <>{titel} <span className={s.anzahl}>{faelle.length}</span></> : null}
        {faelle.some((f) => !e.wahl[f.key]) && ALLE[faelle[0]!.art] ? (
          <Button type="link" className={s.alle} onClick={alleJa}>{ALLE[faelle[0]!.art]}</Button>
        ) : null}
      </h3>
      {faelle.map((f) => {
        switch (f.art) {
          case "anders": {
            const p = positionFuer(f, e);
            return zeile(
              f,
              <>
                <span className={s.fallName}>{name(f.artikelId)}</span>
                <span className={s.zahlen}>
                  <span>gezählt <b>{f.gezaehlt}</b></span>
                  <span>Lagerbuch <b>{f.soll}</b></span>
                  {f.positionen.length > 1
                    ? <span>{f.positionen.map((x) => `Fach ${x.fachLabel}: ${x.soll}`).join(", ")}</span>
                    : null}
                </span>
              </>,
              f.positionen.length > 1 && e.wahl[f.key] === "ja" ? (
                <Select
                  aria-label="Fach"
                  value={p.id}
                  style={{ width: 200 }}
                  onChange={(wert: string) => setzeZiel(f.key, wert)}
                  options={f.positionen.map((x) => ({
                    value: x.id,
                    label: `Fach ${x.fachLabel}: ${x.soll} → ${neuesSoll(f, x).soll}`,
                  }))}
                />
              ) : null,
              zwei(f.key, `Soll auf ${f.gezaehlt} ändern`, `Soll ${f.soll} lassen`),
            );
          }
          case "nicht":
            return zeile(
              f,
              <>
                <span className={s.fallName}>{name(f.artikelId)}</span>
                <span className={s.zahlen}>
                  <span>Lagerbuch <b>{f.soll}</b></span>
                  <span>{f.positionen.map((x) => `Fach ${x.fachLabel}`).join(", ")}</span>
                </span>
              </>,
              null,
              zwei(f.key, "Vom Fahrzeug streichen", "Bleibt auf dem Fahrzeug"),
            );
          case "fehlt":
            return zeile(
              f,
              <>
                <span className={s.fallName}>{name(f.artikelId)}</span>
                <span className={s.zahlen}><span>gezählt <b>{f.gezaehlt}</b></span></span>
              </>,
              e.wahl[f.key] === "ja" ? fachWahl(f.key) : null,
              zwei(f.key, `Aufs Fahrzeug, Soll ${f.gezaehlt}`, "Nicht aufnehmen"),
            );
          case "neu":
            return (
              <NeuZeile
                key={f.key}
                fall={f}
                e={e}
                aendere={aendere}
                daten={daten}
                fachWahl={fachWahl(f.key)}
                wahl={zwei(f.key, "Anlegen und aufs Fahrzeug", "Nicht anlegen")}
              />
            );
          case "stimmt":
            return null;
        }
      })}
    </div>
  );
}

function NeuZeile({ fall, e, aendere, daten, fachWahl, wahl }: {
  fall: Extract<Fall, { art: "neu" }>;
  e: Erfassung;
  aendere: Aendere;
  daten: ZaehlzettelDaten;
  fachWahl: ReactNode;
  wahl: ReactNode;
}) {
  const vorschlag = aehnlichster(fall.text, daten.artikel);
  const n = neuerArtikel(fall, e, vorschlag && vorschlag.wert > 0.45 ? vorschlag.artikel.kategorie : null);
  const setze = (teil: Partial<NeuerArtikel>) => aendere((x) => ({ ...x, neu: { ...x.neu, [fall.key]: { ...n, ...teil } } }));
  const zuordnen = (artikelId: string) => aendere((x) => {
    const wahlNeu = { ...x.wahl };
    delete wahlNeu[fall.key];
    return { ...x, wahl: wahlNeu, zuordnung: { ...x.zuordnung, [norm(fall.text)]: artikelId } };
  });

  return (
    <div className={s.fall} data-entschieden={Boolean(e.wahl[fall.key])}>
      <div className={s.fallText}>
        <span className={s.fallName}>{fall.text}</span>
        <span className={s.zahlen}><span>gezählt <b>{fall.gezaehlt}</b></span></span>
      </div>
      <div className={s.felder}>
        <Select
          aria-label="Gibt es schon als"
          placeholder="Gibt es schon als …"
          value={null}
          showSearch={{ optionFilterProp: "label" }}
          options={daten.artikel.map((a) => ({ value: a.id, label: a.name }))}
          popupMatchSelectWidth={320}
          style={{ width: 220 }}
          onChange={(wert: string | null) => { if (wert) zuordnen(wert); }}
        />
        {e.wahl[fall.key] === "ja" ? (
          <>
            <Input
              aria-label="Name des neuen Artikels"
              value={n.name}
              onChange={(ev) => setze({ name: ev.target.value })}
              style={{ width: 220 }}
            />
            <span style={{ width: 110 }}>
              <EinheitEingabe aria-label="Einheit" value={n.einheit} onChange={(wert) => setze({ einheit: wert })} />
            </span>
            <span style={{ width: 170 }}>
              <KategorieEingabe
                aria-label="Kategorie"
                kategorien={daten.kategorien}
                value={n.kategorie ?? ""}
                onChange={(wert) => setze({ kategorie: wert || null })}
              />
            </span>
            {fachWahl}
          </>
        ) : null}
      </div>
      {wahl}
    </div>
  );
}

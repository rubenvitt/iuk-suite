"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, App, Button, ConfigProvider, Input, Segmented, type ThemeConfig } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { Statuschip } from "@/core/status/Statuschip";
import { zeitFormat } from "@/core/zeit";
import { randomId } from "@/core/zufallsId";
import {
  umfrageDuplizieren, umfrageLoeschen, umfrageOeffnen, umfrageSchliessen, umfrageSpeichern,
} from "../../_actions/umfrage";
import { artWechseln, dupliziere, entferne, fragenNummern, neueFrage, verschiebe } from "../../_lib/umfrage/baukasten";
import { bereitZumOeffnen, type Problem } from "../../_lib/umfrage/bereit";
import { fragenSchema, MAX_FRAGEN, type Frage, type FrageArt } from "../../_lib/umfrage/fragen";
import { antwortenText, NEUE_UMFRAGE_TITEL, UMFRAGE_STATUS_TITEL, UMFRAGE_STATUS_TON } from "../../_lib/umfrage/oberflaeche";
import type { UmfrageStatus } from "../../_lib/umfrage/zustand";
import { fristAlsFeld, fristAusFeld } from "../../_lib/wahl/oberflaeche";
import { ArtWahl } from "./ArtWahl";
import { FrageKarte } from "./FrageKarte";
import { Teilen } from "./Teilen";
import { useAutospeichern, type Speicherstand } from "./useAutospeichern";
import { Vorschau } from "./Vorschau";
import s from "./baukasten.module.css";

/** Ruhezeit des Autospeicherns: so lange nach dem letzten Tastendruck geht der Stand hinaus. */
export const AUTOSPEICHERN_RUHE_MS = 800;

/** Was die Seite dem Baukasten reicht — nur serialisierbare Werte (RSC-Grenze, Falle 9). */
export type BaukastenUmfrage = {
  id: string;
  titel: string;
  einleitung: string;
  abschluss: string;
  fragen: Frage[];
  frist: number | null;
  /** Der geltende Zustand (`effektiverUmfrageStatus`). */
  status: UmfrageStatus;
  geheimnis: string;
};

/** Der bearbeitete Stand. Die Frist bleibt als Feldtext, bis sie gespeichert wird (halb getippt ist kein Fehler). */
type Entwurf = { titel: string; einleitung: string; abschluss: string; fragen: Frage[]; frist: string };

/** 44px je Segment am Telefon (WCAG 2.5.5, Falle 4) — per Token, nicht per CSS (Vorbild `kommplan/_ui/editor/Kopfleiste.tsx`). */
const UMSCHALTER_DICHTE: ThemeConfig = { components: { Segmented: { controlHeight: 48 } } };
// zeitFormat löst die Zone erst beim Formatieren auf — auf Modulebene erlaubt (CLAUDE.md, „Zeitzone“).
const UHR = zeitFormat("de-DE", { hour: "2-digit", minute: "2-digit" });
const KEINE_VERBINDUNG = "Das ging nicht. Prüf deine Verbindung und versuch es noch einmal.";

/** Kurz und in fester Mindestbreite, damit die Zeile nicht springt (Vorbild Kommunikationspläne). */
function statusText(z: Speicherstand): string {
  switch (z.status) {
    case "gespeichert": return z.um === null ? "Gespeichert" : `Gespeichert ${UHR.format(z.um)}`;
    case "ungespeichert": return "Ungespeichert";
    case "speichert": return "Speichert …";
    case "wartet": return "Ungespeichert";
    case "fehler": return "Nicht gespeichert";
  }
}

/** Warum dieser Stand nicht gespeichert werden kann — in Worten für die Person, `null` = kann. */
function speicherHindernis(e: Entwurf, status: UmfrageStatus): string | null {
  if (!e.titel.trim()) return "Die Umfrage braucht einen Titel.";
  if (fristAusFeld(e.frist) === undefined) return "Bitte Datum und Uhrzeit der Frist vollständig angeben.";
  const r = fragenSchema.safeParse(e.fragen);
  if (!r.success) {
    const stelle = r.error.issues[0]?.path[0];
    const nr = typeof stelle === "number" ? fragenNummern(e.fragen)[stelle] : null;
    const wo = nr ? `Bei Frage ${nr}` : "Bei einer Frage";
    return r.error.issues[0]?.message === "min ist größer als max"
      ? `${wo} ist der kleinste Wert größer als der größte.`
      : `${wo} stimmt eine Angabe nicht.`;
  }
  // Eine offene Umfrage nimmt der Server nur fertig an (`umfrageSpeichern`); bis dahin wartet der Stand hier.
  if (status === "offen") return bereitZumOeffnen(e.fragen)[0]?.text ?? null;
  return null;
}

/**
 * DER UMFRAGE-BAUKASTEN. Links die Werkbank — Kopf mit Titel und Rahmentexten, darunter die Fragen als Karten —,
 * rechts die Live-Vorschau (`Formular` mit `vorschau`). Oben der Zustand mit dem nächsten Schritt (Öffnen bzw.
 * Schließen), Teilen und Duplizieren.
 *
 * GESPEICHERT wird von selbst, 800 ms nach der letzten Änderung (`useAutospeichern`). Der Stand lebt hier im
 * Zustand; ein Fehlschlag verliert nichts und bietet „Erneut versuchen“.
 *
 * NACH DER ERSTEN ANTWORT ist die Struktur gesperrt (Server: `strukturSignatur` in `umfrageSpeichern`):
 * Texte, Pflicht und Reihenfolge bleiben änderbar, Art, Optionen, Grenzen, neue oder gelöschte Fragen nicht.
 * Der Weg zur geänderten Fassung ist „Duplizieren“.
 */
export function Baukasten({ umfrage, antworten, link }: { umfrage: BaukastenUmfrage; antworten: number; link: string }) {
  const { message, modal } = App.useApp();
  const router = useRouter();
  const [entwurf, setEntwurf] = useState<Entwurf>(() => ({
    titel: umfrage.titel,
    einleitung: umfrage.einleitung,
    abschluss: umfrage.abschluss,
    fragen: umfrage.fragen,
    frist: fristAlsFeld(umfrage.frist),
  }));
  const [artWahl, setArtWahl] = useState<{ zweck: "neu" } | { zweck: "wechseln"; frageId: string } | null>(null);
  const [teilen, setTeilen] = useState(false);
  const [ansicht, setAnsicht] = useState<"bearbeiten" | "vorschau">("bearbeiten");
  const [zeigeProbleme, setZeigeProbleme] = useState(false);
  const [laeuft, setLaeuft] = useState<"oeffnen" | "schliessen" | "duplizieren" | "loeschen" | null>(null);
  const [aktionsFehler, setAktionsFehler] = useState<string | null>(null);
  /** Wohin der Fokus nach dem nächsten Rendern geht (neue Karte, verschobene Karte). */
  const fokus = useRef<{ frageId: string; rolle: string } | null>(null);
  const titelFeld = useRef<HTMLInputElement>(null);

  const status = umfrage.status;
  const gesperrt = antworten > 0;
  const { fragen } = entwurf;
  const nummern = useMemo(() => fragenNummern(fragen), [fragen]);
  const probleme = useMemo(() => bereitZumOeffnen(fragen), [fragen]);
  const problemeJe = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const p of probleme) if (p.frageId) m.set(p.frageId, [...(m.get(p.frageId) ?? []), p.text]);
    return m;
  }, [probleme]);

  const { stand, jetzt } = useAutospeichern<Entwurf>({
    wert: entwurf,
    ruheMs: AUTOSPEICHERN_RUHE_MS,
    pruefe: (e) => speicherHindernis(e, status),
    speichere: async (e) => {
      const r = await umfrageSpeichern(umfrage.id, {
        titel: e.titel,
        einleitung: e.einleitung,
        abschluss: e.abschluss,
        fragen: e.fragen,
        frist: fristAusFeld(e.frist) ?? null,
      });
      // Kam inzwischen eine Antwort (Struktur gesperrt) oder ging der Zustand weiter: die Seite neu lesen.
      if (!r.ok) router.refresh();
      return r.ok ? { ok: true } : { ok: false, fehler: r.fehler };
    },
  });

  // Eine frisch angelegte Umfrage beginnt mit dem Titel im Fokus, markiert zum Überschreiben.
  useEffect(() => {
    if (umfrage.titel === NEUE_UMFRAGE_TITEL && umfrage.fragen.every((f) => f.titel === "")) titelFeld.current?.select();
  }, [umfrage.titel, umfrage.fragen]);

  useEffect(() => {
    const ziel = fokus.current;
    if (!ziel) return;
    fokus.current = null;
    document
      .querySelector<HTMLElement>(`[data-frage-id="${CSS.escape(ziel.frageId)}"] [data-rolle="${ziel.rolle}"]`)
      ?.focus();
  }, [fragen]);

  const setze = (teil: Partial<Entwurf>) => setEntwurf((e) => ({ ...e, ...teil }));
  const setzeFragen = (f: (alt: Frage[]) => Frage[]) => setEntwurf((e) => ({ ...e, fragen: f(e.fragen) }));

  /** Umkehrbares wirkt sofort und bietet „Rückgängig“ (README, Formulare 4). */
  function mitRueckgaengig(text: string, vorher: Frage[]) {
    const schluessel = `rueckgaengig-${randomId()}`;
    void message.open({
      key: schluessel,
      type: "info",
      duration: 6,
      content: (
        <span>
          {text}{" "}
          <Button type="link" onClick={() => { setze({ fragen: vorher }); message.destroy(schluessel); }}>Rückgängig</Button>
        </span>
      ),
    });
  }

  function artGewaehlt(art: FrageArt) {
    const wahl = artWahl;
    setArtWahl(null);
    if (!wahl) return;
    if (wahl.zweck === "neu") {
      const f = neueFrage(art);
      fokus.current = { frageId: f.id, rolle: "frage-titel" };
      setzeFragen((alt) => [...alt, f]);
      return;
    }
    const vorher = fragen;
    const alt = fragen.find((f) => f.id === wahl.frageId);
    if (!alt || alt.art === art) return;
    fokus.current = { frageId: alt.id, rolle: "frage-titel" };
    setzeFragen((liste) => liste.map((f) => (f.id === wahl.frageId ? artWechseln(f, art) : f)));
    const fallenWeg = (alt.optionen?.length ?? 0) > 0 && !["einfach", "mehrfach", "liste"].includes(art);
    if (fallenWeg) mitRueckgaengig("Art gewechselt, die Optionen sind weg.", vorher);
  }

  function springeZu(p: Problem) {
    setZeigeProbleme(true);
    const karte = p.frageId ? document.querySelector<HTMLElement>(`[data-frage-id="${CSS.escape(p.frageId)}"]`) : null;
    if (!karte) {
      document.querySelector<HTMLElement>("[data-rolle='frage-hinzufuegen']")?.focus();
      return;
    }
    const ruhig = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    karte.scrollIntoView?.({ block: "center", behavior: ruhig ? "auto" : "smooth" });
    const leer = Array.from(karte.querySelectorAll<HTMLInputElement>("[data-rolle='frage-titel'], [data-rolle='option-text']"))
      .find((el) => el.value.trim() === "");
    (leer ?? karte.querySelector<HTMLInputElement>("[data-rolle='frage-titel']"))?.focus({ preventScroll: true });
  }

  async function oeffnen() {
    setAktionsFehler(null);
    if (probleme.length) {
      springeZu(probleme[0]);
      return;
    }
    setLaeuft("oeffnen");
    try {
      if (!(await jetzt())) return;
      const r = await umfrageOeffnen(umfrage.id);
      if (!r.ok) { setAktionsFehler(r.fehler); return; }
      void message.success("Die Umfrage ist offen.");
      router.refresh();
    } catch {
      setAktionsFehler(KEINE_VERBINDUNG);
    } finally {
      setLaeuft(null);
    }
  }

  function schliessen() {
    modal.confirm({
      title: "Umfrage schließen?",
      content: `Danach kann niemand mehr antworten. ${antwortenText(antworten)} bleiben erhalten, und du kannst sie später wieder öffnen.`,
      okText: "Schließen",
      cancelText: "Abbrechen",
      onOk: async () => {
        setLaeuft("schliessen");
        setAktionsFehler(null);
        const r = await umfrageSchliessen(umfrage.id).catch(() => null);
        setLaeuft(null);
        if (!r?.ok) { setAktionsFehler(r?.fehler ?? KEINE_VERBINDUNG); return; }
        router.refresh();
      },
    });
  }

  async function duplizieren() {
    setLaeuft("duplizieren");
    setAktionsFehler(null);
    try {
      // Die Kopie nimmt den gespeicherten Stand: erst speichern, was hier steht.
      await jetzt();
      const r = await umfrageDuplizieren(umfrage.id);
      if (!r.ok) { setAktionsFehler(r.fehler); return; }
      void message.success("Kopie angelegt — ein neuer Entwurf mit eigenem Link.");
      router.push(`/umfragen/${r.daten.id}`);
    } catch {
      setAktionsFehler(KEINE_VERBINDUNG);
    } finally {
      setLaeuft(null);
    }
  }

  function loeschen() {
    modal.confirm({
      title: "Umfrage löschen?",
      content: `Löscht die Umfrage mit ${antwortenText(antworten)} unwiderruflich. Gedruckte Aushänge und geteilte Links führen danach ins Leere.`,
      okText: "Löschen",
      okButtonProps: { danger: true },
      cancelText: "Abbrechen",
      onOk: async () => {
        setLaeuft("loeschen");
        const r = await umfrageLoeschen(umfrage.id).catch(() => null);
        setLaeuft(null);
        if (!r?.ok) { setAktionsFehler(r?.fehler ?? KEINE_VERBINDUNG); return; }
        router.push("/umfragen");
      },
    });
  }

  const hauptaktion =
    status === "offen" ? (
      <Button type="primary" data-rolle="umfrage-schliessen" loading={laeuft === "schliessen"} onClick={schliessen}>
        Umfrage schließen
      </Button>
    ) : (
      <Button type="primary" data-rolle="umfrage-oeffnen" loading={laeuft === "oeffnen"} onClick={() => void oeffnen()}>
        {status === "geschlossen" ? "Wieder öffnen" : "Umfrage öffnen"}
      </Button>
    );

  const artWahlFrage = artWahl?.zweck === "wechseln" ? fragen.find((f) => f.id === artWahl.frageId) : undefined;

  return (
    <div className={s.werkbank}>
      <Seitenkopf
        titel={entwurf.titel.trim() || "Umfrage ohne Titel"}
        zurueck={{ titel: "Umfragen", href: "/umfragen" }}
        beschreibung={
          <span className={s.statuszeile}>
            <Statuschip ton={UMFRAGE_STATUS_TON[status]}>{UMFRAGE_STATUS_TITEL[status]}</Statuschip>
            <span>{antwortenText(antworten)}</span>
            <span aria-hidden="true">·</span>
            <span className={s.speicherstatus} data-rolle="speicherstatus" data-status={stand.status} role="status" aria-live="polite">
              {statusText(stand)}
            </span>
          </span>
        }
        aktionen={
          <span className={s.statuszeile}>
            <Button icon={<Icons8Ikone name="qr-code" groesse={16} />} onClick={() => setTeilen(true)}>Teilen</Button>
            <Button icon={<Icons8Ikone name="copy" groesse={16} />} loading={laeuft === "duplizieren"} onClick={() => void duplizieren()}>
              Duplizieren
            </Button>
            {hauptaktion}
          </span>
        }
      />

      <div className={s.bearbeitenSpalte} style={{ marginBlockEnd: 16 }}>
        {stand.status === "fehler" ? (
          <Alert type="warning" showIcon data-rolle="speicherfehler"
            title={`Nicht gespeichert: ${stand.meldung}`}
            description="Deine Änderungen stehen noch hier auf der Seite."
            action={<Button onClick={() => void jetzt()}>Erneut versuchen</Button>} />
        ) : null}
        {stand.status === "wartet" ? (
          <p className={s.neben} data-rolle="speicherhinweis">Noch nicht gespeichert: {stand.grund}</p>
        ) : null}
        {aktionsFehler ? <Alert type="warning" showIcon title={aktionsFehler} closable onClose={() => setAktionsFehler(null)} /> : null}
        {gesperrt ? (
          <Alert type="info" showIcon data-rolle="sperre"
            title={`Diese Umfrage hat schon Antworten (${antwortenText(antworten)}).`}
            description="Ändern kannst du nur noch Texte, Pflicht und Reihenfolge. Für neue Fragen, Optionen oder eine andere Art dupliziere sie — die Kopie ist ein neuer Entwurf mit eigenem Link."
            action={<Button onClick={() => void duplizieren()} loading={laeuft === "duplizieren"}>Duplizieren</Button>} />
        ) : null}
        {status !== "offen" && probleme.length ? (
          <div className={s.probleme} data-rolle="probleme">
            <p className={s.problemeTitel}>Bevor du die Umfrage öffnest:</p>
            <ul className={s.problemListe}>
              {probleme.map((p) => (
                <li key={`${p.frageId}-${p.text}`}>
                  <button type="button" className={s.problem} onClick={() => springeZu(p)}>{p.text}</button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      <div className={s.umschalter}>
        <ConfigProvider theme={UMSCHALTER_DICHTE}>
          <Segmented<"bearbeiten" | "vorschau"> block aria-label="Ansicht" value={ansicht} onChange={setAnsicht}
            options={[{ value: "bearbeiten", label: "Bearbeiten" }, { value: "vorschau", label: "Vorschau" }]} />
        </ConfigProvider>
      </div>

      <div className={s.spalten} data-ansicht={ansicht}>
        <div className={s.bearbeitenSpalte}>
          <section className={s.karte} aria-label="Titel und Rahmentexte">
            <div className={s.feld}>
              <label className={s.feldTitel} htmlFor="umfrage-titel">Titel</label>
              <Input id="umfrage-titel" ref={(el) => { titelFeld.current = el?.input ?? null; }} data-rolle="umfrage-titel"
                value={entwurf.titel} maxLength={200} status={entwurf.titel.trim() ? undefined : "error"}
                onChange={(e) => setze({ titel: e.target.value })} />
              {entwurf.titel.trim() ? null : <p className={s.fehler}>Die Umfrage braucht einen Titel.</p>}
            </div>
            <div className={s.feld}>
              <label className={s.feldTitel} htmlFor="umfrage-einleitung">Einleitung (freiwillig)</label>
              <Input.TextArea id="umfrage-einleitung" value={entwurf.einleitung} maxLength={5000} autoSize={{ minRows: 2, maxRows: 8 }}
                placeholder="Worum geht es, wie lange dauert es?" onChange={(e) => setze({ einleitung: e.target.value })} />
            </div>
            <div className={s.feld}>
              <label className={s.feldTitel} htmlFor="umfrage-abschluss">Abschluss (freiwillig)</label>
              <Input.TextArea id="umfrage-abschluss" value={entwurf.abschluss} maxLength={5000} autoSize={{ minRows: 1, maxRows: 6 }}
                placeholder="Steht nach dem Absenden, z. B. ein Dank." onChange={(e) => setze({ abschluss: e.target.value })} />
            </div>
            <div className={s.feld}>
              <label className={s.feldTitel} htmlFor="umfrage-frist">Endet am (freiwillig)</label>
              <Input id="umfrage-frist" type="datetime-local" value={entwurf.frist} style={{ maxWidth: 260 }}
                status={fristAusFeld(entwurf.frist) === undefined ? "error" : undefined}
                onChange={(e) => setze({ frist: e.target.value })} />
              <p className={s.neben}>Ohne Datum endet die Umfrage, wenn du sie schließt.</p>
            </div>
          </section>

          {fragen.map((f, i) => (
            <FrageKarte
              key={f.id}
              frage={f}
              nummer={nummern[i]}
              erste={i === 0}
              letzte={i === fragen.length - 1}
              gesperrt={gesperrt}
              probleme={zeigeProbleme || status === "offen" ? problemeJe.get(f.id) ?? [] : []}
              onAendern={(neu) => setzeFragen((alt) => alt.map((x) => (x.id === f.id ? neu : x)))}
              onArtWechseln={() => setArtWahl({ zweck: "wechseln", frageId: f.id })}
              onHoch={() => {
                fokus.current = { frageId: f.id, rolle: i - 1 === 0 ? "nach-unten" : "nach-oben" };
                setzeFragen((alt) => verschiebe(alt, alt.findIndex((x) => x.id === f.id), -1));
              }}
              onRunter={() => {
                fokus.current = { frageId: f.id, rolle: i + 1 === fragen.length - 1 ? "nach-oben" : "nach-unten" };
                setzeFragen((alt) => verschiebe(alt, alt.findIndex((x) => x.id === f.id), 1));
              }}
              onDuplizieren={() => {
                const neu = dupliziere(fragen, i);
                fokus.current = { frageId: neu[i + 1].id, rolle: "frage-titel" };
                setze({ fragen: neu });
              }}
              onLoeschen={() => {
                const vorher = fragen;
                setze({ fragen: entferne(fragen, i) });
                mitRueckgaengig(`${nummern[i] === null ? "Zwischenüberschrift" : `Frage ${nummern[i]}`} gelöscht.`, vorher);
              }}
            />
          ))}

          <div className={s.hinzufuegen}>
            <Button type="primary" data-rolle="frage-hinzufuegen" disabled={gesperrt || fragen.length >= MAX_FRAGEN}
              icon={<Icons8Ikone name="plus" groesse={16} />} onClick={() => setArtWahl({ zweck: "neu" })}>
              Frage hinzufügen
            </Button>
          </div>
          {gesperrt ? <p className={s.neben}>Neue Fragen gehen nur in einer Kopie, weil schon Antworten da sind.</p> : null}

          <div className={s.gefahr}>
            <Button danger type="text" loading={laeuft === "loeschen"} icon={<Icons8Ikone name="trash" groesse={16} />} onClick={loeschen}>
              Umfrage löschen
            </Button>
          </div>
        </div>

        <aside className={s.vorschauSpalte} aria-label="Vorschau">
          <Vorschau titel={entwurf.titel} einleitung={entwurf.einleitung} abschluss={entwurf.abschluss} fragen={fragen} />
        </aside>
      </div>

      <ArtWahl
        offen={artWahl !== null}
        titel={artWahl?.zweck === "wechseln" ? "Art wechseln" : "Frage hinzufügen"}
        aktuell={artWahlFrage?.art}
        onWahl={artGewaehlt}
        onAbbrechen={() => setArtWahl(null)}
      />
      <Teilen offen={teilen} onSchliessen={() => setTeilen(false)} umfrageId={umfrage.id} link={link} geheimnis={umfrage.geheimnis} status={status} />
    </div>
  );
}

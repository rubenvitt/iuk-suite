"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, App, Button, ConfigProvider, Input, Segmented, type ThemeConfig } from "antd";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { useRueckgaengig } from "@/core/rueckgaengig/Rueckgaengig";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { Statuschip } from "@/core/status/Statuschip";
import { zeitFormat } from "@/core/zeit";
import { randomId } from "@/core/zufallsId";
import {
  umfrageDuplizieren, umfrageLoeschen, umfrageOeffnen, umfrageSchliessen, umfrageSpeichern,
} from "../../_actions/umfrage";
import {
  artWechseln, aufStrukturZurueck, dupliziere, entferne, fragenNummern, MIT_OPTIONEN, neueFrage, speicherbarOffen,
  strukturVerlust, verschiebe, zurueckgehaltenerInhalt,
} from "../../_lib/umfrage/baukasten";
import { bereitZumOeffnen, type Problem } from "../../_lib/umfrage/bereit";
import { umfrageSignatur } from "../../_lib/umfrage/eingabe";
import { fragenSchema, MAX_FRAGEN, MIN_UEBER_MAX, strukturSignatur, type Frage, type FrageArt } from "../../_lib/umfrage/fragen";
import {
  antwortenText, auswertungText, NEUE_UMFRAGE_TITEL, STRUKTUR_GESPERRT, UMFRAGE_STATUS_TITEL, UMFRAGE_STATUS_TON,
} from "../../_lib/umfrage/oberflaeche";
import { effektiverUmfrageStatus, type UmfrageStatus } from "../../_lib/umfrage/zustand";
import { fristAlsFeld, fristAusFeld } from "../../_lib/wahl/oberflaeche";
import { ArtWahl } from "./ArtWahl";
import { FrageKarte } from "./FrageKarte";
import { LinkKnopf } from "../LinkKnopf";
import { Teilen } from "./Teilen";
import { useAutospeichern, type Speicherstand, type Vorbereitet } from "./useAutospeichern";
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
  /** Der gespeicherte Zustand; mit der Frist aus dem Baukasten ergibt er, was nach dem Speichern gilt (wie der Server). */
  gespeicherterStatus: UmfrageStatus;
  geheimnis: string;
};

/** Der bearbeitete Stand. Die Frist bleibt als Feldtext, bis sie gespeichert wird (halb getippt ist kein Fehler). */
type Entwurf = { titel: string; einleitung: string; abschluss: string; fragen: Frage[]; frist: string };
/** Was an `umfrageSpeichern` geht. */
type Daten = { titel: string; einleitung: string; abschluss: string; fragen: Frage[]; frist: number | null };

/**
 * Merker in der Sitzung für einen Stand, der nicht ankam. Ein Wechsel im Modul (App Router) kennt kein
 * `beforeunload`; geht der letzte Lauf beim Abbau schief, bietet der nächste Besuch den Stand wieder an.
 *
 * `basis` ist die Signatur des Server-Stands, auf dem der Entwurf aufbaut (`umfrageSignatur`, normalisiert wie
 * der Server speichert). Angeboten wird nur, wenn der Server noch genau dort steht — sonst ging es inzwischen
 * weiter (anderer Tab, Speichern beim Abbau), und der Merker verfällt still.
 */
type Gemerkt = { entwurf: Entwurf; basis: string | null };

export function entwurfSchluessel(umfrageId: string): string {
  return `abstimmen:baukasten:${umfrageId}`;
}

function leseGemerkt(umfrageId: string): Gemerkt | null {
  try {
    const roh = window.sessionStorage.getItem(entwurfSchluessel(umfrageId));
    if (!roh) return null;
    const g = JSON.parse(roh) as { entwurf?: Partial<Entwurf>; basis?: unknown };
    const e = g.entwurf;
    if (!e || typeof e.titel !== "string" || !Array.isArray(e.fragen) || typeof g.basis !== "string") return null;
    return {
      entwurf: { titel: e.titel, einleitung: e.einleitung ?? "", abschluss: e.abschluss ?? "", fragen: e.fragen, frist: e.frist ?? "" },
      basis: g.basis,
    };
  } catch {
    return null;
  }
}

function merke(umfrageId: string, g: Gemerkt | null) {
  try {
    if (g) window.sessionStorage.setItem(entwurfSchluessel(umfrageId), JSON.stringify(g));
    else window.sessionStorage.removeItem(entwurfSchluessel(umfrageId));
  } catch {
    // Privater Modus oder voller Speicher: der Merker ist ein Netz, kein Versprechen.
  }
}

/** Signatur eines Entwurfs wie der Server ihn ablegen würde; `null`, wenn er so nicht ankäme (dann zählt er als anders). */
function entwurfSignatur(e: Entwurf): string | null {
  const frist = fristAusFeld(e.frist);
  return frist === undefined ? null : umfrageSignatur({ ...e, frist });
}

/** 44px je Segment am Telefon (WCAG 2.5.5, Falle 4) — per Token, nicht per CSS (Vorbild `kommplan/_ui/editor/Kopfleiste.tsx`). */
const UMSCHALTER_DICHTE: ThemeConfig = { components: { Segmented: { controlHeight: 48 } } };
// zeitFormat löst die Zone erst beim Formatieren auf — auf Modulebene erlaubt (CLAUDE.md, „Zeitzone“).
const UHR = zeitFormat("de-DE", { hour: "2-digit", minute: "2-digit" });
const KEINE_VERBINDUNG = "Das ging nicht. Prüf deine Verbindung und versuch es noch einmal.";

/** Kurz und in fester Mindestbreite, damit die Zeile nicht springt (Vorbild Kommunikationspläne). */
function statusText(z: Speicherstand, inhaltWartet: boolean): string {
  switch (z.status) {
    case "gespeichert":
      if (inhaltWartet) return "Nicht alles gespeichert";
      return z.um === null ? "Gespeichert" : `Gespeichert ${UHR.format(z.um)}`;
    case "ungespeichert": return "Ungespeichert";
    case "speichert": return "Speichert …";
    case "wartet": return "Ungespeichert";
    case "fehler": return "Nicht gespeichert";
  }
}

/**
 * Was von diesem Stand hinausgeht — oder in Worten, warum gerade nichts. Eine OFFENE Umfrage nimmt der Server
 * nur fertig an (`umfrageSpeichern`, geprüft mit der neuen Frist); Leeres hält dort nur sich selbst zurück
 * (`speicherbarOffen` gegen den zuletzt gespeicherten Stand `basis`), alles andere geht hinaus.
 */
function vorbereiten(e: Entwurf, gespeicherterStatus: UmfrageStatus, basis: Frage[], jetzt: number): Vorbereitet<Daten> {
  if (!e.titel.trim()) return { grund: "Gib der Umfrage einen Titel." };
  const frist = fristAusFeld(e.frist);
  if (frist === undefined) return { grund: "Gib bei der Frist Datum und Uhrzeit an." };
  const r = fragenSchema.safeParse(e.fragen);
  if (!r.success) {
    const stelle = r.error.issues[0]?.path[0];
    const nr = typeof stelle === "number" ? fragenNummern(e.fragen)[stelle] : null;
    const wo = nr ? `Bei Frage ${nr}` : "Bei einer Frage";
    return {
      grund: r.error.issues[0]?.message === MIN_UEBER_MAX
        ? `${wo} ist der kleinste Wert größer als der größte.`
        : `${wo} fehlen Optionen zur Auswahl, oder ein Text ist zu lang.`,
    };
  }
  let fragen = e.fragen;
  if (effektiverUmfrageStatus({ status: gespeicherterStatus, frist }, jetzt) === "offen") {
    fragen = speicherbarOffen(e.fragen, basis);
    const problem = bereitZumOeffnen(fragen)[0];
    if (problem) return { grund: problem.text };
  }
  return { daten: { titel: e.titel, einleitung: e.einleitung, abschluss: e.abschluss, fragen, frist } };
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
 * Der Weg zur geänderten Fassung ist „Duplizieren“. Kommt die erste Antwort, während hier gebaut wird, lehnt der
 * Server die Struktur ab; „Strukturänderungen verwerfen“ setzt den Stand auf die Server-Struktur zurück und
 * behält Texte und Pflicht (`aufStrukturZurueck`).
 */
export function Baukasten({ umfrage, antworten, link }: { umfrage: BaukastenUmfrage; antworten: number; link: string }) {
  const { message, modal } = App.useApp();
  const { melde, schliesse } = useRueckgaengig();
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
  /** Wohin der Fokus nach dem nächsten Rendern geht (neue, verschobene, nachrückende Karte); `frageId: null` = die Seite. */
  const fokus = useRef<{ frageId: string | null; rolle: string } | null>(null);
  const titelFeld = useRef<HTMLInputElement>(null);
  /** Die eigenen Meldungen: „Rückgängig“ ändert nur den Stand hier, nach dem Verlassen liefe es ins Leere. */
  const meldungen = useRef(new Set<string>());
  useEffect(() => {
    const eigene = meldungen.current;
    return () => { for (const m of eigene) schliesse(m); };
  }, [schliesse]);
  /** Der zuletzt angekommene Fragenstand: gegen ihn hält `speicherbarOffen` Leeres zurück. */
  const [basis, setBasis] = useState<Frage[]>(umfrage.fragen);
  /** Ein Stand aus der Sitzung, der beim letzten Besuch nicht ankam. Solange er angeboten wird, merkt sich nichts Neues. */
  const [angebot, setAngebot] = useState<Entwurf | null>(null);
  const angebotOffen = useRef(false);
  /** Signatur des Server-Stands, auf dem der Baukasten gerade aufbaut (geladen bzw. zuletzt gespeichert). */
  const geladenSignatur = useMemo(
    () => umfrageSignatur({ titel: umfrage.titel, einleitung: umfrage.einleitung, abschluss: umfrage.abschluss, fragen: umfrage.fragen, frist: umfrage.frist }),
    [umfrage.titel, umfrage.einleitung, umfrage.abschluss, umfrage.fragen, umfrage.frist],
  );
  const serverSignatur = useRef(geladenSignatur);
  useEffect(() => { serverSignatur.current = geladenSignatur; }, [geladenSignatur]);
  /** Der Stand für Aufrufe nach dem Abbau (Speichern beim Verlassen). */
  const entwurfRef = useRef(entwurf);
  useEffect(() => { entwurfRef.current = entwurf; }, [entwurf]);
  const [frischAngelegt] = useState(() => umfrage.titel === NEUE_UMFRAGE_TITEL && umfrage.fragen.every((f) => f.titel === ""));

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

  // Offen: Leeres bleibt nur hier, bis es Text hat (gespeichert wird ohne es). Hängt daran mehr als Leeres
  // (`zurueckgehaltenerInhalt`), ist „Gespeichert“ nicht wahr und der Browser fragt beim Verlassen nach.
  const zurueckgehalten = useMemo(
    () => status === "offen" && JSON.stringify(speicherbarOffen(fragen, basis)) !== JSON.stringify(fragen),
    [status, fragen, basis],
  );
  const inhaltWartet = useMemo(() => zurueckgehalten && zurueckgehaltenerInhalt(fragen, basis), [zurueckgehalten, fragen, basis]);

  const { stand, jetzt } = useAutospeichern<Entwurf, Daten>({
    wert: entwurf,
    ruheMs: AUTOSPEICHERN_RUHE_MS,
    auchUngespeichert: inhaltWartet,
    vorbereite: (e) => vorbereiten(e, umfrage.gespeicherterStatus, basis, Date.now()),
    speichere: async (daten) => {
      const r = await umfrageSpeichern(umfrage.id, daten);
      if (r.ok) {
        // Auch nach dem Abbau: steht danach alles auf dem Server, verfällt der Merker hier, sonst baut er neu auf.
        const neu = umfrageSignatur(daten);
        serverSignatur.current = neu;
        const e = entwurfRef.current;
        const rest = vorbereiten(e, umfrage.gespeicherterStatus, daten.fragen, Date.now());
        const vollstaendig = "daten" in rest && JSON.stringify(rest.daten) === JSON.stringify(daten)
          && !(JSON.stringify(rest.daten.fragen) !== JSON.stringify(e.fragen) && zurueckgehaltenerInhalt(e.fragen, daten.fragen));
        merke(umfrage.id, vollstaendig ? null : { entwurf: e, basis: neu });
        setBasis(daten.fragen);
        return { ok: true };
      }
      // Kam inzwischen eine Antwort (Struktur gesperrt) oder ging der Zustand weiter: die Seite neu lesen.
      router.refresh();
      return { ok: false, fehler: r.fehler };
    },
  });

  // Probleme einer offenen Umfrage erst nach der Ruhezeit zeigen, nicht bei jedem Enter (kein roter Blitz).
  const fragenSchluessel = JSON.stringify(fragen);
  const [ruhigerStand, setRuhigerStand] = useState(fragenSchluessel);
  useEffect(() => {
    const uhr = setTimeout(() => setRuhigerStand(fragenSchluessel), AUTOSPEICHERN_RUHE_MS);
    return () => clearTimeout(uhr);
  }, [fragenSchluessel]);
  const ruhig = ruhigerStand === fragenSchluessel;

  // ZUERST deklariert: ein gemerkter Stand wird angeboten, bevor der Merker darunter etwas überschreibt.
  useEffect(() => {
    const gemerkt = leseGemerkt(umfrage.id);
    if (!gemerkt) return;
    // Verloren ist nur, was auf GENAU diesem Server-Stand aufbaut und von ihm abweicht — normalisiert verglichen
    // (der Server trimmt und ordnet die Schlüssel), sonst erschiene das Angebot nach jedem Speichern.
    const echterVerlust = geladenSignatur !== null && gemerkt.basis === geladenSignatur
      && entwurfSignatur(gemerkt.entwurf) !== geladenSignatur;
    if (!echterVerlust) {
      merke(umfrage.id, null);
      return;
    }
    angebotOffen.current = true;
    // Ein Nachrender nach der Hydration, absichtlich: `sessionStorage` gibt es nur im Browser; schon beim ersten
    // Rendern gelesen, wiche das Server-HTML ab (Muster der Entwurfs-Wiederherstellung in `feedback/…/Zettel.tsx`).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAngebot(gemerkt.entwurf);
    // Nur beim Aufbau: ein Neulesen der Seite (router.refresh) bietet nichts neu an.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [umfrage.id]);

  const unvollstaendig = stand.status !== "gespeichert" || inhaltWartet;
  useEffect(() => {
    if (angebotOffen.current) return;
    merke(umfrage.id, unvollstaendig ? { entwurf, basis: serverSignatur.current } : null);
  }, [umfrage.id, entwurf, unvollstaendig, angebot, basis]);

  // Eine frisch angelegte Umfrage beginnt mit dem Titel im Fokus, markiert zum Überschreiben — nur beim Aufbau.
  useEffect(() => {
    if (frischAngelegt) titelFeld.current?.select();
  }, [frischAngelegt]);

  useEffect(() => {
    const ziel = fokus.current;
    if (!ziel) return;
    fokus.current = null;
    const karte = ziel.frageId === null ? "" : `[data-frage-id="${CSS.escape(ziel.frageId)}"] `;
    document.querySelector<HTMLElement>(`${karte}[data-rolle="${ziel.rolle}"]`)?.focus();
  }, [fragen]);

  /** Jede Bearbeitung. Wer weiterschreibt, statt wiederherzustellen, hat entschieden: das Angebot verfällt. */
  function bearbeite(f: (e: Entwurf) => Entwurf) {
    if (angebotOffen.current) {
      angebotOffen.current = false;
      setAngebot(null);
    }
    setEntwurf(f);
  }
  const setze = (teil: Partial<Entwurf>) => bearbeite((e) => ({ ...e, ...teil }));
  const setzeFragen = (f: (alt: Frage[]) => Frage[]) => bearbeite((e) => ({ ...e, fragen: f(e.fragen) }));

  function angebotAnnehmen() {
    if (angebot) setEntwurf(angebot);
    angebotOffen.current = false;
    setAngebot(null);
  }

  function angebotVerwerfen() {
    angebotOffen.current = false;
    merke(umfrage.id, null);
    setAngebot(null);
  }

  /** Die Struktur hier weicht von der des Servers ab, und er nimmt sie nicht mehr an (erste Antwort kam dazwischen). */
  const strukturKonflikt =
    (gesperrt || (stand.status === "fehler" && stand.meldung === STRUKTUR_GESPERRT)) &&
    strukturSignatur(fragen) !== strukturSignatur(umfrage.fragen);

  /**
   * Umkehrbares wirkt sofort und bietet „Rückgängig“ (README, Formulare 4); danach steht der Fokus in `fokusDanach`.
   * `zurueck` rechnet auf dem Stand beim KLICK, nicht beim Anbieten — was seither dazukam, bleibt.
   */
  function mitRueckgaengig(text: string, zurueck: (alt: Frage[]) => Frage[], fokusDanach?: string) {
    const schluessel = `rueckgaengig-${randomId()}`;
    meldungen.current.add(schluessel);
    melde(text, () => {
      if (fokusDanach) fokus.current = { frageId: fokusDanach, rolle: "frage-titel" };
      setzeFragen(zurueck);
    }, { schluessel });
  }

  function strukturVerwerfen() {
    const vorher = fragen;
    const verlust = strukturVerlust(fragen, umfrage.fragen);
    setzeFragen((alt) => aufStrukturZurueck(alt, umfrage.fragen));
    mitRueckgaengig(`Strukturänderungen verworfen. ${verlust}`, () => vorher);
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
    const fallenWeg = (alt.optionen?.length ?? 0) > 0 && !MIT_OPTIONEN.has(art);
    if (fallenWeg) mitRueckgaengig("Art gewechselt, die Optionen sind weg.", () => vorher, alt.id);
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
      // Die Kopie nimmt den gespeicherten Stand: erst speichern, was hier steht — und nur weiter, wenn das gelang.
      if (!(await jetzt())) {
        setAktionsFehler("Kopie nicht angelegt: deine letzten Änderungen sind noch nicht gespeichert, die Kopie hätte sie nicht.");
        return;
      }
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
        merke(umfrage.id, null);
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
              {statusText(stand, inhaltWartet)}
            </span>
          </span>
        }
        aktionen={
          <span className={s.kopfAktionen}>
            <LinkKnopf href={`/umfragen/${umfrage.id}/auswertung`} rolle="auswertung" leise={antworten === 0}
              icon={<Icons8Ikone name="bar-chart" groesse={16} />}>
              {auswertungText(antworten)}
            </LinkKnopf>
            <Button icon={<Icons8Ikone name="qr-code" groesse={16} />} onClick={() => setTeilen(true)}>Teilen</Button>
            <Button icon={<Icons8Ikone name="copy" groesse={16} />} loading={laeuft === "duplizieren"} onClick={() => void duplizieren()}>
              Duplizieren
            </Button>
            {hauptaktion}
          </span>
        }
      />

      <div className={s.bearbeitenSpalte} style={{ marginBlockEnd: 16 }}>
        {angebot ? (
          <Alert type="info" showIcon data-rolle="wiederherstellen"
            title="Ungespeicherte Änderungen wiederherstellen?"
            description="Beim letzten Besuch kamen Änderungen an dieser Umfrage nicht an; sie stehen noch in diesem Browser. Wiederherstellen ersetzt, was jetzt hier steht. Schreibst du weiter, verfällt das Angebot."
            action={
              <span className={s.statuszeile}>
                <Button type="primary" onClick={angebotAnnehmen}>Wiederherstellen</Button>
                <Button onClick={angebotVerwerfen}>Verwerfen</Button>
              </span>
            } />
        ) : null}
        {strukturKonflikt ? (
          <Alert type="warning" showIcon data-rolle="strukturkonflikt"
            title="Inzwischen gibt es Antworten — neue Fragen, Optionen oder Arten nimmt die Umfrage nicht mehr an."
            description={`Beim Verwerfen: ${strukturVerlust(fragen, umfrage.fragen)} Texte, Pflicht und Reihenfolge der übrigen bleiben, wie du sie geschrieben hast. Für mehr dupliziere die Umfrage danach.`}
            action={
              <Button type="primary" onClick={strukturVerwerfen}>
                Strukturänderungen verwerfen
              </Button>
            } />
        ) : stand.status === "fehler" ? (
          <Alert type="warning" showIcon data-rolle="speicherfehler"
            title={`Nicht gespeichert: ${stand.meldung}`}
            description="Deine Änderungen stehen noch hier auf der Seite."
            action={<Button onClick={() => void jetzt()}>Erneut versuchen</Button>} />
        ) : null}
        {stand.status === "wartet" ? (
          <p className={s.neben} data-rolle="speicherhinweis">Noch nicht gespeichert: {stand.grund}</p>
        ) : null}
        {stand.status === "gespeichert" && zurueckgehalten ? (
          <p className={s.neben} data-rolle="zurueckgehalten">
            {inhaltWartet
              ? "Nicht alles gespeichert: eine Frage ist noch nicht vollständig (ohne Titel oder ohne Option mit Text) und wartet hier samt ihren Änderungen. Teilnehmende sehen bis dahin den gespeicherten Stand."
              : "Leeres bleibt hier im Baukasten, bis es Text hat. Teilnehmende sehen bis dahin den gespeicherten Stand."}
          </p>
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
              <label className={`${s.feldTitel} ${s.pflicht}`} htmlFor="umfrage-titel">Titel</label>
              <Input id="umfrage-titel" aria-required="true" ref={(el) => { titelFeld.current = el?.input ?? null; }} data-rolle="umfrage-titel"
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
              probleme={zeigeProbleme || (status === "offen" && ruhig) ? problemeJe.get(f.id) ?? [] : []}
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
                const nachbar = fragen[i + 1] ?? fragen[i - 1];
                fokus.current = nachbar ? { frageId: nachbar.id, rolle: "frage-titel" } : { frageId: null, rolle: "frage-hinzufuegen" };
                setze({ fragen: entferne(fragen, i) });
                // Nur die gelöschte Frage kommt zurück, an ihre Stelle — Änderungen an anderen seither bleiben.
                mitRueckgaengig(`${nummern[i] === null ? "Zwischenüberschrift" : `Frage ${nummern[i]}`} gelöscht.`, (alt) =>
                  alt.some((x) => x.id === f.id) ? alt : [...alt.slice(0, i), f, ...alt.slice(i)], f.id);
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

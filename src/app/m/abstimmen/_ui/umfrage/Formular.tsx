"use client";

import "../oeffentlich.css";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { TURNSTILE_AKTIONEN, TURNSTILE_FELD } from "@/core/turnstile/aktionen";
import { Turnstile } from "@/core/turnstile/Turnstile";
import { antwortAbgeben } from "../../_actions/umfrage";
import { MAX_TEXT_KURZ, MAX_TEXT_LANG, pruefeAntworten, SONSTIGES } from "../../_lib/umfrage/antworten";
import type { Frage } from "../../_lib/umfrage/fragen";
import s from "../../u/umfrage.module.css";

/*
 * DAS UMFRAGEFORMULAR — die öffentliche Seite `/u/<geheimnis>` und, mit `vorschau`, die Live-Vorschau im
 * Baukasten der Verwaltung. EINE Komponente für beides, damit die Vorschau zeigt, was Teilnehmende sehen.
 *
 * Darum: kein antd (Routenbudget der öffentlichen Seite, Falle 1 und 7), keine Serverabhängigkeit außer der
 * Action, die direkt importiert wird (Falle 9). Das globale `oeffentlich.css` (`--ab-*`, hell/dunkel über
 * `data-theme`) zieht die Komponente selbst, damit die Vorschau auch in der Verwaltung ihre Farben hat.
 *
 * Geprüft wird HIER mit derselben Funktion wie auf dem Server (`pruefeAntworten`): die Meldung steht sofort an
 * der Frage, der Fokus springt zur ersten Lücke (README, Formulare 1 und 2). Der Server prüft trotzdem.
 */

/**
 * DIE ZUSAGE ÜBER DEM KNOPF — eine Aussage über Server-Verhalten: gespeichert werden nur die geprüften
 * Antworten und der Kalendertag (`antwortZeile`, Spalte `tag`), keine Uhrzeit, keine IP (die IP nur im
 * flüchtigen `RateLimiter`), kein Konto. Wer an `antwortAbgeben` oder am Schema etwas ändert, das eins davon
 * festhält, ändert DIESEN Satz (Wortlaut wie im Abendzettel, `feedback-oeffentliche-ansicht.md` §3.9).
 */
export const ZUSAGE = "Anonym — kein Name, kein Gerät, keine Uhrzeit.";

const HONIGTOPF_FELD = "webseite";
const NICHTS_BEANTWORTET = "Bitte beantworte mindestens eine Frage.";
const KEINE_VERBINDUNG = "Deine Antworten sind nicht angekommen. Prüf deine Verbindung und tippe noch einmal auf „Antworten absenden“.";

/** Der Merker im Browser: hier wurde schon geantwortet. Die Datenbank weiß davon nichts. */
export function merkerSchluessel(geheimnis: string): string {
  return `abstimmen:teilgenommen:${geheimnis}`;
}

export type FormularProps = {
  fragen: Frage[];
  einleitung: string;
  abschluss: string;
  /** Vorschau im Baukasten: prüft und zeigt den Abschluss, sendet aber nie und merkt sich nichts. */
  vorschau?: boolean;
  /** Das Geheimnis aus dem Link; ohne es (Vorschau) wird nichts gesendet. */
  geheimnis?: string;
  /** Site-Key, wenn Turnstile aktiv ist (`turnstileSiteKey`). */
  siteKey?: string | null;
};

/** Was die Eingaben halten, bevor `pruefeAntworten` daraus Antworten macht. */
type Eingabe = string | string[] | boolean | number;

type Phase = "ausfuellen" | "senden" | "fertig";

function leseMerker(geheimnis: string): boolean {
  try {
    return window.localStorage.getItem(merkerSchluessel(geheimnis)) !== null;
  } catch {
    return false;
  }
}

function setzeMerker(geheimnis: string) {
  try {
    window.localStorage.setItem(merkerSchluessel(geheimnis), "1");
  } catch {
    // Privater Modus oder voller Speicher: der Merker ist eine Höflichkeit, kein Schutz.
  }
}

function abonniereSpeicher(melde: () => void): () => void {
  window.addEventListener("storage", melde);
  return () => window.removeEventListener("storage", melde);
}

/** Die Eingaben in die Form, die `pruefeAntworten` (und der Server) erwartet. Leeres fehlt. */
function rohAntworten(fragen: Frage[], werte: Record<string, Eingabe>, sonst: Record<string, string>): Record<string, unknown> {
  const roh: Record<string, unknown> = {};
  for (const f of fragen) {
    if (!Object.hasOwn(werte, f.id)) continue;
    const v = werte[f.id];
    if ((f.art === "einfach" || f.art === "liste") && v === SONSTIGES) {
      roh[f.id] = { option: SONSTIGES, sonstiges: sonst[f.id] ?? "" };
    } else if (f.art === "zahl" && typeof v === "string") {
      if (v.trim() === "") continue;
      // Unlesbares geht als Text weiter: die Prüfung meldet dann „Bitte gib eine Zahl ein.“
      roh[f.id] = leseZahl(v) ?? v;
    } else {
      roh[f.id] = v;
    }
  }
  return roh;
}

/**
 * Eine getippte Zahl, wie man sie in Deutschland schreibt: Komma als Dezimaltrenner („2,5“), Punkt oder
 * Leerzeichen als Tausendertrenner („1.000“, „1 000“, „1.000,5“). Ein einzelner Punkt mit anderer Stellenzahl
 * dahinter („2.5“) bleibt Dezimalpunkt. Nicht eindeutig Lesbares → `null`, nie still eine andere Zahl.
 */
export function leseZahl(text: string): number | null {
  const t = text.replace(/[\s\u00a0\u202f]/g, "");
  let kanon: string | null = null;
  if (t.includes(",")) {
    if (/^[-+]?[1-9]\d{0,2}(\.\d{3})+,\d+$/.test(t) || /^[-+]?\d*,\d+$/.test(t) || /^[-+]?\d+,$/.test(t)) {
      kanon = t.replace(/\./g, "").replace(",", ".");
    }
  } else if (/^[-+]?[1-9]\d{0,2}(\.\d{3})+$/.test(t)) {
    kanon = t.replace(/\./g, "");
  } else if (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) {
    kanon = t;
  }
  if (kanon === null) return null;
  const n = Number(kanon);
  return Number.isFinite(n) ? n : null;
}

function mehrfachHinweis(f: Frage): string {
  const { min, max } = f;
  if (min !== undefined && max !== undefined) return min === max ? `Wähle genau ${min}.` : `Wähle ${min} bis ${max}.`;
  if (min !== undefined) return `Wähle mindestens ${min}.`;
  if (max !== undefined) return max === 1 ? "Wähle eins." : `Wähle bis zu ${max}.`;
  return "Mehrere möglich.";
}

function zahlHinweis(f: Frage): string | null {
  if (f.min !== undefined && f.max !== undefined) return `Eine Zahl von ${f.min} bis ${f.max}.`;
  if (f.min !== undefined) return `Eine Zahl ab ${f.min}.`;
  if (f.max !== undefined) return `Eine Zahl bis ${f.max}.`;
  return null;
}

/** Erst nach Rücksicht auf „weniger Bewegung“ weich scrollen. */
function sanft(): ScrollBehavior {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

/**
 * Das Formular: Fragen untereinander, große Tippflächen, Meldungen an der Frage, danach der Abschlusstext.
 * „Neu“ baut es frisch auf (Vorschau neu starten) — samt leerem Zustand.
 */
export function Formular(props: FormularProps) {
  const [runde, setRunde] = useState(0);
  return <FormularRunde key={runde} {...props} neu={() => setRunde((r) => r + 1)} />;
}

function FormularRunde({ fragen, einleitung, abschluss, vorschau = false, geheimnis, siteKey, neu }: FormularProps & { neu: () => void }) {
  const [werte, setWerte] = useState<Record<string, Eingabe>>({});
  const [sonst, setSonst] = useState<Record<string, string>>({});
  const [fehler, setFehler] = useState<Record<string, string>>({});
  const [meldung, setMeldung] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("ausfuellen");
  const [trotzdem, setTrotzdem] = useState(false);
  const [abgelehnt, setAbgelehnt] = useState(0);

  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const honigRef = useRef<HTMLInputElement>(null);
  const endeRef = useRef<HTMLHeadingElement>(null);

  const merkbar = !vorschau && !!geheimnis;
  // Beim Server-Rendern und in der Hydration kein Merker: erst der Browser weiß davon (kein Hydrationsbruch).
  const gemerkt = useSyncExternalStore(
    abonniereSpeicher,
    () => (merkbar ? leseMerker(geheimnis!) : false),
    () => false,
  );

  useEffect(() => {
    if (phase === "fertig") endeRef.current?.focus();
  }, [phase]);

  function setze(frageId: string, wert: Eingabe | undefined) {
    setWerte((alt) => {
      const neu = { ...alt };
      if (wert === undefined) delete neu[frageId];
      else neu[frageId] = wert;
      return neu;
    });
    setMeldung(null);
    if (fehler[frageId]) {
      setFehler((alt) => {
        const neu = { ...alt };
        delete neu[frageId];
        return neu;
      });
    }
  }

  function setzeSonst(frageId: string, text: string) {
    setSonst((alt) => ({ ...alt, [frageId]: text }));
    if (fehler[frageId]) {
      setFehler((alt) => {
        const neu = { ...alt };
        delete neu[frageId];
        return neu;
      });
    }
  }

  /** Scrollt zur Frage und setzt den Fokus auf ihr erstes (bzw. gewähltes) Feld. */
  function springeZu(frageId: string | undefined) {
    const wurzel = formRef.current;
    if (!wurzel) return;
    const alle = Array.from(wurzel.querySelectorAll<HTMLElement>("[data-frage]"));
    const ziel = frageId === undefined ? alle[0] : alle.find((el) => el.dataset.frage === frageId);
    if (!ziel) return;
    ziel.scrollIntoView({ block: "center", behavior: sanft() });
    // Fehlt nur die eigene Angabe zu „Sonstiges“, gehört der Fokus in dieses Textfeld, nicht auf die Fläche.
    const feld =
      ziel.querySelector<HTMLElement>('input[id$="-sonstiges"]') ??
      ziel.querySelector<HTMLElement>("input:checked") ??
      ziel.querySelector<HTMLElement>("input:not([type=hidden]):not(:disabled), select, textarea");
    feld?.focus({ preventScroll: true });
  }

  function ersteLuecke(f: Record<string, string>): string | undefined {
    return fragen.find((x) => Object.hasOwn(f, x.id))?.id;
  }

  async function absenden(e: FormEvent) {
    e.preventDefault();
    if (phase !== "ausfuellen") return;
    setMeldung(null);

    const geprueft = pruefeAntworten(fragen, rohAntworten(fragen, werte, sonst));
    if (!geprueft.ok) {
      setFehler(geprueft.fehler);
      springeZu(ersteLuecke(geprueft.fehler));
      return;
    }
    setFehler({});
    if (Object.keys(geprueft.antworten).length === 0) {
      setMeldung(NICHTS_BEANTWORTET);
      springeZu(undefined);
      return;
    }

    if (vorschau || !geheimnis) {
      setPhase("fertig");
      return;
    }

    const fd = new FormData();
    fd.set("antworten", JSON.stringify(geprueft.antworten));
    fd.set(HONIGTOPF_FELD, honigRef.current?.value ?? "");
    const token = formRef.current?.querySelector<HTMLInputElement>(`input[name="${TURNSTILE_FELD}"]`)?.value;
    if (token) fd.set(TURNSTILE_FELD, token);

    setPhase("senden");
    try {
      const ergebnis = await antwortAbgeben(geheimnis, fd);
      if (ergebnis.ok) {
        setzeMerker(geheimnis);
        setPhase("fertig");
        return;
      }
      // Ein Turnstile-Token gilt nur einmal: nach jeder Ablehnung ein frisches.
      setAbgelehnt((n) => n + 1);
      setPhase("ausfuellen");
      const luecke = ergebnis.felder ? ersteLuecke(ergebnis.felder) : undefined;
      if (ergebnis.felder && luecke !== undefined) {
        setFehler(ergebnis.felder);
        springeZu(luecke);
      } else {
        // Meldungen zu Fragen, die hier nicht (mehr) stehen, hätten kein Ziel: dann die allgemeine Meldung.
        setMeldung(ergebnis.fehler);
      }
    } catch {
      setAbgelehnt((n) => n + 1);
      setMeldung(KEINE_VERBINDUNG);
      setPhase("ausfuellen");
    }
  }

  if (phase === "fertig") {
    return (
      <section className={s.ende} aria-labelledby={`${id}-ende`}>
        <AngekommenZeichen />
        <h2 className={s.endeTitel} id={`${id}-ende`} ref={endeRef} tabIndex={-1}>
          {vorschau ? "So endet die Umfrage." : "Deine Antworten sind angekommen."}
        </h2>
        {abschluss.trim() && <p className={s.endeText}>{abschluss}</p>}
        {vorschau && (
          <>
            <p className={s.vorschauHinweis}>Vorschau — es wurde nichts gesendet.</p>
            <button type="button" className={s.zweitknopf} onClick={neu}>
              Vorschau neu starten
            </button>
          </>
        )}
      </section>
    );
  }

  if (gemerkt && !trotzdem) {
    return (
      <section className={s.ende} aria-labelledby={`${id}-schon`}>
        <h2 className={s.endeTitel} id={`${id}-schon`}>
          Du hast schon teilgenommen.
        </h2>
        <p className={s.endeText}>
          Auf diesem Gerät wurden zu dieser Umfrage schon Antworten abgeschickt. Möchte hier noch jemand antworten, geht das trotzdem.
        </p>
        <button type="button" className={s.zweitknopf} onClick={() => setTrotzdem(true)}>
          Trotzdem noch einmal antworten
        </button>
      </section>
    );
  }

  const offen = Object.keys(fehler).length;
  const freitext = fragen.some((f) => f.art === "kurztext" || f.art === "langtext");
  const sendet = phase === "senden";

  return (
    <form ref={formRef} className={s.formular} onSubmit={absenden} noValidate aria-describedby={einleitung.trim() ? `${id}-einleitung` : undefined}>
      {einleitung.trim() && (
        <p className={s.einleitung} id={`${id}-einleitung`}>
          {einleitung}
        </p>
      )}

      <div className={s.fragen}>
        {fragen.map((f) =>
          f.art === "abschnitt" ? (
            <div key={f.id} className={s.abschnitt}>
              <h2 className={s.abschnittTitel}>{f.titel}</h2>
              {f.hilfe && <p className={s.hilfe}>{f.hilfe}</p>}
            </div>
          ) : (
            <FrageFeld
              key={f.id}
              frage={f}
              basis={`${id}-${f.id}`}
              wert={werte[f.id]}
              sonst={sonst[f.id] ?? ""}
              fehler={fehler[f.id]}
              setze={(w) => setze(f.id, w)}
              setzeSonst={(t) => setzeSonst(f.id, t)}
            />
          ),
        )}
      </div>

      {/* Honigtopf wie im Kummerkasten: für Menschen unsichtbar und nicht erreichbar, Bots füllen ihn. */}
      <div className={s.honigtopf} aria-hidden="true">
        <label htmlFor={`${id}-${HONIGTOPF_FELD}`}>Webseite</label>
        <input ref={honigRef} id={`${id}-${HONIGTOPF_FELD}`} name={HONIGTOPF_FELD} type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>

      <div className={s.fuss}>
        <p className={s.offen} aria-live="polite">
          {offen > 0 ? (offen === 1 ? "Bei einer Frage fehlt noch etwas." : `Bei ${offen} Fragen fehlt noch etwas.`) : ""}
        </p>
        {meldung && (
          <p className={s.meldung} role="alert">
            {meldung}
          </p>
        )}
        <p className={s.zusage}>
          {ZUSAGE}
          {freitext && " Schreib nichts, woran man dich erkennt."}
        </p>
        {siteKey && !vorschau ? <Turnstile siteKey={siteKey} aktion={TURNSTILE_AKTIONEN.umfrage} runde={abgelehnt} /> : null}
        <button type="submit" className={s.knopf} disabled={sendet} aria-busy={sendet}>
          {sendet ? "Wird gesendet …" : "Antworten absenden"}
        </button>
        {vorschau && <p className={s.vorschauHinweis}>Vorschau — es wird nichts gesendet.</p>}
      </div>
    </form>
  );
}

type FeldProps = {
  frage: Frage;
  basis: string;
  wert: Eingabe | undefined;
  sonst: string;
  fehler: string | undefined;
  setze: (wert: Eingabe | undefined) => void;
  setzeSonst: (text: string) => void;
};

/** Eine Frage: Kopf (Text, „Pflicht“, Hilfe), das passende Feld, darunter die Meldung. */
function FrageFeld({ frage: f, basis, wert, sonst, fehler, setze, setzeSonst }: FeldProps) {
  const hilfeId = `${basis}-hilfe`;
  const fehlerId = `${basis}-fehler`;
  const titelId = `${basis}-titel`;
  const zusatz = f.art === "mehrfach" ? mehrfachHinweis(f) : f.art === "zahl" ? zahlHinweis(f) : null;
  const hilfe = [f.hilfe, zusatz].filter(Boolean).join(" ");
  const beschrieben = [hilfe ? hilfeId : null, fehler ? fehlerId : null].filter(Boolean).join(" ") || undefined;
  const ungueltig = fehler ? true : undefined;
  const gruppe = f.art === "einfach" || f.art === "mehrfach" || f.art === "janein" || f.art === "skala";

  const kopf = (
    <>
      <span className={s.frageTitel} id={titelId}>
        {f.titel}
      </span>
      {f.pflicht && <span className={s.pflicht}>Pflicht</span>}
    </>
  );
  const unter = (
    <>
      {hilfe && (
        <p className={s.hilfe} id={hilfeId}>
          {hilfe}
        </p>
      )}
    </>
  );
  const meldung = fehler ? (
    <p className={s.fehler} id={fehlerId}>
      {fehler}
    </p>
  ) : null;

  const attr = { "aria-invalid": ungueltig, "aria-describedby": beschrieben } as const;

  let feld: ReactNode;
  switch (f.art) {
    case "einfach":
      feld = (
        <div className={s.liste}>
          {(f.optionen ?? []).map((o) => (
            <Flaeche key={o.id} typ="radio" name={basis} an={wert === o.id} attr={attr} onChange={() => setze(o.id)}>
              {o.text}
            </Flaeche>
          ))}
          {f.sonstiges && (
            <Flaeche typ="radio" name={basis} an={wert === SONSTIGES} attr={attr} onChange={() => setze(SONSTIGES)}>
              Sonstiges
            </Flaeche>
          )}
          {f.sonstiges && wert === SONSTIGES && <SonstigesFeld basis={basis} text={sonst} setze={setzeSonst} attr={attr} />}
        </div>
      );
      break;
    case "mehrfach": {
      const gewaehlt = Array.isArray(wert) ? wert : [];
      const voll = f.max !== undefined && gewaehlt.length >= f.max;
      feld = (
        <div className={s.liste}>
          {(f.optionen ?? []).map((o) => {
            const an = gewaehlt.includes(o.id);
            return (
              <Flaeche
                key={o.id}
                typ="checkbox"
                an={an}
                gesperrt={!an && voll}
                attr={attr}
                onChange={(jetzt) => {
                  // In Optionsreihenfolge, damit die Antwort nicht von der Tippreihenfolge abhängt.
                  const neu = (f.optionen ?? []).map((x) => x.id).filter((x) => (x === o.id ? jetzt : gewaehlt.includes(x)));
                  setze(neu.length ? neu : undefined);
                }}
              >
                {o.text}
              </Flaeche>
            );
          })}
        </div>
      );
      break;
    }
    case "janein":
      feld = (
        <div className={s.paar}>
          <Flaeche typ="radio" name={basis} an={wert === true} attr={attr} onChange={() => setze(true)} mitte>
            Ja
          </Flaeche>
          <Flaeche typ="radio" name={basis} an={wert === false} attr={attr} onChange={() => setze(false)} mitte>
            Nein
          </Flaeche>
        </div>
      );
      break;
    case "skala": {
      const bis = f.skala?.bis ?? 5;
      const links = f.skala?.links?.trim();
      const rechts = f.skala?.rechts?.trim();
      feld = (
        <div>
          <div className={s.skala} data-bis={bis}>
            {Array.from({ length: bis }, (_, i) => i + 1).map((n) => (
              <Flaeche key={n} typ="radio" name={basis} an={wert === n} attr={attr} onChange={() => setze(n)} mitte>
                {n}
                {n === 1 && links && <span className={s.srOnly}>{` – ${links}`}</span>}
                {n === bis && rechts && <span className={s.srOnly}>{` – ${rechts}`}</span>}
              </Flaeche>
            ))}
          </div>
          {(links || rechts) && (
            <div className={s.enden} aria-hidden="true">
              <span>{links ? `1 · ${links}` : ""}</span>
              <span>{rechts ? `${rechts} · ${bis}` : ""}</span>
            </div>
          )}
        </div>
      );
      break;
    }
    case "liste":
      feld = (
        <>
          <select
            id={`${basis}-feld`}
            className={s.auswahl}
            value={typeof wert === "string" ? wert : ""}
            onChange={(e) => setze(e.target.value === "" ? undefined : e.target.value)}
            {...attr}
          >
            <option value="">Bitte wählen …</option>
            {(f.optionen ?? []).map((o) => (
              <option key={o.id} value={o.id}>
                {o.text}
              </option>
            ))}
            {f.sonstiges && <option value={SONSTIGES}>Sonstiges …</option>}
          </select>
          {f.sonstiges && wert === SONSTIGES && <SonstigesFeld basis={basis} text={sonst} setze={setzeSonst} attr={attr} />}
        </>
      );
      break;
    case "kurztext":
      feld = (
        <>
          <input
            id={`${basis}-feld`}
            type="text"
            className={s.feld}
            value={typeof wert === "string" ? wert : ""}
            maxLength={MAX_TEXT_KURZ}
            autoComplete="off"
            enterKeyHint="next"
            onChange={(e) => setze(e.target.value === "" ? undefined : e.target.value)}
            {...attr}
          />
          <Rest text={wert} max={MAX_TEXT_KURZ} />
        </>
      );
      break;
    case "langtext":
      feld = (
        <>
          <textarea
            id={`${basis}-feld`}
            className={`${s.feld} ${s.lang}`}
            value={typeof wert === "string" ? wert : ""}
            maxLength={MAX_TEXT_LANG}
            rows={3}
            autoComplete="off"
            autoCapitalize="sentences"
            spellCheck
            onChange={(e) => setze(e.target.value === "" ? undefined : e.target.value)}
            {...attr}
          />
          <Rest text={wert} max={MAX_TEXT_LANG} />
        </>
      );
      break;
    case "zahl":
      feld = (
        <input
          id={`${basis}-feld`}
          type="text"
          // Ziffernblock, Komma als Dezimaltrenner (README, Formulare 3); mit erlaubtem Minus die volle Tastatur.
          inputMode={f.min !== undefined && f.min < 0 ? "text" : "decimal"}
          className={`${s.feld} ${s.zahl}`}
          value={typeof wert === "string" ? wert : ""}
          autoComplete="off"
          enterKeyHint="next"
          onChange={(e) => setze(e.target.value === "" ? undefined : e.target.value)}
          {...attr}
        />
      );
      break;
    case "datum":
      feld = (
        <input
          id={`${basis}-feld`}
          type="date"
          className={`${s.feld} ${s.datum}`}
          value={typeof wert === "string" ? wert : ""}
          onChange={(e) => setze(e.target.value === "" ? undefined : e.target.value)}
          {...attr}
        />
      );
      break;
    case "abschnitt":
      feld = null;
      break;
  }

  if (gruppe) {
    return (
      <fieldset className={s.frage} data-frage={f.id} data-fehler={fehler ? "" : undefined}>
        <legend className={s.kopf}>{kopf}</legend>
        {unter}
        {feld}
        {meldung}
      </fieldset>
    );
  }
  return (
    <div className={s.frage} data-frage={f.id} data-fehler={fehler ? "" : undefined}>
      <label className={s.kopf} htmlFor={`${basis}-feld`}>
        {kopf}
      </label>
      {unter}
      {feld}
      {meldung}
    </div>
  );
}

/** Eine Tippfläche um ein verstecktes Optionsfeld bzw. Kontrollkästchen. Form (Kreis/Kästchen) trägt den Zustand mit. */
function Flaeche({
  typ,
  name,
  an,
  gesperrt = false,
  mitte = false,
  attr,
  onChange,
  children,
}: {
  typ: "radio" | "checkbox";
  name?: string;
  an: boolean;
  gesperrt?: boolean;
  mitte?: boolean;
  attr: { "aria-invalid"?: true; "aria-describedby"?: string };
  onChange: (an: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className={mitte ? s.kachel : s.flaeche}>
      <input
        type={typ}
        className={s.srOnly}
        name={name}
        checked={an}
        disabled={gesperrt}
        onChange={(e) => onChange(e.target.checked)}
        {...attr}
      />
      {!mitte && (
        <span className={typ === "radio" ? s.kreis : s.kaestchen} aria-hidden="true">
          <svg viewBox="0 0 16 16" focusable="false">
            <path d="M3.5 8.5 6.5 11.5 12.5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      )}
      <span className={s.flaecheText}>{children}</span>
    </label>
  );
}

function SonstigesFeld({
  basis,
  text,
  setze,
  attr,
}: {
  basis: string;
  text: string;
  setze: (t: string) => void;
  attr: { "aria-invalid"?: true; "aria-describedby"?: string };
}) {
  return (
    <input
      type="text"
      className={`${s.feld} ${s.sonstiges}`}
      aria-label="Sonstiges: was meinst du?"
      placeholder="Was meinst du?"
      id={`${basis}-sonstiges`}
      value={text}
      maxLength={MAX_TEXT_KURZ}
      autoComplete="off"
      // Erscheint erst nach dem Antippen von „Sonstiges“ — dann soll man gleich tippen können.
      autoFocus
      onChange={(e) => setze(e.target.value)}
      {...attr}
    />
  );
}

/** „noch N Zeichen“ erst kurz vor der Grenze — Text, keine Warnfarbe (Abendzettel §3.7). */
function Rest({ text, max }: { text: Eingabe | undefined; max: number }) {
  const laenge = typeof text === "string" ? text.length : 0;
  if (laenge < max * 0.85) return null;
  const rest = max - laenge;
  return (
    <p className={s.rest} aria-live="polite">
      {rest === 0 ? "Das Feld ist voll." : rest === 1 ? "noch 1 Zeichen" : `noch ${rest} Zeichen`}
    </p>
  );
}

/** Ring und Haken in Graphit — kein Grün, kein Rot (wie bei der Stimmabgabe). */
function AngekommenZeichen() {
  return (
    <svg className={s.zeichen} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <circle cx="32" cy="32" r="30" strokeWidth="1.5" />
      <path className={s.zeichenHaken} d="M20 33.5 28.5 42 45 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

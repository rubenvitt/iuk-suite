"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { stimmzettelOeffnen } from "../_actions/wahl";
import type { StimmzettelDaten } from "../_lib/wahl/abfragen";
import { codeAusFragment } from "./fragment";
import { Rahmen, Zustand } from "./Rahmen";
import { warOhneAntwort } from "./ohneAntwort";
import { Stimmzettel, UNKLAR, UNKLAR_TEXT, WOHL_ANGEKOMMEN, WOHL_ANGEKOMMEN_TEXT } from "./Stimmzettel";
import { BEENDET, BENUTZT, ENDZUSTAENDE, NICHT_BEGONNEN, UNBEKANNT, istEndzustand } from "./zustaende";
import s from "./stimmzettel.module.css";

const LEER = "Bitte gib deinen Wahlcode ein.";

type Lage =
  | { art: "laedt" }
  | { art: "eingabe"; meldung: string | null }
  | { art: "zustand"; titel: string; code: string }
  | { art: "nachVerlorenerAntwort"; unklar: boolean }
  | { art: "ohneVerbindung"; code: string; herkunft: Herkunft }
  | { art: "zettel"; daten: StimmzettelDaten };

type Herkunft = "link" | "eingabe";

/**
 * DIE STIMMABGABE UNTER `/w`. Der Code kommt aus dem Fragment des Links (`/w#<CODE>`, `w/fragment.ts`) oder aus
 * dem Feld und erreicht den Server nur im Rumpf von `stimmzettelOeffnen` und `stimmeAbgeben` — kein Request trägt
 * ihn in Pfad oder Query, also nennt ihn kein Zugriffsprotokoll.
 *
 * Das Fragment verlässt die Adresszeile sofort (`replaceState`), noch bevor der Server gefragt wird: Zurück,
 * Teilen, Lesezeichen und Bildschirmfoto tragen den Code nicht weiter. Danach liegt er NUR im Speicher dieser
 * Seite. Neu laden zeigt darum das Eingabefeld — bewusst: jeder Ablage im Browser (sessionStorage) überlebte den
 * Code die Abgabe, auf einem fremden oder geteilten Handy. „Neu laden“ bei einer noch nicht begonnenen Wahl
 * fragt deshalb mit dem Code aus dem Speicher, statt die Seite neu zu laden.
 *
 * Der Server rendert nur die Kopfzeile: das Fragment sieht er nie. Actions direkt importiert (Falle 9).
 */
export function Wahlkabine() {
  const [lage, setLage] = useState<Lage>({ art: "laedt" });
  const [getippt, setGetippt] = useState("");
  // Nur die Antwort auf die jüngste Frage zählt (ein zweiter Link im selben Tab, Doppeltippen).
  const lauf = useRef(0);

  const oeffne = useCallback(async (code: string, herkunft: Herkunft) => {
    const nr = ++lauf.current;
    setLage({ art: "laedt" });
    let r: Awaited<ReturnType<typeof stimmzettelOeffnen>>;
    try {
      r = await stimmzettelOeffnen(code);
    } catch {
      if (nr === lauf.current) setLage({ art: "ohneVerbindung", code, herkunft });
      return;
    }
    if (nr !== lauf.current) return;
    // Neu geladen nach einer Abgabe ohne Antwort: „benutzt“ ist dann fast sicher die eigene Stimme (`ohneAntwort.ts`).
    if (!r.ok && (r.fehler === BENUTZT || r.fehler === BEENDET) && (await warOhneAntwort(code))) {
      if (nr === lauf.current) setLage({ art: "nachVerlorenerAntwort", unklar: r.fehler === BEENDET });
      return;
    }
    if (r.ok) setLage({ art: "zettel", daten: r.daten });
    // Getippt und unbekannt: die Meldung gehört ans Feld, das Getippte bleibt stehen.
    else if (herkunft === "eingabe" && (r.fehler === UNBEKANNT || !istEndzustand(r.fehler))) setLage({ art: "eingabe", meldung: r.fehler });
    else setLage({ art: "zustand", titel: istEndzustand(r.fehler) ? r.fehler : UNBEKANNT, code });
  }, []);

  useEffect(() => {
    function lies(erstesMal: boolean) {
      const code = codeAusFragment(window.location.hash);
      if (window.location.hash) {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      }
      if (code !== null) void oeffne(code, "link");
      else if (erstesMal) setLage({ art: "eingabe", meldung: null });
    }
    lies(true);
    const beiNeuemLink = () => lies(false);
    window.addEventListener("hashchange", beiNeuemLink);
    return () => window.removeEventListener("hashchange", beiNeuemLink);
  }, [oeffne]);

  function abschicken(e: FormEvent) {
    e.preventDefault();
    if (getippt.trim() === "") {
      setLage({ art: "eingabe", meldung: LEER });
      return;
    }
    void oeffne(getippt, "eingabe");
  }

  if (lage.art === "zettel") {
    const w = lage.daten;
    return (
      <Rahmen kicker="Geheime Wahl" titel={w.titel}>
        {w.beschreibung && <p className={s.beschreibung}>{w.beschreibung}</p>}
        <Stimmzettel
          key={w.code}
          code={w.code}
          wahlId={w.wahlId}
          art={w.art}
          plaetze={w.plaetze}
          kandidaten={w.kandidaten}
          oeffentlicherSchluessel={w.oeffentlicherSchluessel}
        />
      </Rahmen>
    );
  }

  if (lage.art === "zustand") {
    const { titel, code } = lage;
    const weg =
      titel === UNBEKANNT
        ? { text: "Code eingeben", onClick: () => setLage({ art: "eingabe", meldung: null }) }
        : titel === NICHT_BEGONNEN
          ? { text: "Neu laden", onClick: () => void oeffne(code, "link") }
          : undefined;
    return <Zustand titel={titel} text={ENDZUSTAENDE[titel]} weg={weg} />;
  }

  if (lage.art === "nachVerlorenerAntwort") {
    return lage.unklar ? (
      <Zustand titel={UNKLAR} text={UNKLAR_TEXT} />
    ) : (
      <Zustand titel={WOHL_ANGEKOMMEN} text={WOHL_ANGEKOMMEN_TEXT} />
    );
  }

  if (lage.art === "ohneVerbindung") {
    const { code, herkunft } = lage;
    return (
      <Zustand
        titel="Keine Verbindung."
        text="Der Stimmzettel ließ sich nicht laden. Prüf deine Verbindung und versuch es noch einmal."
        weg={{ text: "Noch einmal", onClick: () => void oeffne(code, herkunft) }}
      />
    );
  }

  if (lage.art === "eingabe") {
    const { meldung } = lage;
    return (
      <Rahmen kicker="Geheime Wahl" titel="Wahlcode eingeben">
        <p className="ab-text">
          Der Code steht auf deiner Karte unter dem QR-Code. Groß- und Kleinschreibung und Bindestriche sind egal.
        </p>
        {/* POST und kein `name` am Feld: wer vor dem JavaScript abschickt, schreibt den Code in keine Adresse. */}
        <form className={s.codeformular} method="post" onSubmit={abschicken} noValidate>
          <label className={s.feldLabel} htmlFor="wahlcode">
            Wahlcode
          </label>
          <input
            id="wahlcode"
            className={s.codefeld}
            value={getippt}
            onChange={(e) => setGetippt(e.target.value)}
            placeholder="z. B. K7QM-3XRP-9TDF"
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            maxLength={40}
            aria-invalid={meldung ? true : undefined}
            aria-describedby={meldung ? "wahlcode-meldung" : undefined}
          />
          {meldung && (
            <p className={s.feldMeldung} id="wahlcode-meldung" role="alert">
              {meldung}
            </p>
          )}
          <button type="submit" className={s.knopf}>
            Weiter
          </button>
        </form>
      </Rahmen>
    );
  }

  return (
    <Rahmen kicker="Geheime Wahl" titel="Stimmzettel wird geöffnet …">
      <noscript>
        <p className={s.meldung}>Zum Abstimmen braucht diese Seite JavaScript — deine Stimme wird im Browser verschlüsselt.</p>
      </noscript>
    </Rahmen>
  );
}

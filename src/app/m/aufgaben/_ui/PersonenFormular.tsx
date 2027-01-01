"use client";

import { useActionState, useContext, useEffect, useRef, useState } from "react";
import { AutoComplete, Button, Input } from "antd";
import { personAendernAction, personAnlegenAction, personenSucheAction } from "../actions";
import type { PersonRow } from "../_db/schema";
import { ROLLE_TEXT, fmtStunden, initialenAus } from "../_lib/anzeige";
import { ROLLEN } from "../_db/schema";
import { PERSONEN_SUCHE_MIN_ZEICHEN } from "../_lib/eingabe";
import { DatumFeld, WahlFeld } from "./Felder";
import { useFormularEntwurf, useVerwerfenBeiErfolg, WahlEntwurfKontext } from "./entwurf";
import { fingerabdruck } from "@/core/entwurf/ablage";
import { EntwurfHinweis } from "@/core/entwurf/EntwurfHinweis";
import { FORM_START, feldWert } from "../_lib/formState";
import { useFeldMarken } from "./useFeldMarken";
import { SPACE } from "@/core/theme/tokens";
import type { DirectoryPerson, DirectoryStatus } from "@/core/directory";
import { OHNE_FILTER } from "@/core/formular/auswahl";

/*
 * DIE PERSONENVERWALTUNG — ANLEGEN UND AENDERN (Aufgabe 14, Spec §4). Vorbild `RoutineFormular.tsx`:
 *
 *  1. `"use client"` STEHT IN ZEILE 1, VOR JEDEM KOMMENTAR.
 *  2. KEIN antd-`Form`/`Form.Item`. HIER STAND ZUSAETZLICH "KEIN antd-`Select`", begruendet mit
 *     "ein natives `<select>` bleibt im Vokabular dieser Datei: dieselbe \'kein zweites
 *     Formular-Muster im Modul\'-Ueberlegung wie bei den nativen Kontrollkaestchen in
 *     `RoutineFormular.tsx`". MIT DER FUENFTEN OBERFLAECHEN-RUNDE (2026-08-16) HAT SICH DIESE
 *     UEBERLEGUNG UMGEDREHT: seit `_ui/Felder.tsx` IST antd das Auswahl-Vokabular des Moduls, und
 *     ein natives `<select>` daneben waere jetzt das zweite Muster. Rolle und die zwei Datumsfelder
 *     laufen deshalb ueber `WahlFeld`/`DatumFeld`. Der Satz war nie falsch — nur seine
 *     Voraussetzung ist entfallen, und genau deshalb steht er hier weiter, statt still ersetzt zu
 *     werden.
 *  3. KEIN `@ant-design/icons`.
 *  4. `values` TRAEGT JEDES GESENDETE FELD ZURUECK (`personFormularGemeinsam` in `actions.ts`).
 *
 * EIN FORMULAR FUER ANLEGEN UND AENDERN: `person` UNGESETZT heisst "neu anlegen"
 * (`personAnlegenAction`, das `sub`-Feld ist ein echtes Eingabefeld), GESETZT heisst "aendern"
 * (`personAendernAction`, `sub` erscheint nur noch als READ-ONLY-Text). Der Aufrufer setzt bei einem
 * Wechsel des Ziels einen neuen `key`, damit `useActionState` mit einem frischen Startwert beginnt.
 *
 * WARUM `sub` NACH DEM ANLEGEN NICHT MEHR EDITIERBAR IST: der `sub` ist die Pocket-ID-Kennung, ueber
 * die `personFuerSeite` (`_lib/zugang.ts`) eine Sitzung auf genau diese Zeile abbildet. Ein
 * geaendertes `sub` haengte die GESAMTE Geschichte einer Person (Aufgaben, Nachweise, Verlauf) still
 * an eine andere Anmeldung um — "laut statt still" (Lehre 5 dieser Aufgabenreihe) verlangt hier eine
 * Entscheidung, keinen stillen Zugriff: das Feld verschwindet aus dem Formular, statt eine
 * Aenderung zuzulassen, die niemand beabsichtigt haben kann.
 *
 * WOHER DIE KOORDINATION DEN `sub` KENNT, OHNE ZU RATEN (Brief verlangt genau diese Begruendung):
 * die betroffene Person sieht ihren EIGENEN `sub` auf `_ui/NichtEingetragenSeite.tsx` (dem Ausgang
 * aus dem Modulzugang-ohne-Personen-Zeile-Fall) und gibt ihn muendlich oder schriftlich an die
 * Koordination weiter — die Koordination traegt hier NUR EIN, was sie von der betroffenen Person
 * bekommen hat, sie raet nichts.
 *
 * ── ZWEITE QUELLE SEIT DEM VERZEICHNIS-AUTOFILL (2026-08-15, Entwurf §6) ──────────────────────
 *
 * DER ABSATZ DARUEBER BLEIBT GUELTIG, ER IST NUR NICHT MEHR DER EINZIGE WEG. Ist ein
 * Personenverzeichnis hinterlegt (`core/directory`, Pocket ID `GET /api/admin/users`), sucht die
 * Koordination die Person nach NAMEN und uebernimmt `sub`, `name` und die daraus abgeleiteten
 * `initialen` aus dem Treffer. `rolle`, `sollMinutenTag` und der Zeitraum bleiben ihre Eingabe —
 * das Verzeichnis weiss davon nichts.
 *
 * DER RUECKFALLWEG IST PFLICHT, NICHT KUER, UND ER HAT ZWEI STUFEN:
 *
 *  a) KEIN VERZEICHNIS HINTERLEGT (`verzeichnisAktiv={false}`, aus `isDirectoryConfigured()` in
 *     `personen/page.tsx`) → das Textfeld von oben, unveraendert, samt seinem Hinweis. Eine
 *     Combobox, die nie Vorschlaege zeigt, waere eine Zusage, die die Oberflaeche nicht halten
 *     kann (Vorbild `feedback/_ui/Zuordnung.tsx`).
 *  b) VERZEICHNIS HINTERLEGT, ABER OHNE TREFFER ODER OHNE ANTWORT (`status: "error"` — abgelaufener
 *     API-Key, Zeitueberschreitung, 5xx) → das Suchfeld NIMMT DIE GETIPPTE KENNUNG TROTZDEM AN.
 *     Was im Feld steht, IST der abgeschickte Wert; nur ein Treffer aus der Liste ersetzt ihn.
 *     Ohne diese Stufe waere die Personenanlage genau dann unmoeglich, wenn der Identitaetsanbieter
 *     klemmt — und der Rueckfall aus a) griffe nicht, weil ein Key ja hinterlegt IST.
 *
 * DAS SICHTBARE FELD TRAEGT DEN `sub` SELBST — UND DAS IST DER UNTERSCHIED ZU
 * `feedback/_ui/Zuordnung.tsx`, WO EIN LESBARER WERT IM FELD STEHT UND DER `sub` VERSTECKT
 * MITFAEHRT. Dort heisst das Feld „Kennung oder E-Mail", eine UUID darin waere nicht pruefbar.
 * HIER heisst es „Konto-Kennung" (Wortliste der Suite, IDA-386): der `sub` ist genau das, was hineingehoert, wer die Person
 * ist steht eine Zeile tiefer im vorbelegten Namen, und die Zuordnung „Anzeigetext → `sub`" (samt
 * ihrer Kollisionsbehandlung bei gleichnamigen Konten) entfaellt ersatzlos. Ein verstecktes Feld
 * bleibt trotzdem noetig, weil antds `AutoComplete` kein `name` an sein inneres `<input>` reicht.
 *
 * DIE FELD-ID `#pf-sub` UEBERLEBT BEIDE ZWEIGE, und das ist eine Zusage, keine Nebensache: sie
 * traegt in a) das Textfeld und in b) das Suchfeld, in beiden Faellen nimmt sie eine getippte
 * Kennung entgegen. `e2e/aufgaben.spec.ts` („Leerer Start: der volle Rundlauf") tippt genau dorthin.
 */
/**
 * Ohne Verzoegerung liefe pro Tastendruck eine Server-Action — auf einem zehn Zeichen langen Namen
 * also zehn Abrufe fuer ein Ergebnis. Dieselbe Zahl wie in `feedback/_ui/Zuordnung.tsx`.
 */
const SUCHE_VERZOEGERUNG_MS = 250;

export function PersonenFormular({
  person,
  verzeichnisAktiv = false,
  sucheVerzoegerungMs,
  beiErfolg,
}: {
  person?: PersonRow;
  /**
   * Ist ein Personenverzeichnis hinterlegt? EIN BOOLEAN, KEINE LISTE: die Nutzerliste der
   * Organisation gehoert nicht in die Client-Nutzlast von `/personen`. Gesucht wird pro Anschlag,
   * serverseitig (`personenSucheAction`).
   */
  verzeichnisAktiv?: boolean;
  /** Nur fuer Tests herabsetzbar. */
  sucheVerzoegerungMs?: number;
  /**
   * Nach einer angenommenen Eingabe — die Schublade (`PersonenSchublade`) schliesst sich darauf.
   * Feuert genau einmal je neuem Erfolgszustand, nie fuer den Startzustand.
   */
  beiErfolg?: () => void;
}) {
  const action = person ? personAendernAction : personAnlegenAction;
  const [state, formAction, isPending] = useActionState(action, FORM_START);

  /*
   * DIE VORBELEGUNG AUS EINEM VERZEICHNISTREFFER — und warum sie ueber einen `key` laeuft.
   *
   * Jedes Feld dieses Formulars ist UNKONTROLLIERT (`defaultValue`), wie in jedem anderen Formular
   * des Moduls: React setzt sie nach einer abgeschlossenen Action selbst zurueck, und `values` aus
   * `personFormularGemeinsam` traegt bei einem Feldfehler jede Eingabe zurueck. Ein Treffer muss
   * `name`/`initialen` aber UEBERSCHREIBEN, und ein neuer `defaultValue` allein tut das nicht.
   *
   * Also ein Remount ueber den `key`. Die naheliegenden Alternativen sind in diesem Projekt beide
   * gesperrt: ein `useEffect`, der `setState` ruft, ist ein Lint-FEHLER
   * (`react-hooks/set-state-in-effect`) und blockiert die CI, ein Abgleich waehrend des Renderns
   * ebenfalls (`react-hooks/refs`) — dieselbe Lage, die `feedback/_ui/Zuordnung.tsx` ausfuehrlich
   * begruendet. Auf kontrollierte Felder umzustellen waere die groessere Aenderung und naehme
   * ausgerechnet das Zuruecksetzen nach der Action mit.
   *
   * DER ZAEHLER STEIGT BEIM ABSENDEN, nicht beim Ergebnis: sonst bliebe nach einer erfolgreichen
   * Anlage die eben gewaehlte Person im Formular stehen, und die naechste Anlage waere aus Versehen
   * dieselbe. Bei einem Feldfehler uebernimmt danach wieder `feldWert(state, …)`.
   */
  const [treffer, setTreffer] = useState<DirectoryPerson | null>(null);
  const [absendeZaehler, setAbsendeZaehler] = useState(0);
  // IDA-358: die Eingaben liegen auf dem Geraet, bis die Action sie angenommen hat.
  const formRef = useRef<HTMLFormElement>(null);
  const entwurf = useFormularEntwurf(formRef, person ? `aufgaben:person:${person.id}:${fingerabdruck(person)}` : "aufgaben:person:neu");
  useVerwerfenBeiErfolg(state, entwurf.verwerfen);
  const gemeldet = useRef(state);
  useEffect(() => {
    if (state === gemeldet.current || !state.ok) return;
    gemeldet.current = state;
    beiErfolg?.();
  }, [state, beiErfolg]);
  const absenden = (daten: FormData) => {
    setTreffer(null);
    setAbsendeZaehler((n) => n + 1);
    entwurf.abgesendet();
    formAction(daten);
  };
  const sucheAktiv = verzeichnisAktiv && !person;
  /*
   * `undefined` heisst „kein Remount" — in jedem Zweig ohne Suche bleibt das Formular exakt das,
   * was es vor dem Autofill war (dort erledigt `defaultValue` alles von selbst).
   *
   * DREI TEILE, UND DER DRITTE IST DER, DEN MAN VERGISST (Review-Runde zu dieser Aufgabe):
   * `absendeZaehler` steigt beim ABSENDEN, `state` traegt zu diesem Zeitpunkt noch die ALTE
   * Antwort. Beide Felder montieren also im Moment des Absendens leer neu — und die Antwort des
   * Servers kommt DANACH. Ohne die Serverwerte im Schluessel gaebe es keinen zweiten Remount, und
   * Name und Initialen blieben nach einem Feldfehler leer, obwohl `values` sie zurueckgetragen hat
   * (Kopfkommentar Punkt 4). Die Koordination bekaeme zu einem Fehler in einem GANZ ANDEREN Feld
   * zwei zusaetzliche Pflichtfeldfehler und muesste eine gerade getroffene Auswahl neu treffen.
   *
   * Derselbe Fehler, dieselbe Ursache und dieselbe Behebung wie beim Suchfeld weiter unten — er
   * war hier nur an zwei statt an einer Stelle zu machen.
   */
  const vorbelegungsKey = sucheAktiv
    ? [
        absendeZaehler,
        treffer?.userId ?? "",
        feldWert(state, "name", ""),
        feldWert(state, "initialen", ""),
      ].join("\0")
    : undefined;

  const marken = useFeldMarken(state, formRef);
  const nameFehler = marken.fehler("name");
  const initialenFehler = marken.fehler("initialen");
  const rolleFehler = marken.fehler("rolle");
  const sollMinutenFehler = marken.fehler("sollStundenTag");
  const aktivVonFehler = marken.fehler("aktivVon");
  const aktivBisFehler = marken.fehler("aktivBis");
  const subFehler = marken.fehler("sub");

  return (
    <WahlEntwurfKontext.Provider value={entwurf.wahl}>
    <form
      ref={formRef}
      onChange={marken.beiEingabe}
      action={absenden}
      style={{ display: "flex", flexDirection: "column", gap: SPACE.md, maxWidth: 480 }}
    >
      <EntwurfHinweis entwurf={entwurf} />
      {person ? <input type="hidden" name="personId" value={person.id} /> : null}

      {!person ? (
        <div>
          <label htmlFor="pf-sub" style={{ display: "block", marginBlockEnd: SPACE.xs }}>
            Konto-Kennung
          </label>
          {sucheAktiv ? (
            <Verzeichnisfeld
              /*
               * ZWEI TEILE, UND BEIDE WERDEN GEBRAUCHT (Vorbild `feedback/_ui/Zuordnung.tsx`).
               * Das Suchfeld ist KONTROLLIERT (nur so kann eine Auswahl den `sub` setzen), und
               * kontrollierte Felder setzt React nach einer Action nicht zurueck — also ein
               * Remount ueber den `key`, und der muss BEIDE Wechsel sehen:
               *
               *   - Der ZAEHLER faengt den Erfolgsfall: `FORM_START` und ein erfolgreiches
               *     Ergebnis sind beide `{ ok: true }` und liefern beide `""`. Ein `key` allein
               *     aus dem Serverwert aenderte sich nicht, und die eben angelegte Kennung bliebe
               *     im Feld stehen.
               *   - Der SERVERWERT faengt den Feldfehlerfall: er trifft ERST ein, wenn die Action
               *     zurueck ist, also NACH dem Zaehler. Ohne ihn im `key` bliebe das Feld auf dem
               *     leeren Stand des Absendens stehen, und die getippte Kennung waere weg — genau
               *     die Eingabe, die der Feldfehler zurueckbringen soll.
               */
              key={`${absendeZaehler}:${entwurf.wahl.start.sub ?? feldWert(state, "sub", "")}`}
              startWert={entwurf.wahl.start.sub ?? feldWert(state, "sub", "")}
              fehler={subFehler}
              beiAenderung={() => marken.aendern("sub")}
              sucheVerzoegerungMs={sucheVerzoegerungMs}
              onTreffer={setTreffer}
            />
          ) : (
            <Input
              id="pf-sub"
              name="sub"
              defaultValue={feldWert(state, "sub", "")}
              status={subFehler ? "error" : undefined}
              aria-invalid={subFehler ? true : undefined}
              aria-describedby={subFehler ? "pf-sub-err" : undefined}
            />
          )}
          {subFehler ? (
            <p id="pf-sub-err" style={{ margin: `${SPACE.xs}px 0 0` }}>
              {subFehler}
            </p>
          ) : null}
        </div>
      ) : (
        <div>
          <span style={{ display: "block", marginBlockEnd: SPACE.xs }}>Konto-Kennung</span>
          {/*
           * READ-ONLY, NICHT ALS FORMULARFELD (Kopfkommentar): ein `sub` ist nach dem Anlegen
           * unveraenderlich, damit keine Geschichte still umgehaengt wird.
           */}
          <p style={{ margin: 0 }}>
            <code>{person.sub}</code>
          </p>
        </div>
      )}

      <div>
        <label htmlFor="pf-name" style={{ display: "block", marginBlockEnd: SPACE.xs }}>
          Name
        </label>
        <Input
          id="pf-name"
          name="name"
          key={vorbelegungsKey}
          defaultValue={treffer?.name ?? feldWert(state, "name", person?.name ?? "")}
          status={nameFehler ? "error" : undefined}
          aria-invalid={nameFehler ? true : undefined}
          aria-describedby={nameFehler ? "pf-name-err" : undefined}
        />
        {nameFehler ? (
          <p id="pf-name-err" style={{ margin: `${SPACE.xs}px 0 0` }}>
            {nameFehler}
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor="pf-initialen" style={{ display: "block", marginBlockEnd: SPACE.xs }}>
          Initialen
        </label>
        <Input
          id="pf-initialen"
          name="initialen"
          key={vorbelegungsKey}
          /*
           * DIESELBE ABLEITUNG WIE DIE JIT-ZEILE DER KOORDINATION (`_lib/anzeige.ts`s
           * `initialenAus`, gerufen aus `_lib/zugang.ts`s `legeKoordinationAn`) — eine zweite
           * Fassung hier ergaebe fuer dieselbe Person je nach Weg andere Initialen. Ein Treffer
           * OHNE Namen (`name: null` ist im Verzeichnis moeglich) belegt nichts vor: `??` faellt
           * dann auf den bisherigen Wert zurueck, statt "??" in die Zelle zu schreiben.
           */
          defaultValue={
            treffer?.name
              ? initialenAus(treffer.name)
              : feldWert(state, "initialen", person?.initialen ?? "")
          }
          status={initialenFehler ? "error" : undefined}
          aria-invalid={initialenFehler ? true : undefined}
          aria-describedby={initialenFehler ? "pf-initialen-err" : undefined}
        />
        {initialenFehler ? (
          <p id="pf-initialen-err" style={{ margin: `${SPACE.xs}px 0 0` }}>
            {initialenFehler}
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor="pf-rolle" style={{ display: "block", marginBlockEnd: SPACE.xs }}>
          Rolle
        </label>
        <WahlFeld
          id="pf-rolle"
          name="rolle"
          wert={feldWert(state, "rolle", person?.rolle ?? ROLLEN[0])}
          stand={absendeZaehler}
          optionen={ROLLEN.map((rolle) => ({ wert: rolle, text: ROLLE_TEXT[rolle] }))}
          fehler={rolleFehler}
          beiAenderung={marken.aendern}
          beschriebenVon={rolleFehler ? "pf-rolle-err" : undefined}
        />
        {rolleFehler ? (
          <p id="pf-rolle-err" style={{ margin: `${SPACE.xs}px 0 0` }}>
            {rolleFehler}
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor="pf-soll" style={{ display: "block", marginBlockEnd: SPACE.xs }}>
          Zeit pro Tag (Stunden)
        </label>
        {/*
         * IDA-386: IN STUNDEN MIT DEZIMALKOMMA („7,8"), wie die Tabelle sie zeigt; gespeichert wird
         * weiter in Minuten (`stundenAlsMinuten`, `_lib/eingabe.ts`). Kein `type="number"`: das
         * nimmt je nach Browsersprache kein Komma an.
         */}
        <Input
          id="pf-soll"
          name="sollStundenTag"
          inputMode="decimal"
          defaultValue={feldWert(state, "sollStundenTag", fmtStunden(person?.sollMinutenTag ?? 468))}
          status={sollMinutenFehler ? "error" : undefined}
          aria-invalid={sollMinutenFehler ? true : undefined}
          aria-describedby={sollMinutenFehler ? "pf-soll-err" : undefined}
        />
        {sollMinutenFehler ? (
          <p id="pf-soll-err" style={{ margin: `${SPACE.xs}px 0 0` }}>
            {sollMinutenFehler}
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor="pf-aktiv-von" style={{ display: "block", marginBlockEnd: SPACE.xs }}>
          Aktiv von
        </label>
        <DatumFeld
          id="pf-aktiv-von"
          name="aktivVon"
          wert={feldWert(state, "aktivVon", person?.aktivVon ?? "")}
          stand={absendeZaehler}
          fehler={aktivVonFehler}
          beiAenderung={marken.aendern}
          beschriebenVon={aktivVonFehler ? "pf-aktiv-von-err" : undefined}
        />
        {aktivVonFehler ? (
          <p id="pf-aktiv-von-err" style={{ margin: `${SPACE.xs}px 0 0` }}>
            {aktivVonFehler}
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor="pf-aktiv-bis" style={{ display: "block", marginBlockEnd: SPACE.xs }}>
          Aktiv bis (optional)
        </label>
        <DatumFeld
          id="pf-aktiv-bis"
          name="aktivBis"
          wert={feldWert(state, "aktivBis", person?.aktivBis ?? "")}
          stand={absendeZaehler}
          fehler={aktivBisFehler}
          beiAenderung={marken.aendern}
          beschriebenVon={aktivBisFehler ? "pf-aktiv-bis-err" : undefined}
        />
        {aktivBisFehler ? (
          <p id="pf-aktiv-bis-err" style={{ margin: `${SPACE.xs}px 0 0` }}>
            {aktivBisFehler}
          </p>
        ) : null}
      </div>

      <Button
        type="primary"
        htmlType="submit"
        loading={isPending}
        disabled={isPending}
        style={{ alignSelf: "flex-start" }}
      >
        Speichern
      </Button>
    </form>
    </WahlEntwurfKontext.Provider>
  );
}

/**
 * DAS SUCHFELD UEBER DAS PERSONENVERZEICHNIS.
 *
 * EIN EINZIGER WERT, ABSICHTLICH: was im sichtbaren Feld steht, IST der abgeschickte `sub` — beim
 * Tippen wie beim Waehlen (ein Vorschlag traegt den `sub` als `value`). Damit gibt es hier keine
 * Zuordnung „Anzeigetext → Kennung", die verlorengehen koennte, und der Rueckfallweg aus dem
 * Kopfkommentar (Stufe b) ist kein Sonderpfad, sondern der Normalfall des Feldes.
 *
 * DAS VERSTECKTE FELD TRAEGT DEN `name="sub"`, weil antds `AutoComplete` sein inneres `<input>`
 * nicht benennt. Genau EIN Feld dieses Formulars heisst `sub`.
 *
 * KEIN `.trim()`, KEIN `.toLowerCase()` HIER: Pocket-ID-`sub`-Werte sind gross-/kleinschreibungs-
 * sensitiv, und `personFormularGemeinsam` (`actions.ts`) schneidet die Randleerzeichen selbst ab —
 * eine zweite Normalisierung an dieser Stelle koennte still von der serverseitigen abweichen.
 *
 * LAUFENDE NUMMER GEGEN ANTWORTEN IN FALSCHER REIHENFOLGE (`lauf`), Verzoegerung gegen einen Abruf
 * je Tastendruck — beides woertlich wie in `feedback/_ui/Zuordnung.tsx`.
 */
function Verzeichnisfeld({
  startWert,
  fehler,
  sucheVerzoegerungMs = SUCHE_VERZOEGERUNG_MS,
  onTreffer,
  beiAenderung,
}: {
  /** Der Stand, den der Server kennt: leer am Anfang, die Eingabe nach einem Feldfehler. */
  startWert: string;
  fehler: string | undefined;
  sucheVerzoegerungMs?: number;
  onTreffer: (person: DirectoryPerson) => void;
  beiAenderung: () => void;
}) {
  const [wert, setzeWert] = useState(startWert);
  const entwurf = useContext(WahlEntwurfKontext);
  const setWert = (neu: string) => {
    setzeWert(neu);
    beiAenderung();
    entwurf?.setze("sub", neu);
  };
  const [vorschlaege, setVorschlaege] = useState<DirectoryPerson[]>([]);
  const [sucht, setSucht] = useState(false);
  const [status, setStatus] = useState<DirectoryStatus>("ok");

  /** Jeder je gesehene Vorschlag — daran erkennt `aendern`, dass GEWAEHLT und nicht getippt wurde. */
  const gesehen = useRef(new Map<string, DirectoryPerson>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lauf = useRef(0);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const aendern = (roh: string) => {
    setWert(roh);
    if (timer.current) clearTimeout(timer.current);

    const gewaehlt = gesehen.current.get(roh);
    if (gewaehlt) {
      // Aus der Liste gewaehlt: Name und Initialen vorbelegen, nicht weitersuchen.
      onTreffer(gewaehlt);
      setSucht(false);
      setVorschlaege([]);
      return;
    }

    const q = roh.trim();
    if (q.length < PERSONEN_SUCHE_MIN_ZEICHEN) {
      setSucht(false);
      setVorschlaege([]);
      return;
    }

    setSucht(true);
    const meine = (lauf.current += 1);
    timer.current = setTimeout(() => {
      void (async () => {
        try {
          const ergebnis = await personenSucheAction(q);
          if (meine !== lauf.current) return;
          for (const p of ergebnis.people) gesehen.current.set(p.userId, p);
          setStatus(ergebnis.status);
          setVorschlaege(ergebnis.people);
        } catch {
          // Die Suche ist Komfort. Faellt sie aus, bleibt das Feld ein Feld — eine getippte
          // Kennung geht weiterhin durch.
          if (meine === lauf.current) {
            setStatus("error");
            setVorschlaege([]);
          }
        } finally {
          if (meine === lauf.current) setSucht(false);
        }
      })();
    }, sucheVerzoegerungMs);
  };

  return (
    <>
      <input type="hidden" name="sub" value={wert} data-testid="pf-sub-wert" />
      <AutoComplete showSearch={OHNE_FILTER}
        id="pf-sub"
        data-testid="pf-sub-suche"
        value={wert}
        onChange={aendern}
        options={vorschlaege.map((p) => ({
          value: p.userId,
          label: <Vorschlagszeile person={p} />,
        }))}
        /* jsdom kennt keine Elementhoehen; mit Virtualisierung rendert die Liste in Tests nie.
           Der Verzicht kostet bei hoechstens 20 Eintraegen nichts. */
        virtual={false}
        style={{ width: "100%" }}
        /* Falle 4: `size` gar nicht setzen — `controlHeight` kommt aus dem Thema. */
        status={fehler ? "error" : undefined}
        placeholder="Name, E-Mail oder Kennung"
        aria-invalid={fehler ? true : undefined}
        aria-describedby={fehler ? "pf-sub-err" : undefined}
        notFoundContent={
          sucht ? (
            <span>Suche läuft …</span>
          ) : wert.trim().length < PERSONEN_SUCHE_MIN_ZEICHEN ? null : status === "ok" ? (
            <span>Niemand gefunden.</span>
          ) : (
            /*
             * DER UNTERSCHIED ZWISCHEN „KENNT NIEMANDEN" UND „ANTWORTET NICHT" GEHOERT AUF DEN
             * SCHIRM (`personenSucheAction` reicht den `status` deshalb mit durch): der erste Satz
             * schickt die Koordination auf die Suche nach einem Tippfehler, den es beim zweiten
             * gar nicht gibt.
             */
            <span>Das Verzeichnis antwortet gerade nicht.</span>
          )
        }
      />
    </>
  );
}

/**
 * Ein Vorschlag: Name oben, darunter die E-Mail, darunter die KENNUNG.
 *
 * DIE KENNUNG STEHT IMMER — die Lehre aus `feedback/_ui/Zuordnung.tsx` (dort am 2026-07-28 gemessen:
 * dreimal dieselbe E-Mail auf drei verschiedene `sub`s). Sie ist im Verzeichnis weder Pflichtfeld
 * noch eindeutig; die Kennung ist das einzige Merkmal, das beides ist — und hier ist sie zusaetzlich
 * der Wert, der ins Feld wandert.
 */
function Vorschlagszeile({ person }: { person: DirectoryPerson }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2, padding: "4px 0" }}>
      <span>{person.name ?? "Ohne Namen"}</span>
      {person.email ? <span>{person.email}</span> : null}
      <span style={{ fontFamily: "var(--font-mono)", fontSize: 13 }}>{person.userId}</span>
    </div>
  );
}

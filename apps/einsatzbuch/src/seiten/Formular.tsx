/**
 * Erfassung eines Einsatzes, nach `Einsatzbuch v2.dc.html` (Abschnitt `istForm`). Die Seite hält
 * nur Suche und Filter selbst; der Entwurf gehört der App, jede Änderung geht über
 * `beiAenderung` hinaus (und wird dort verzögert gespeichert). Rechnungen und Texte kommen aus
 * `logik/formular.ts`.
 *
 * Kein `<form>`: Enter in einem Textfeld soll nie einen Einsatz absenden.
 */
import { useState, type KeyboardEvent } from "react";

import { Feld } from "../bausteine/Feld";
import { Hinweis } from "../bausteine/Hinweis";
import { Karte } from "../bausteine/Karte";
import { Knopf } from "../bausteine/Knopf";
import { Zeichen } from "../bausteine/Symbol";
import {
  bereitText,
  dauerHinweis,
  entfernePatient,
  fahrzeugFilter,
  fahrzeugTreffer,
  fristSatz,
  HOECHSTLAENGE,
  kannAbsenden,
  loeseVerknuepfung,
  PATIENT_HOECHSTLAENGE,
  patientenZeilen,
  personFilter,
  personTreffer,
  schalteFahrzeug,
  schaltePerson,
  setzePatient,
  setzePatientenzahl,
  setzeZaehler,
  transportVorschlaege,
  umsystemZeitraum,
  verknuepfe,
  verknuepfterEinsatz,
  waehleErstenTreffer,
} from "../logik/formular";
import { fuegeOrt, ortZurStrasse, plzEingabe, startPlz, strassenNamen, teileOrt } from "../logik/adresse";
import type { Entwurf, Stammdatenpaket, UmsystemEinsatzAuswahl } from "../typen";
import { useAdressen } from "./useAdressen";

interface FormularProps {
  entwurf: Entwurf;
  paket: Stammdatenpaket;
  /** Einsätze der Umsysteme zur Auswahl (IDA-359); leer, wenn keins verbunden ist. */
  umsysteme: UmsystemEinsatzAuswahl[];
  /** Warum die Umsysteme nicht geladen wurden; `null`, wenn der Abruf gelang oder noch läuft. */
  umsystemFehler: string | null;
  bearbeiten: boolean;
  restText: string;
  beiAenderung: (e: Entwurf) => void;
  beiZurueck: () => void;
  beiVerwerfen: () => void;
  beiAbsenden: () => void;
}

type Textfeld = "stichwort" | "beginnDatum" | "beginnZeit" | "endeDatum" | "endeZeit" | "strasse" | "ort" | "objekt" | "notizen" | "leitstellenNummer";
type Zaehler = "vorOrt" | "transport";

const ZAEHLER: { feld: Zaehler; titel: string; hilfe: string; minus: string; plus: string; kurz: string }[] = [
  { feld: "vorOrt", titel: "Vor Ort behandelt", hilfe: "ohne Transport", minus: "Vor Ort behandelt: weniger", plus: "Vor Ort behandelt: mehr", kurz: "Vor Ort" },
  {
    feld: "transport",
    titel: "Behandelt mit Transport",
    hilfe: "ins Krankenhaus oder zum Arzt",
    minus: "Mit Transport: weniger",
    plus: "Mit Transport: mehr",
    kurz: "Transport",
  },
];

/** `<datalist>` der Vorschläge für „Transportiert durch“. */
const VORSCHLAEGE_ID = "transport-vorschlaege";
/** `<datalist>`s der Straßen und Orte zur Postleitzahl (IDA-480). */
const STRASSEN_ID = "strassen-vorschlaege";
const ORTE_ID = "orte-vorschlaege";

/** Der Dauer-Hinweis rechnet mit Wanduhrzeiten; ein halb getipptes Feld darf die Seite nicht umwerfen. */
function sichererDauerHinweis(e: Entwurf, zeitzone: string): string {
  try {
    return dauerHinweis(e, zeitzone);
  } catch {
    return "";
  }
}

export function Formular({ entwurf: e, paket, umsysteme, umsystemFehler, bearbeiten, restText, beiAenderung, beiZurueck, beiVerwerfen, beiAbsenden }: FormularProps) {
  const { fahrzeuge, personal, stichworte } = paket.stammdaten;
  const [fzSuche, setFzSuche] = useState("");
  const [fzFilter, setFzFilter] = useState("Alle");
  const [peSuche, setPeSuche] = useState("");
  const [peFilter, setPeFilter] = useState("Alle");

  const setze = (feld: Textfeld) => (wert: string) => beiAenderung({ ...e, [feld]: wert });

  // Die PLZ steht vorn im Ort (`logik/adresse.ts`); halb getippt lebt sie nur hier. Ändert sich der
  // Ort von außen (Entwurf geladen, Umsystem gewählt), kommt seine PLZ ins Feld.
  const [plz, setzePlzFeld] = useState(() => startPlz(e.ort));
  const [ortZuletzt, setzeOrtZuletzt] = useState(e.ort);
  const ortTeile = teileOrt(e.ort);
  if (e.ort !== ortZuletzt) {
    setzeOrtZuletzt(e.ort);
    if (ortTeile.plz !== null && ortTeile.plz !== plz) setzePlzFeld(ortTeile.plz);
  }
  const adressen = useAdressen(plz);
  const setzePlz = (wert: string) => {
    const neu = plzEingabe(wert);
    setzePlzFeld(neu);
    if (ortTeile.name.trim()) beiAenderung({ ...e, ort: fuegeOrt(neu, ortTeile.name) });
  };
  const setzeStrasse = (wert: string) => {
    const ort = ortTeile.name.trim() ? null : ortZurStrasse(wert, adressen);
    beiAenderung({ ...e, strasse: wert, ...(ort ? { ort: fuegeOrt(plz, ort) } : {}) });
  };
  const unvollstaendig = !kannAbsenden(e);

  const fzMap = new Map(fahrzeuge.map((f) => [f.id, f]));
  const peMap = new Map(personal.map((p) => [p.id, p]));
  const fzTreffer = fahrzeugTreffer(fahrzeuge, fzSuche, fzFilter);
  const peTreffer = personTreffer(personal, peSuche, peFilter);
  const fzAuswahl = e.fahrzeuge.flatMap((id) => fzMap.get(id) ?? []);
  const peAuswahl = e.personal.flatMap((a) => {
    const p = peMap.get(a.id);
    return p ? [{ ...p, fahrzeugId: a.fahrzeugId }] : [];
  });

  const fzEnter = (ev: KeyboardEvent<HTMLInputElement>) => {
    if (ev.key !== "Enter") return;
    const neu = waehleErstenTreffer(fzTreffer, e.fahrzeuge);
    if (neu === null) return;
    ev.preventDefault();
    if (neu !== e.fahrzeuge) beiAenderung({ ...e, fahrzeuge: neu });
    setFzSuche("");
  };
  const peEnter = (ev: KeyboardEvent<HTMLInputElement>) => {
    if (ev.key !== "Enter") return;
    const erster = peTreffer[0];
    if (!erster) return;
    ev.preventDefault();
    if (!e.personal.some((p) => p.id === erster.id)) beiAenderung(schaltePerson(e, erster.id));
    setPeSuche("");
  };
  const setzeBesatzung = (personId: string, fahrzeugId: string) =>
    beiAenderung({ ...e, personal: e.personal.map((p) => (p.id === personId ? { ...p, fahrzeugId: fahrzeugId || null } : p)) });

  const anzPe = peAuswahl.length;
  const suchlage = verknuepfterEinsatz(e, "suchlage");
  const suchlageEinsaetze = umsysteme.filter((u) => u.system === "suchlage");
  // Ein schon gewählter Einsatz, den die Liste nicht mehr nennt, bleibt als Zeile stehen.
  const suchlageZeilen: UmsystemEinsatzAuswahl[] =
    suchlage && !suchlageEinsaetze.some((u) => u.id === suchlage.id)
      ? [{ system: "suchlage", id: suchlage.id, name: suchlage.name, ort: null, beginn: null, ende: null }, ...suchlageEinsaetze]
      : suchlageEinsaetze;

  /** Radiogruppe nach APG: Pfeiltasten wechseln Fokus und Wahl, Tab erreicht nur die gewählte Zeile. */
  const pfeilWahl = (ev: KeyboardEvent<HTMLDivElement>) => {
    const schritt = ev.key === "ArrowDown" || ev.key === "ArrowRight" ? 1 : ev.key === "ArrowUp" || ev.key === "ArrowLeft" ? -1 : 0;
    if (schritt === 0) return;
    ev.preventDefault();
    const zeilen = Array.from(ev.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
    const ziel = zeilen[(zeilen.indexOf(document.activeElement as HTMLButtonElement) + schritt + zeilen.length) % zeilen.length];
    ziel?.focus();
    ziel?.click();
  };

  return (
    <>
      <main className="seite seite-form" data-screen-label="Erfassung">
        <div className="seitenkopf">
          <div className="zurueck">
            <Knopf variante="text" zeichen="pfeil-links" onClick={beiZurueck}>
              {bearbeiten ? "Zurück zur Frist" : "Zurück"}
            </Knopf>
          </div>
          <div className="kicker">Einsatz erfassen · ohne Anmeldung</div>
          <h1 className="titel">{bearbeiten ? "Angaben ändern" : "Neuer Einsatz"}</h1>
          <div className="meta">
            <span className="meta-eintrag">
              <Zeichen name="schluessel" />
              Wird verschlüsselt gespeichert
            </span>
            <span className="meta-eintrag">
              <Zeichen name="verketten" />
              Wird an die Einsatzkette angehängt
            </span>
            <span className="meta-eintrag">
              <Zeichen name="info" />
              {fristSatz(paket.fristMinuten)}
            </span>
          </div>
        </div>

        {bearbeiten ? (
          <Hinweis ton="info" rolle="note">
            Noch <strong>{restText}</strong> zum Ändern. Übernimm deine Änderungen rechtzeitig — sonst wird der zuletzt abgesendete Stand versiegelt.
          </Hinweis>
        ) : null}

        <Karte titel="Alarmstichwort">
          <div className="stapel stapel-16">
            <Feld
              label="Stichwort, Freitext"
              wert={e.stichwort}
              beiAenderung={setze("stichwort")}
              placeholder="z. B. RD 1 – Sturz im Treppenhaus"
              maxLength={HOECHSTLAENGE.stichwort}
            />
            {stichworte.map((g) => (
              <div key={g.name} className="stichwort-gruppe">
                <div className="stichwort-gruppenname">{g.name}</div>
                <div className="reihe-umbruch">
                  {g.items.map((sw) => {
                    const an = e.stichwort === sw;
                    return (
                      <button
                        key={sw}
                        type="button"
                        className="stichwort"
                        aria-pressed={an}
                        onClick={() => beiAenderung({ ...e, stichwort: an ? "" : sw })}
                      >
                        {sw}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <Feld
              label="Einsatznummer der Leitstelle"
              wert={e.leitstellenNummer}
              beiAenderung={setze("leitstellenNummer")}
              placeholder="z. B. RD 2026-08-1234"
              maxLength={HOECHSTLAENGE.leitstellenNummer}
            />
          </div>
        </Karte>

        {suchlage || suchlageEinsaetze.length > 0 || umsystemFehler ? (
          <Karte titel="Suchlage-Einsatz">
            <div className="stapel stapel-12">
              {umsystemFehler ? (
                <span className="feld-fehler" role="alert">
                  {umsystemFehler}
                </span>
              ) : null}
              <div className="trefferliste trefferliste-fz" role="radiogroup" aria-label="Suchlage-Einsatz" onKeyDown={pfeilWahl}>
                {[null, ...suchlageZeilen].map((u) => {
                  const an = u ? suchlage?.id === u.id : !suchlage;
                  return (
                    <button
                      key={u?.id ?? "ohne"}
                      type="button"
                      role="radio"
                      className="treffer treffer-umsystem"
                      aria-checked={an}
                      tabIndex={an ? 0 : -1}
                      onClick={() => beiAenderung(u ? verknuepfe(e, u) : loeseVerknuepfung(e, "suchlage"))}
                    >
                      <span className="punkt" />
                      <span className="treffer-umsystem-name">{u ? u.name || `Einsatz ${u.id}` : "Ohne Suchlage-Einsatz"}</span>
                      {u ? <span className="treffer-neben">{[u.ort, umsystemZeitraum(u)].filter(Boolean).join(" · ")}</span> : <span />}
                    </button>
                  );
                })}
              </div>
            </div>
          </Karte>
        ) : null}

        <Karte titel="Zeit und Einsatzort">
          <div className="stapel stapel-16">
            <div className="raster raster-180">
              <Feld label="Beginn · Datum" type="date" wert={e.beginnDatum} beiAenderung={setze("beginnDatum")} />
              <Feld label="Beginn · Uhrzeit" type="time" wert={e.beginnZeit} beiAenderung={setze("beginnZeit")} />
              <Feld label="Ende · Datum" type="date" wert={e.endeDatum} beiAenderung={setze("endeDatum")} />
              <Feld label="Ende · Uhrzeit" type="time" wert={e.endeZeit} beiAenderung={setze("endeZeit")} />
            </div>
            <div className="neben zahlen">{sichererDauerHinweis(e, paket.zeitzone)}</div>
            <div className="raster raster-adresse">
              <Feld label="PLZ" wert={plz} beiAenderung={setzePlz} inputMode="numeric" autoComplete="off" maxLength={5} />
              <Feld
                label="Ort"
                wert={ortTeile.name}
                beiAenderung={(name) => beiAenderung({ ...e, ort: fuegeOrt(plz, name) })}
                placeholder="z. B. Uelzen"
                list={ORTE_ID}
                autoComplete="off"
                maxLength={HOECHSTLAENGE.ort - 6}
              />
            </div>
            <Feld
              label="Straße, Hausnummer"
              wert={e.strasse}
              beiAenderung={setzeStrasse}
              placeholder="z. B. Bahnhofstraße 12"
              list={STRASSEN_ID}
              autoComplete="off"
              maxLength={HOECHSTLAENGE.strasse}
            />
            <datalist id={ORTE_ID}>
              {(adressen?.orte ?? []).map((o) => (
                <option key={o} value={o} />
              ))}
            </datalist>
            <datalist id={STRASSEN_ID}>
              {strassenNamen(adressen).map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            <Feld
              label="Objekt, Lage vor Ort"
              wert={e.objekt}
              beiAenderung={setze("objekt")}
              placeholder="z. B. Sporthalle, Zufahrt über Hof"
              maxLength={HOECHSTLAENGE.objekt}
            />
          </div>
        </Karte>

        <Karte titel="Beteiligte Fahrzeuge" extra={`${fzAuswahl.length} ausgewählt`}>
          <div className="stapel stapel-12">
            {fzAuswahl.length > 0 ? (
              <div className="reihe-umbruch">
                {fzAuswahl.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className="auswahl-chip"
                    aria-label={`${f.typ} ${f.kennung} entfernen`}
                    onClick={() => beiAenderung(schalteFahrzeug(e, f.id))}
                  >
                    <span className="auswahl-chip-typ">{f.typ}</span>
                    <span className="auswahl-chip-kennung">{f.kennung}</span>
                    <Zeichen name="kreuz" groesse={14} />
                  </button>
                ))}
              </div>
            ) : (
              <div className="leer">Noch kein Fahrzeug ausgewählt. Such nach Typ, Funkrufname oder Standort.</div>
            )}
            <Feld
              wert={fzSuche}
              beiAenderung={setFzSuche}
              onKeyDown={fzEnter}
              placeholder="Fahrzeug suchen — z. B. „RTW“ oder „83-1“"
              aria-label="Fahrzeug suchen"
            />
            <div className="reihe-umbruch reihe-6">
              {fahrzeugFilter(fahrzeuge).map((o) => (
                <button key={o} type="button" className="filter-chip" aria-pressed={o === fzFilter} onClick={() => setFzFilter(o)}>
                  {o}
                </button>
              ))}
            </div>
            <div className="trefferliste trefferliste-fz">
              {fzTreffer.map((f) => {
                const an = e.fahrzeuge.includes(f.id);
                return (
                  <button key={f.id} type="button" className="treffer treffer-fz" aria-pressed={an} onClick={() => beiAenderung(schalteFahrzeug(e, f.id))}>
                    <span className="kaestchen">{an ? <Zeichen name="haken" groesse={14} /> : null}</span>
                    <span className="treffer-typ">{f.typ}</span>
                    <span className="treffer-ruf">{f.ruf}</span>
                    <span className="treffer-neben">{f.standort}</span>
                  </button>
                );
              })}
              {fzTreffer.length === 0 ? <div className="treffer-leer">Kein Fahrzeug gefunden für „{fzSuche}“.</div> : null}
            </div>
            <div className="neben">
              {fzTreffer.length} von {fahrzeuge.length} Fahrzeugen · Enter wählt den ersten Treffer
            </div>
          </div>
        </Karte>

        <Karte titel="Eingesetztes Personal" extra={`${anzPe} ${anzPe === 1 ? "Kraft" : "Kräfte"}`}>
          <div className="stapel stapel-12">
            {anzPe > 0 && !paket.besatzung ? (
              <div className="reihe-umbruch">
                {peAuswahl.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="auswahl-chip auswahl-chip-person"
                    aria-label={`${p.name} entfernen`}
                    onClick={() => beiAenderung(schaltePerson(e, p.id))}
                  >
                    {p.name}
                    <span className="auswahl-chip-quali">{p.quali}</span>
                    <Zeichen name="kreuz" groesse={14} />
                  </button>
                ))}
              </div>
            ) : null}
            {anzPe > 0 && paket.besatzung ? (
              <div className="besatzung">
                {peAuswahl.map((p) => (
                  <div key={p.id} className="besatzung-zeile">
                    <span className="besatzung-name">{p.name}</span>
                    <span className="quali">{p.quali}</span>
                    <select
                      className="besatzung-wahl"
                      value={p.fahrzeugId ?? ""}
                      onChange={(ev) => setzeBesatzung(p.id, ev.target.value)}
                      aria-label={`Fahrzeug für ${p.name}`}
                    >
                      <option value="">Ohne Fahrzeug</option>
                      {fzAuswahl.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.typ} · {f.kennung}
                        </option>
                      ))}
                    </select>
                    <Knopf variante="text" zeichen="kreuz" aria-label={`${p.name} entfernen`} onClick={() => beiAenderung(schaltePerson(e, p.id))} />
                  </div>
                ))}
              </div>
            ) : null}
            {anzPe === 0 ? <div className="leer">Noch niemand ausgewählt. Such nach Name oder Qualifikation.</div> : null}
            <Feld
              wert={peSuche}
              beiAenderung={setPeSuche}
              onKeyDown={peEnter}
              placeholder="Person suchen — Nachname, Vorname oder Qualifikation"
              aria-label="Person suchen"
            />
            <div className="reihe-umbruch reihe-6">
              {personFilter(personal).map((o) => (
                <button key={o} type="button" className="filter-chip" aria-pressed={o === peFilter} onClick={() => setPeFilter(o)}>
                  {o}
                </button>
              ))}
            </div>
            <div className="trefferliste trefferliste-pe">
              {peTreffer.map((p) => {
                const an = e.personal.some((a) => a.id === p.id);
                return (
                  <button key={p.id} type="button" className="treffer treffer-pe" aria-pressed={an} onClick={() => beiAenderung(schaltePerson(e, p.id))}>
                    <span className="kaestchen">{an ? <Zeichen name="haken" groesse={14} /> : null}</span>
                    <span className="treffer-name">{p.name}</span>
                    <span className="quali">{p.quali}</span>
                  </button>
                );
              })}
              {peTreffer.length === 0 ? <div className="treffer-leer">Niemand gefunden für „{peSuche}“.</div> : null}
            </div>
            <div className="neben">
              {peTreffer.length} von {personal.length} Personen · Enter wählt den ersten Treffer
            </div>
          </div>
        </Karte>

        <div className="raster raster-320 raster-24">
          <Karte titel="Patienten">
            <div className="stapel">
              {ZAEHLER.map((z) => (
                <div key={z.feld} className="zaehler-gruppe">
                  <div className="zaehler">
                    <div className="zaehler-text">
                      <div className="zaehler-titel">{z.titel}</div>
                      <div className="neben">{z.hilfe}</div>
                    </div>
                    <Knopf zeichen="minus-kraeftig" aria-label={z.minus} onClick={() => beiAenderung(setzePatientenzahl(e, z.feld, e[z.feld] - 1))} />
                    <input
                      className="zaehler-wert"
                      value={e[z.feld]}
                      onChange={(ev) => beiAenderung(setzePatientenzahl(e, z.feld, setzeZaehler(ev.target.value)))}
                      inputMode="numeric"
                      aria-label={z.titel}
                    />
                    <Knopf zeichen="plus-kraeftig" aria-label={z.plus} onClick={() => beiAenderung(setzePatientenzahl(e, z.feld, e[z.feld] + 1))} />
                  </div>
                  {e[z.feld] > 0 ? (
                    <ol className="patienten" aria-label={`${z.titel}: Angaben je Patient`}>
                      {patientenZeilen(e, z.feld).map((p, i) => (
                        <li key={i} className={z.feld === "transport" ? "patient patient-transport" : "patient"} data-patient={z.feld}>
                          <span className="patient-nr">{i + 1}</span>
                          <Feld
                            wert={p.einsatznummer}
                            beiAenderung={(w) => beiAenderung(setzePatient(e, z.feld, i, "einsatznummer", w))}
                            placeholder="Einsatznummer"
                            aria-label={`${z.kurz}, Patient ${i + 1}: Einsatznummer`}
                            maxLength={PATIENT_HOECHSTLAENGE.einsatznummer}
                          />
                          {z.feld === "transport" ? (
                            <Feld
                              wert={p.durch}
                              beiAenderung={(w) => beiAenderung(setzePatient(e, z.feld, i, "durch", w))}
                              placeholder="Transportiert durch"
                              aria-label={`${z.kurz}, Patient ${i + 1}: transportiert durch`}
                              maxLength={PATIENT_HOECHSTLAENGE.durch}
                              list={VORSCHLAEGE_ID}
                            />
                          ) : null}
                          <Knopf
                            variante="text"
                            zeichen="kreuz"
                            aria-label={`${z.kurz}, Patient ${i + 1} entfernen`}
                            onClick={() => beiAenderung(entfernePatient(e, z.feld, i))}
                          />
                        </li>
                      ))}
                    </ol>
                  ) : null}
                </div>
              ))}
              <datalist id={VORSCHLAEGE_ID}>
                {transportVorschlaege(e, fahrzeuge).map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
              <div className="gesamt">
                <div className="gesamt-label">Gesamt</div>
                <div className="gesamt-zahl">{e.vorOrt + e.transport}</div>
              </div>
            </div>
          </Karte>
          <Karte titel="Notizen">
            <div className="stapel stapel-8">
              <textarea
                className="notizen"
                value={e.notizen}
                onChange={(ev) => setze("notizen")(ev.target.value)}
                placeholder="Lage, Übergaben, Besonderheiten …"
                aria-label="Notizen"
                maxLength={HOECHSTLAENGE.notizen}
              />
              <div className="neben">Keine Namen oder Diagnosen von Patienten eintragen.</div>
            </div>
          </Karte>
        </div>
      </main>

      <div className="fussleiste">
        <div className="fussleiste-innen">
          <div className={unvollstaendig ? "bereit bereit-offen" : "bereit"}>{bereitText(e)}</div>
          {bearbeiten ? <Knopf onClick={beiVerwerfen}>Änderungen verwerfen</Knopf> : null}
          <Knopf variante="primaer" zeichen="pfeil-rechts" className="knopf-breit" disabled={unvollstaendig} onClick={beiAbsenden}>
            {bearbeiten ? "Änderungen übernehmen" : "Einsatz absenden"}
          </Knopf>
        </div>
      </div>
    </>
  );
}

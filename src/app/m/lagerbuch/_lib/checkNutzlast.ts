/**
 * Die Nutzlast des Fahrzeug-Check-Abschlusses, aus der Komponente gehoben.
 *
 * KEIN "use client": die Typen liest auch `_actions/check.ts` (Teil 4), und ein
 * Wert aus einem Client-Modul kaeme dort als Client-Referenz an (Falle 6).
 *
 * WARUM SIE GEHOBEN WIRD (§12.1, Punkt 1): das Verfallsfeld im Zaehlschritt
 * (`CheckFlow.tsx:281`) und die Live-Vorschau `{n} laufen ab` (`:306`) sind die
 * EINZIGE Absicherung ihrer Fachlichkeit — `actions/check.test.ts:229` beweist
 * nur, dass der Server richtig zaehlt, WENN der Wert ankommt. Ob er ankommt,
 * prueft heute nichts.
 *
 * ⚠️ WAS DIE VORBELEGUNGEN KOSTEN (Geräte und Druck haben seit IDA-377 keine mehr), steht hier, damit es niemand spaeter
 * „entdeckt" (§5.8.1): serverseitig ist „gezaehlt und stimmt" von „nicht
 * gezaehlt" NICHT unterscheidbar. Ein durchgeklickter Check erzeugt einen
 * positiven, plausibel aussehenden Nachweis und — wenn der recorded Bestand
 * abwich — eine Korrekturbuchung in ein Journal, das weder UPDATE noch DELETE
 * kennt. Variante (c) (ein `gezaehlt: boolean` je Position) ist die einzige, die
 * das nachruestet; sie ist BACKLOG, nicht Spec 1 (§15), und sie steht hier, damit
 * sie eine Entscheidung bleibt und nicht als Nebenwirkung stattfindet.
 */
import { verfallStatus, type VerfallSchwellen } from "./domain/verfall";
import { MONAT_REGEX, type Zustand } from "./konstanten";

/**
 * IDA-433 — BZ-GERÄTE IM CHECK. Sie stehen wie Material in ihrem Fach und werden nur auf „da" geprüft.
 * In der Stichprobe des Kurzchecks und in den Plombenlisten tragen sie diese Vorsilbe vor ihrer Id, damit
 * sie neben den Soll-Positionen in denselben Listen laufen, ohne mit einer Positions-Id zu kollidieren.
 */
export const BZ_PRAEFIX = "bz:";
export const bzSchluessel = (id: string): string => `${BZ_PRAEFIX}${id}`;
/** Der Abschnitt im Zählschritt für ein BZ-Gerät ohne Fach. */
export const BZ_OHNE_FACH = "Ohne Fach";

export type CheckPositionEingabe = { id: string; artikelId: string; soll: number };
/** IDA-411: `selbsttest` = das Gerät wird nach seinem Selbsttest gefragt. */
export type CheckGeraetEingabe = {
  id: string; selbsttest?: boolean;
  /**
   * IDA-461: der Monat des gespeicherten Ablaufdatums (leer = keins) — nur bei einem Gerät, dessen
   * Datum der Check abfragt. Gesendet wird ein Monat nur, wenn er davon abweicht.
   */
  ablaufMonat?: string;
};
/**
 * IDA-448: `verfallErfasst` = die Flasche am Platz hat schon ein Datum. Dann wird ohne Tausch keins
 * gesendet (der Server verwürfe es ohnehin).
 */
export type CheckFlascheEingabe = { id: string; nennfuelldruckBar: number; verfallErfasst?: boolean };

/**
 * Die Antwort zu einem Gerät, wie die Helferin sie gibt. IDA-377: KEINE VORBELEGUNG mehr — bis hier
 * stand jedes Gerät auf „vorhanden, In Ordnung", und ein durchgetippter Check bezeugte Geräte, die
 * niemand angesehen hatte. Fehlt der Eintrag oder nur der Zustand eines vorhandenen Geräts, ist es
 * NICHT BEANTWORTET (`geraetBeantwortet`), und der Check lässt sich nicht abschließen.
 */
export type CheckGeraetAntwort = {
  vorhanden?: boolean; zustand?: Zustand; bemerkung?: string;
  /** IDA-411: „Selbsttest bestanden?" — nur bei Geräten mit dieser Frage. */
  selbsttest?: boolean;
  /** IDA-461: das Ablaufdatum vom Erste-Hilfe-Kasten („YYYY-MM"); fehlt, solange niemand es anfasst. */
  ablauf?: string;
};

/**
 * Beantwortet heißt: „fehlt" oder ein gewählter Zustand — und bei einem Gerät mit Selbsttest-Frage
 * (IDA-411) zusätzlich ja/nein zum Selbsttest. Ein fehlendes Gerät hat keinen Selbsttest.
 */
export function geraetBeantwortet(
  a: CheckGeraetAntwort | undefined, mitSelbsttest = false,
): boolean {
  if (a === undefined) return false;
  if (a.vorhanden === false) return true;
  if (a.zustand === undefined) return false;
  return !mitSelbsttest || a.selbsttest !== undefined;
}

/** IDA-411: auffällig heißt „fehlt", „Defekt" oder Selbsttest nicht bestanden. */
export function geraetAuffaellig(a: CheckGeraetAntwort | undefined): boolean {
  return a?.vorhanden === false || a?.zustand === "Defekt" || a?.selbsttest === false;
}

export type CheckZaehlung = {
  ist: Record<string, number | undefined>;
  nachfuell: Record<string, number | undefined>;
  /** IDA-247: bestaetigte Menge je Position in die Entnahmebox. Fehlt = 0. */
  box?: Record<string, number | undefined>;
  /**
   * IDA-442: die Zählung je Position beim Aufdecken ihres Fachs („Fach gezählt"). Gesendet wird sie
   * nur, wo sie von `ist` abweicht — dann sieht die Verwaltung einen Vermerk.
   */
  aufgedeckt?: Record<string, number | undefined>;
  geraete: Record<string, CheckGeraetAntwort | undefined>;
  druck: Record<string, number | undefined>;
  /** IDA-448: je Flasche `true` = gegen eine Reserveflasche getauscht. */
  tausch?: Record<string, boolean | undefined>;
  /** IDA-448: je Flasche der Verfall vom Etikett („YYYY-MM"), beim Tausch der neuen Flasche. */
  o2Verfall?: Record<string, string | undefined>;
  /** IDA-433: je BZ-Gerät `true` = da, `false` = fehlt; fehlt der Eintrag, ist es nicht geprüft. */
  bz?: Record<string, boolean | undefined>;
  /** ⚠️ NUR die GEAENDERTEN. Ein fehlender Eintrag laesst die Angabe
   *  unangetastet; `""`/`null` LOESCHT sie. IDA-412: nach sollPositionId (Fach). */
  verfaelle: Record<string, string | null | undefined>;
};

export type CheckNutzlast = {
  fahrzeugId: string;
  positionen: {
    sollPositionId: string; ist: number; nachfuellMenge: number; boxMenge: number;
    /** IDA-442: nur, wenn die Zählung nach dem Aufdecken geändert wurde. */
    istAufgedeckt?: number;
  }[];
  geraete: {
    geraetId: string; vorhanden: boolean; zustand?: Zustand; bemerkung?: string; selbsttest?: boolean;
    /** IDA-461: nur, wenn ein anderer Monat als der gespeicherte abgelesen wurde. */
    ablauf?: string;
  }[];
  flaschen: { flascheId: string; druckBar: number; getauscht?: true; verfall?: string }[];
  /** IDA-433: nur die geprüften BZ-Geräte. */
  bzGeraete: { bzGeraetId: string; vorhanden: boolean }[];
  /** IDA-412: je Fach. Der Server nimmt weiter auch `{ artikelId }` (Entwürfe von vorher). */
  verfaelle: { sollPositionId: string; verfall: string | null }[];
};

/**
 * Baut die Nutzlast aus Zaehlwerten und gemeldeten Verfaellen.
 *
 * DREI LISTEN WERDEN VOLLSTAENDIG GESENDET (Positionen, Geraete, Flaschen), die
 * VIERTE nur teilweise. Das ist kein Versehen: der Server prueft bei Geraeten und
 * Flaschen die ZUGEHOERIGKEIT (`check.ts:128`, `:139`), nicht die
 * Vollstaendigkeit — und bei den Verfaellen heisst ein fehlender Eintrag
 * ausdruecklich „unangetastet" (`check.ts:151-152`).
 *
 * ⚠️ `nachfuellMenge` WIRD HIER NICHT GEKLEMMT. Die Klemmung auf
 * `max(0, soll − ist)` ist serverseitig (`check.ts:95`) und bleibt es. Eine
 * zweite Klemmung hier verdeckte, ob die serverseitige noch da ist.
 */
export function checkNutzlast(args: {
  fahrzeugId: string;
  positionen: CheckPositionEingabe[];
  geraete: CheckGeraetEingabe[];
  flaschen: CheckFlascheEingabe[];
  /** IDA-433: die BZ-Geräte DIESES Checks (im Kurzcheck nur die gezogenen). */
  bz?: { id: string }[];
  z: CheckZaehlung;
}): CheckNutzlast {
  const { fahrzeugId, positionen, geraete, flaschen, z } = args;
  return {
    fahrzeugId,
    // `?? 0` seit DRK-304 (vorher `?? p.soll`) — DIE ANZEIGE UND DIE NUTZLAST
    // DUERFEN NICHT AUSEINANDERFALLEN. Die Komponente zeigt eine unberuehrte
    // Position als 0; ein Fallback auf das Soll schickte hier still etwas
    // anderes, als auf dem Schirm stand, und niemand sieht die Differenz.
    //
    // ⚠️ DER FALL ENTSTEHT AUS DER OBERFLAECHE NICHT MEHR: `CheckFlow.tsx`
    // sperrt „Weiter", solange eine Position unberuehrt ist, und sendet danach
    // fuer jede einen Wert. Das ist der Riegel, der 0 zu einer GEZAEHLTEN
    // Aussage macht — hier steht nur noch, was gilt, wenn er je umgangen wird.
    // Die Unterscheidung „gezaehlt" / „nicht gezaehlt" auf die LEITUNG zu
    // heben, ist Variante (c) im Kopf dieser Datei: Backlog, und sie soll eine
    // Entscheidung bleiben statt als Nebenwirkung stattzufinden.
    //
    // `??` und NICHT `||`: eine gezaehlte 0 ist eine Aussage („Fach leer"), und
    // `||` machte daraus wieder den Fallback.
    positionen: positionen.map((p) => {
      const ist = z.ist[p.id] ?? 0;
      const aufgedeckt = z.aufgedeckt?.[p.id];
      return {
        sollPositionId: p.id,
        ist,
        nachfuellMenge: z.nachfuell[p.id] ?? 0,
        // Ungeklemmt wie `nachfuellMenge` — die Klemmung auf den Ueberschuss
        // ist serverseitig (`check.ts`) und bleibt es.
        boxMenge: z.box?.[p.id] ?? 0,
        // IDA-442: nur eine ABWEICHENDE Zählung beim Aufdecken wird zum Vermerk.
        ...(aufgedeckt !== undefined && aufgedeckt !== ist ? { istAufgedeckt: aufgedeckt } : {}),
      };
    }),
    // IDA-377: was NICHT BEANTWORTET bzw. NICHT ABGELESEN ist, wird NICHT GESENDET — statt als „In
    // Ordnung" bzw. als voller Nennfülldruck. Die Oberfläche sperrt den Abschluss vorher; hier steht,
    // was gilt, wenn das je umgangen wird: kein Nachweis für etwas, das niemand angesehen hat.
    geraete: geraete.flatMap((g) => {
      const a = z.geraete[g.id];
      if (!a || !geraetBeantwortet(a, g.selbsttest === true)) return [];
      const vorhanden = a.vorhanden !== false;
      return [{
        geraetId: g.id, vorhanden,
        ...(vorhanden && a.zustand ? { zustand: a.zustand } : {}),
        ...(a.bemerkung ? { bemerkung: a.bemerkung } : {}),
        // Nur gefragt, nur vorhanden: ein Gerät ohne die Frage sendet nie einen Selbsttest.
        ...(vorhanden && g.selbsttest === true && a.selbsttest !== undefined
          ? { selbsttest: a.selbsttest } : {}),
        ...(vorhanden && g.ablaufMonat !== undefined && a.ablauf !== undefined
          && MONAT_REGEX.test(a.ablauf) && a.ablauf !== g.ablaufMonat ? { ablauf: a.ablauf } : {}),
      }];
    }),
    flaschen: flaschen.flatMap((f) => {
      const d = z.druck[f.id];
      if (d === undefined) return [];
      // IDA-448: beim Tausch Pflicht (die Oberfläche sperrt vorher), sonst nur, solange keins erfasst
      // ist. Ein Tippfehler im Monat wird ausgelassen statt gesendet — wie beim Materialverfall.
      const getauscht = z.tausch?.[f.id] === true;
      const v = z.o2Verfall?.[f.id];
      const verfall = v && MONAT_REGEX.test(v) && (getauscht || !f.verfallErfasst) ? v : undefined;
      return [{
        flascheId: f.id, druckBar: d,
        ...(getauscht ? { getauscht: true as const } : {}),
        ...(verfall ? { verfall } : {}),
      }];
    }),
    // Wie bei den Geräten: was nicht beantwortet ist, wird nicht gesendet.
    bzGeraete: (args.bz ?? []).flatMap((b) => {
      const da = z.bz?.[b.id];
      return da === undefined ? [] : [{ bzGeraetId: b.id, vorhanden: da }];
    }),
    verfaelle: Object.entries(z.verfaelle)
      // `undefined` = unangetastet und wird GAR NICHT gesendet.
      .filter(([, v]) => v !== undefined)
      // Formal falsche Monate werden AUSGELASSEN statt gesendet: der Server lehnt
      // sie ohnehin ab, und ein Tippfehler soll nicht den GANZEN Check-Abschluss
      // ablehnen — die uebrigen Angaben sind davon unberuehrt.
      .filter(([, v]) => !v || MONAT_REGEX.test(v))
      .map(([sollPositionId, v]) => ({ sollPositionId, verfall: v ? v : null })),
  };
}

/**
 * Die Live-Vorschau „{n} laufen ab" (`CheckFlow.tsx:306`): wie viele der GERADE
 * gemeldeten Verfaelle nicht gruen sind.
 *
 * ⚠️ SIE WIRFT NIE. Die Vorschau laeuft bei JEDEM Tastendruck; ein Wurf braeche
 * die Eingabe waehrend des Tippens ab — „2026-1" ist ein Zwischenzustand, kein
 * Fehler.
 */
export function zaehleAblaufende(
  verfaelle: Record<string, string | null | undefined>,
  schwellen: VerfallSchwellen,
  now: Date,
): number {
  let n = 0;
  for (const v of Object.values(verfaelle)) {
    if (!v || !MONAT_REGEX.test(v)) continue;
    if (verfallStatus(v, schwellen, now).ampel !== "gruen") n += 1;
  }
  return n;
}

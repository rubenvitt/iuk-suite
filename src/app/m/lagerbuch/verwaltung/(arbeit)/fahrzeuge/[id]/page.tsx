import { Button, Card } from "antd";
import { eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { SPACE } from "@/core/theme/tokens";
import { getDb, type DB } from "../../../../_db/client";
import { lagerorte } from "../../../../_db/schema";
import { ampelTon, fmtVerfall } from "../../../../_lib/format";
import {
  chargenJeArtikelAmLagerort,
  type ChargeZeile,
} from "../../../../_lib/lesepfade/artikel";
import { lagerorteFuerFlaschen } from "../../../../_lib/lesepfade/o2";
import { letzterCheckZeitpunkt } from "../../../../_lib/lesepfade/checks";
import { abweichungen, fachBlatt } from "../../../../_lib/lesepfade/fachblatt";
import {
  sollFuerFahrzeug,
  templateListeAktiv,
} from "../../../../_lib/lesepfade/fahrzeuge";
import { fachVerfallFuerLagerort, verfallFuerLagerort } from "../../../../_lib/lesepfade/verfall";
import { zugangsZiele } from "../../../../_lib/lesepfade/orte";
import { SCHRIFT } from "../../../../_lib/schrift";
import { FachBlatt } from "../../../../_ui/fachblatt/FachBlatt";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import { CheckDurchfuehrenKnopf } from "../CheckDurchfuehrenKnopf";
import { AufladenDialog } from "./AufladenDialog";
import { EinheitenartWahl } from "./EinheitenartWahl";
import { FahrzeugAktivToggle } from "./FahrzeugAktivToggle";
import { TemplateVerknuepfung } from "./TemplateVerknuepfung";
import { VerfallEditor, type VerfallAnzeigeZeile } from "./VerfallEditor";
import { WeitereAktionen } from "./WeitereAktionen";
import { blattAdresse, reiterAus } from "./reiter";
import { verwaltungDetailPfad } from "../../../../_lib/verwaltungPfad";
import { fmtDatumZeit } from "../../../../_lib/zeit";
import { FachplanWahl } from "./FachplanWahl";
import { VersorgungsWahl } from "./VersorgungsWahl";
import { lagerListe, versorgungslager } from "../../../../_lib/lesepfade/lager";
import {
  eigenerPlanVorschlaegeFuerEinheit, fachplanOptionen, fachplanVorschlag, typFuerEinheit,
} from "../../../../_lib/lesepfade/fachplaene";
import { stammTypen } from "../../../../_lib/stammTypen";
import { wartungsgeraeteJeFach, type WartungsFachGruppe } from "../../../../_lib/wartungsgeraete";
import { requireLagerbuchAdmin } from "../../../../_lib/zugang";

export const dynamic = "force-dynamic";

function verfallZeilen(
  soll: ReturnType<typeof sollFuerFahrzeug>,
  verfall: ReturnType<typeof verfallFuerLagerort>,
  chargen: Map<string, ChargeZeile[]>,
  /** IDA-412: das gemeldete Datum je Fach (sollPositionId → „YYYY-MM"). */
  fachVerfall: Map<string, string> = new Map(),
): VerfallAnzeigeZeile[] {
  const jeArtikel = new Map<string, {
    artikelId: string;
    artikelName: string;
    faecher: string[];
    /** IDA-412: je Fach das eigene Datum, wo eins gemeldet ist. */
    fachDaten: Map<string, string>;
    /* Je Artikel derselbe Wert an ALLEN seinen Soll-Positionen — der Bestand
     * haengt am (Lagerort, Artikel), nicht am Fach. */
    bestand: number;
    /* IDA-232 — die SUMME aller aktiven Positionen des Artikels, dieselbe
     * Rechnung wie „unter Soll" in `fahrzeugUebersicht`. */
    soll: number;
    einheit: string;
  }>();

  for (const position of soll) {
    if (position.entfernt) continue;
    const vorhanden = jeArtikel.get(position.artikelId);
    if (vorhanden) {
      if (!vorhanden.faecher.includes(position.fachLabel)) {
        vorhanden.faecher.push(position.fachLabel);
      }
      const datum = fachVerfall.get(position.id);
      if (datum) vorhanden.fachDaten.set(position.fachLabel, datum);
      vorhanden.soll += position.soll;
      continue;
    }
    jeArtikel.set(position.artikelId, {
      artikelId: position.artikelId,
      artikelName: position.artikelName,
      faecher: [position.fachLabel],
      fachDaten: new Map(fachVerfall.has(position.id)
        ? [[position.fachLabel, fachVerfall.get(position.id)!]] : []),
      bestand: position.fahrzeugBestand,
      soll: position.soll,
      einheit: position.einheit,
    });
  }

  return Array.from(jeArtikel.values()).map((artikel) => {
    const eintrag = verfall.get(artikel.artikelId) ?? null;
    return {
      artikelId: artikel.artikelId,
      artikelName: artikel.artikelName,
      // IDA-412: liegt der Artikel in mehreren Fächern, steht je Fach sein Datum dabei —
      // „Schublade 1 03/2027 · Rucksack 06/2027". Ein Fach ohne eigenes zeigt nur den Namen.
      fachText: artikel.faecher.length > 1
        ? artikel.faecher
          .map((f) => (artikel.fachDaten.has(f) ? `${f} ${fmtVerfall(artikel.fachDaten.get(f)!)}` : f))
          .join(" · ")
        : artikel.faecher.join(" · "),
      verfall: eintrag?.verfall ?? null,
      statusTon: eintrag ? ampelTon(eintrag.ampel) : null,
      statusText: eintrag?.text ?? null,
      // IDA-232 — aus der Quelle, nicht aus dem Ton (DRK-340, s. u.).
      abgelaufen: eintrag?.abgelaufen ?? false,
      bestand: artikel.bestand,
      soll: artikel.soll,
      einheit: artikel.einheit,
      chargen: chargen.get(artikel.artikelId) ?? [],
    };
  });
}

/** Zeile unter dem Namen: Kennung, letzter Check, Lager, Vorlage mit ihren Abweichungen. */
function Unterzeile({ teile }: { teile: (ReactNode | null)[] }): ReactNode {
  const da = teile.filter((t) => t !== null);
  return (
    <span data-rolle="einheit-zeile" style={{ display: "inline-flex", flexWrap: "wrap", columnGap: SPACE.md, rowGap: SPACE.xs }}>
      {da.map((t, i) => <span key={i}>{t}</span>)}
    </span>
  );
}

/**
 * Zweite Zugriffslinie neben dem Verwaltungs-Layout: Eine bekannte Lager-ID
 * ist noch kein Fahrzeugblatt. Alle Client-Inseln erhalten nur serielle DTOs.
 *
 * IDA-538 — das Blatt IST das Fahrzeug mit seinen Fächern (`_ui/fachblatt/`). Die Liste daneben zeigt
 * denselben Bestand als eine Tabelle, die Einstellungen sind eine eigene Ansicht hinter dem Menü.
 */
export function fahrzeugInhalt(
  db: DB,
  id: string,
  jetzt: Date,
  /** Geräte, die nur in der Gerätewartung stehen, je Fach (`_lib/wartungsgeraete.ts`); nur lesend. */
  wartungsgeraete: readonly WartungsFachGruppe[] = [],
): ReactNode {
  const fahrzeug = db.select().from(lagerorte).where(eq(lagerorte.id, id)).get();
  const daten = fachBlatt(db, { art: "einheit", id }, jetzt, wartungsgeraete);
  if (!fahrzeug || !daten) notFound();

  const bestand = {
    eintraege: verfallZeilen(
      sollFuerFahrzeug(db, id),
      verfallFuerLagerort(db, id, jetzt),
      // EINE Aggregation fuer das ganze Blatt — `chargenMitRest` je Artikel waere
      // bei 60 Soll-Positionen 60 Vollaggregationen (§5.2.3).
      chargenJeArtikelAmLagerort(db, id),
      fachVerfallFuerLagerort(db, id),
    ),
    // DRK-366 — dieselbe Liste, die die Action prüft: die Seite bietet nichts an,
    // was die Buchung danach verwirft.
    ruecklaufZiele: zugangsZiele(db).map(({ id: zielId, name }) => ({ id: zielId, name })),
    einheitenart: fahrzeug.einheitenart,
    aktiv: fahrzeug.aktiv,
  };
  const geprueft = letzterCheckZeitpunkt(db, id);
  const anders = daten.vorlage ? abweichungen(db, id).length : 0;

  return (
    <>
      <SeitenKopf
        titel={fahrzeug.name}
        beschreibung={(
          <Unterzeile
            teile={[
              fahrzeug.aktiv ? null : <strong key="aus">außer Dienst</strong>,
              fahrzeug.kennung ? <span key="k" style={SCHRIFT.mono}>{fahrzeug.kennung}</span> : null,
              geprueft ? `zuletzt geprüft ${fmtDatumZeit(geprueft)}` : "noch nie geprüft",
              // IDA-450: aus welchem Lager der Check nachfüllt. Nur zu nennen, wo es mehr als eins gibt.
              lagerListe(db).length > 1 ? `Lager ${versorgungslager(db, id).name}` : null,
              daten.vorlage ? (
                <Link key="v" href={verwaltungDetailPfad("vorlagen", daten.vorlage.id)} data-rolle="vorlage-link">
                  {`Vorlage ${daten.vorlage.name}${anders > 0 ? `, ${anders} ${anders === 1 ? "Abweichung" : "Abweichungen"}` : ""}`}
                </Link>
              ) : null,
            ]}
          />
        )}
        zurueck={fahrzeug.einheitenart === "tasche"
          ? { titel: "Taschen", href: "/verwaltung/taschen" }
          : { titel: "Fahrzeuge", href: "/verwaltung/fahrzeuge" }}
        aktionen={(
          <>
            {/*
              NUR AM AKTIVEN FAHRZEUG (DRK-305, DRK-485): die Check-Seite kennt nur aktive, und die
              Action nimmt auf eine stillgelegte Einheit nichts mehr an. Ein Knopf, der woanders
              landet, als er verspricht, ist schlimmer als keiner.
            */}
            {fahrzeug.aktiv ? (
              <>
                <CheckDurchfuehrenKnopf fahrzeugId={fahrzeug.id} beschriftung="Check durchführen" primaer />
                <AufladenDialog
                  fahrzeugId={fahrzeug.id}
                  einheitenart={fahrzeug.einheitenart}
                  artikel={daten.vorrat.artikel.map((a) => ({ ...a, fach: "" }))}
                />
                <Button href={verwaltungDetailPfad("fahrzeuge", fahrzeug.id, "zaehlen")}>Zählen</Button>
              </>
            ) : null}
            <WeitereAktionen fahrzeugId={fahrzeug.id} lagerorte={lagerorteFuerFlaschen(db)} />
          </>
        )}
      />
      <FachBlatt
        daten={daten}
        bestand={bestand}
        liste={(
          <>
            <VerfallEditor
              lagerortId={fahrzeug.id}
              eintraege={bestand.eintraege}
              einheitenart={fahrzeug.einheitenart}
              ruecklaufZiele={bestand.ruecklaufZiele}
            />
            <WartungsgeraeteImFach gruppen={wartungsgeraete} />
          </>
        )}
      />
    </>
  );
}

function Abschnitt({ titel, children }: { titel: string; children: ReactNode }): ReactNode {
  return (
    <section style={{ marginBlockEnd: SPACE.lg }}>
      <h2 style={{ ...SCHRIFT.abschnitt, marginBlockStart: 0, marginBlockEnd: SPACE.sm }}>{titel}</h2>
      <Card>{children}</Card>
    </section>
  );
}

/**
 * Was eine Einheit einmal bekommt und selten ändert: Art, Vorlage, Fachplan, Lager, Status.
 * `typen`: Stammfahrzeug → Typ, für den Fachplan-Vorschlag (IDA-441, `_lib/stammTypen.ts`).
 */
export function einstellungenInhalt(db: DB, id: string, typen: ReadonlyMap<string, string> = new Map()): ReactNode {
  const fahrzeug = db.select().from(lagerorte).where(eq(lagerorte.id, id)).get();
  const daten = fachBlatt(db, { art: "einheit", id });
  if (!fahrzeug || !daten) notFound();
  const plaene = fachplanOptionen(db, id);
  const lager = lagerListe(db);
  return (
    <>
      <SeitenKopf titel="Einstellungen" zurueck={{ titel: fahrzeug.name, href: blattAdresse(id, "faecher") }} />
      <Abschnitt titel="Art">
        <EinheitenartWahl id={id} einheitenart={fahrzeug.einheitenart} />
      </Abschnitt>
      <Abschnitt titel="Vorlage">
        <TemplateVerknuepfung
          fahrzeugId={id}
          aktuelleVorlage={daten.vorlage}
          vorlagen={templateListeAktiv(db)}
          hatPositionen={daten.positionen.length > 0}
          einheitenart={fahrzeug.einheitenart}
        />
      </Abschnitt>
      <Abschnitt titel="Fachplan">
        <FachplanWahl
          einheitId={id}
          aktuell={fahrzeug.fachplanId}
          plaene={plaene}
          vorschlag={fahrzeug.fachplanId ? null : fachplanVorschlag(plaene.filter((p) => !p.eigen), typFuerEinheit(fahrzeug, typen))}
          eigeneVorschlaege={eigenerPlanVorschlaegeFuerEinheit(db, id, typen)}
        />
      </Abschnitt>
      {lager.length > 1 ? (
        <Abschnitt titel="Versorgt aus">
          <VersorgungsWahl einheitId={id} aktuell={versorgungslager(db, id).id} lager={lager} />
        </Abschnitt>
      ) : null}
      <Abschnitt titel="Status">
        {/* DRK-309: die Rückfrage vor dem Löschen nennt die Art der Einheit. */}
        <FahrzeugAktivToggle id={id} name={fahrzeug.name} aktiv={fahrzeug.aktiv} einheitenart={fahrzeug.einheitenart} />
      </Abschnitt>
    </>
  );
}

/**
 * Geräte, die nur in der Gerätewartung stehen, unter ihrem Fach. Nur lesend: gepflegt werden sie in der
 * Wartung. Ohne Geräte steht hier nichts. Ohne `Typography` (Falle 1: hier ist Server-Code).
 */
export function WartungsgeraeteImFach({ gruppen }: { gruppen: readonly WartungsFachGruppe[] }): ReactNode {
  if (gruppen.length === 0) return null;
  return (
    <section data-rolle="wartungsgeraete">
      <h2 style={{ ...SCHRIFT.abschnitt, marginBlockStart: SPACE.lg, marginBlockEnd: SPACE.sm }}>
        Geräte aus der Wartung
      </h2>
      <Card>
        <ul style={{ margin: 0, paddingInlineStart: 0, listStyle: "none", display: "grid", gap: SPACE.sm }}>
          {gruppen.map((g) => (
            <li key={g.fach} data-fach={g.fach}>
              <strong>{g.fach || "Ohne Fach"}</strong>{": "}{g.namen.join(", ")}
            </li>
          ))}
        </ul>
      </Card>
    </section>
  );
}

export default async function FahrzeugBlatt({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ reiter?: string | string[] }>;
}) {
  await requireLagerbuchAdmin();
  const { id } = await params;
  const { reiter } = await searchParams;
  const db = getDb();
  if (reiterAus(typeof reiter === "string" ? reiter : null) === "einstellungen") return einstellungenInhalt(db, id, stammTypen());
  const stammId = db.select({ stammId: lagerorte.stammId }).from(lagerorte).where(eq(lagerorte.id, id)).get()?.stammId ?? null;
  return fahrzeugInhalt(db, id, new Date(), wartungsgeraeteJeFach(stammId));
}

export const metadata = { title: "Einheit" };

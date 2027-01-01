import type { ReactNode } from "react";
import { getDb, type DB } from "../../../_db/client";
import { zeitraumAus } from "../../../_lib/format";
import { CHECK_GRENZE } from "../../../_lib/grenzen";
import { checkHistorie, type CheckHistorieZeile } from "../../../_lib/lesepfade/checks";
import { fahrzeugListe } from "../../../_lib/lesepfade/fahrzeuge";
import { standortWerte } from "../../../_lib/standortWerte";
import { verwaltungDetailPfad } from "../../../_lib/verwaltungPfad";
import { fmtDatumZeit } from "../../../_lib/zeit";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { ChecksListe, type CheckAnzeigeZeile } from "./ChecksListe";

export const dynamic = "force-dynamic";

type CheckSuchparameter = {
  fz?: string;
  von?: string;
  bis?: string;
  /**
   * DRK-196 — „auch laufende Checks zeigen". `"1"` oder nichts; jeder andere
   * Wert zaehlt als nichts. Eine Zeichenkette und kein Boolescher Wert, weil
   * der Filter ueber die Adresszeile laeuft (`useUrlFilter`).
   */
  offen?: string;
};

const mal = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`;

export function anzeigeZeile(z: CheckHistorieZeile): CheckAnzeigeZeile {
  const offen = [
    z.unlesbar && "nicht lesbar",
    z.offen > 0 && mal(z.offen, "fehlt weiter", "fehlen weiter"),
    z.flaschenAbgelaufen > 0 && mal(z.flaschenAbgelaufen, "Flasche abgelaufen", "Flaschen abgelaufen"),
    z.flaschenAuffaellig > 0 && mal(z.flaschenAuffaellig, "Flasche wechseln", "Flaschen wechseln"),
    z.geraeteAuffaellig > 0 && mal(z.geraeteAuffaellig, "Gerät auffällig", "Geräte auffällig"),
    z.plombenOffen > 0 && mal(z.plombenOffen, "Plombe offen", "Plomben offen"),
  ];
  const getan = [
    z.nachgefuellt > 0 && `${z.nachgefuellt} nachgefüllt`,
    (z.aufgefuellt ?? 0) > 0 && `${z.aufgefuellt} aufgefüllt`,
    (z.ausgesondert ?? 0) > 0 && `${z.ausgesondert} ausgesondert`,
    (z.zurueckgelegt ?? 0) > 0 && `${z.zurueckgelegt} zurückgelegt`,
    z.korrigiert > 0 && `${z.korrigiert} korrigiert`,
  ];
  const laeuft = z.completedAt === null;
  const nur = (teile: (string | false)[]) => (laeuft ? [] : teile.filter((t): t is string => t !== false));
  return {
    id: z.id, href: verwaltungDetailPfad("checks", z.id), name: z.fahrzeugName, wer: z.wer, laeuft,
    wann: z.completedAt ? fmtDatumZeit(z.completedAt) : z.unlesbar ? "nicht lesbar" : mal(z.positionen, "Artikel geprüft", "Artikel geprüft"),
    art: z.art === "kurz" ? "Kurzcheck" : z.art === "verwaltung" ? "in der Verwaltung" : null,
    offen: nur(offen), getan: nur(getan),
  };
}

export function checksInhalt(
  db: DB,
  suchparameter: CheckSuchparameter,
): ReactNode {
  const fahrzeuge = fahrzeugListe(db)
    .map((fahrzeug) => ({
      id: fahrzeug.id,
      name: fahrzeug.name,
      kennung: fahrzeug.kennung,
      // DRK-309: macht die Zielwahl nach „tasche" durchsuchbar.
      einheitenart: fahrzeug.einheitenart,
      typ: "fahrzeug" as const,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
  const fz = fahrzeuge.some((fahrzeug) => fahrzeug.id === suchparameter.fz)
    ? suchparameter.fz ?? ""
    : "";
  const zeitraum = zeitraumAus(suchparameter.von, suchparameter.bis);
  const von = zeitraum.von ? suchparameter.von?.trim() ?? "" : "";
  const bis = zeitraum.bis ? suchparameter.bis?.trim() ?? "" : "";
  // DRK-196: genau `"1"`, nicht „irgendein Wert ist wahr" — ein `?offen=0` aus
  // einem kopierten Link setzte den Schalter sonst, statt ihn zu loeschen.
  const mitOffenen = suchparameter.offen === "1";
  const historie = checkHistorie(db, {
    fahrzeugId: fz || undefined,
    von: zeitraum.von,
    bis: zeitraum.bis,
    grenze: CHECK_GRENZE,
    mitOffenen,
  });
  return (
    <>
      <SeitenKopf titel="Checks" />
      <ChecksListe
        fz={fz} von={von} bis={bis} mitOffenen={mitOffenen} einheiten={standortWerte(fahrzeuge)} hinweise={zeitraum.hinweise}
        zeilen={historie.zeilen.map(anzeigeZeile)} mehr={historie.mehrVorhanden}
      />
    </>
  );
}

export default async function ChecksSeite({
  searchParams,
}: {
  searchParams: Promise<CheckSuchparameter>;
}) {
  await requireLagerbuchAdmin();
  return checksInhalt(getDb(), await searchParams);
}

export const metadata = { title: "Checks" };

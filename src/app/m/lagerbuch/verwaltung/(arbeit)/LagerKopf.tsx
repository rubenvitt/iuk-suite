import type { ReactNode } from "react";
import type { DB } from "../../_db/client";
import { BUNDLAGER_ID, ENTNAHMEBOX_NAME, HANDLAGER_ID, type LagerId } from "../../_lib/konstanten";
import { lagerZahlen } from "../../_lib/lesepfade/ablauf";
import { lagerListe } from "../../_lib/lesepfade/lager";
import { Wahlen } from "../../_ui/fachblatt/Liste";
import { LinkPillen } from "../../_ui/Pillen";
import { SeitenKopf } from "../../_ui/SeitenKopf";

/**
 * IDA-538 — DER EINE KOPF DES LAGERS: erst wo, dann was. Ersetzt sechs gleichrangige Reiter und den
 * Lagerumschalter, der auf drei Seiten noch einmal stand. Jede Ansicht behält ihre Adresse.
 */
export type LagerAnsicht = "alle" | "bestellen" | "ablauf";

const mit = (pfad: string, lager: LagerId) => (lager === HANDLAGER_ID ? pfad : `${pfad}?lager=${lager}`);

export function LagerKopf({ db, ort, ansicht, jetzt, titel = "Lager", beschreibung, aktionen }: {
  db: DB; ort: LagerId | "box"; ansicht?: LagerAnsicht; jetzt: Date; titel?: string; beschreibung?: ReactNode; aktionen?: ReactNode;
}) {
  const lager = lagerListe(db);
  const zahlen = ort === "box" ? null : lagerZahlen(db, ort, jetzt);
  return (
    <>
      <SeitenKopf titel={titel} beschreibung={beschreibung} aktionen={aktionen} />
      <Wahlen>
        <LinkPillen
          name="Lager" wert={ort}
          werte={[
            ...lager.map((l) => ({ wert: l.id, text: l.name, href: l.id === BUNDLAGER_ID ? "/verwaltung/bundlager" : "/verwaltung/artikel" })),
            { wert: "box", text: ENTNAHMEBOX_NAME, href: "/verwaltung/entnahmebox" },
          ]}
        />
        {zahlen && ort !== "box" ? (
          <LinkPillen
            name="Ansicht" wert={ansicht ?? null}
            werte={[
              { wert: "alle", text: "Alle", href: ort === BUNDLAGER_ID ? "/verwaltung/bundlager" : "/verwaltung/artikel" },
              { wert: "bestellen", text: "Bestellen", zahl: zahlen.bestellen, href: mit("/verwaltung/bestellung", ort) },
              { wert: "ablauf", text: "Läuft ab", zahl: zahlen.ablauf, href: mit("/verwaltung/verfall", ort) },
            ]}
          />
        ) : null}
      </Wahlen>
    </>
  );
}

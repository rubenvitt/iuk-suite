import type { ReactNode } from "react";
import { getDb, type DB } from "../../../_db/client";
import { fachplanListe } from "../../../_lib/lesepfade/fachplaene";
import { verwaltungDetailPfad } from "../../../_lib/verwaltungPfad";
import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { FachplanTabelle, type FachplanAnzeigeZeile } from "./FachplanTabelle";
import { NeuFachplan } from "./NeuFachplan";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";

export const dynamic = "force-dynamic";

/**
 * IDA-441 — DIE FACHPLÄNE: je Fahrzeugtyp, wo welches Fach liegt. Unabhängig von den Vorlagen —
 * die sagen, WAS in ein Fach gehört, der Fachplan, WO es am Fahrzeug liegt.
 */
export function fachplaeneInhalt(db: DB): ReactNode {
  const zeilen: FachplanAnzeigeZeile[] = fachplanListe(db).map((p) => ({
    id: p.id,
    name: p.name,
    detailHref: verwaltungDetailPfad("fachplaene", p.id),
    faecher: p.faecher,
    einheiten: p.einheiten.length,
    einheitenText: p.einheiten.length === 0 ? "noch keine" : p.einheiten.map((e) => e.name).join(", "),
  }));
  return (
    <>
      <SeitenKopf
        titel="Fachpläne"
        beschreibung="Wo welches Fach am Fahrzeug liegt. Der Check läuft in dieser Reihenfolge um die Einheit."
        aktionen={<NeuFachplan />}
      />
      <FachplanTabelle zeilen={zeilen} />
    </>
  );
}

export default async function FachplaeneSeite() {
  await requireLagerbuchAdmin();
  return fachplaeneInhalt(getDb());
}

export const metadata = { title: "Fachpläne" };

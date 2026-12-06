import { Card } from "antd";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { SPACE } from "@/core/theme/tokens";
import { Kennzahlen } from "@/core/kennzahl/Kennzahl";
import { getDb, type DB } from "../../../../_db/client";
import { lagerorte } from "../../../../_db/schema";
import { fachSchluessel } from "../../../../_lib/domain/laufweg";
import { fachplanDetail, fachplanOptionen, lageWarnungen, passtZumTyp, typFuerEinheit } from "../../../../_lib/lesepfade/fachplaene";
import { stammTypen } from "../../../../_lib/stammTypen";
import { verwaltungDetailPfad } from "../../../../_lib/verwaltungPfad";
import { Kachel } from "../../../../_ui/Kachel";
import { Lagekarte } from "../../../../_ui/Lagekarte";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import { EinheitenZuweisung } from "./EinheitenZuweisung";
import { FaecherEditor } from "./FaecherEditor";
import { FachplanAktionen } from "./FachplanAktionen";

export const dynamic = "force-dynamic";

export function fachplanInhalt(db: DB, id: string, typen: ReadonlyMap<string, string> = new Map()): ReactNode {
  const plan = fachplanDetail(db, id);
  if (!plan) notFound();

  const planName = new Map(fachplanOptionen(db).map((p) => [p.id, p.name]));
  const alle = db.select({
    id: lagerorte.id, name: lagerorte.name, aktiv: lagerorte.aktiv, stammId: lagerorte.stammId,
    fachplanId: lagerorte.fachplanId,
  }).from(lagerorte).where(eq(lagerorte.typ, "fahrzeug")).all()
    .filter((e) => e.aktiv || e.fachplanId === id)
    .sort((a, b) => a.name.localeCompare(b.name, "de", { numeric: true }));
  const verfuegbar = alle.filter((e) => e.fachplanId !== id).map((e) => ({
    id: e.id,
    name: e.name,
    href: verwaltungDetailPfad("fahrzeuge", e.id),
    andererPlan: e.fachplanId ? planName.get(e.fachplanId) ?? null : null,
    passt: passtZumTyp(plan.name, typFuerEinheit(e, typen)),
  })).sort((a, b) => Number(b.passt) - Number(a.passt));

  // Was an den Einheiten auf diesem Plan steht, aber im Plan keine Lage hat.
  const vorschlaege = [...new Map(plan.einheiten
    .flatMap((e) => lageWarnungen(db, e.id).ohneLage)
    .map((l) => [fachSchluessel(l), l])).values()]
    .sort((a, b) => a.localeCompare(b, "de", { numeric: true }));

  return (
    <>
      <SeitenKopf
        titel={plan.name}
        zurueck={{ titel: "Alle Fachpläne", href: "/verwaltung/fachplaene" }}
        aktionen={<FachplanAktionen id={plan.id} name={plan.name} einheiten={plan.einheiten.length} />}
      />
      <Kennzahlen>
        <Kachel zahl={plan.faecher.length} beschriftung="Fächer" href={plan.faecher.length > 0 ? "#faecher" : undefined} />
        <Kachel zahl={plan.einheiten.length} beschriftung="Einheiten" href={plan.einheiten.length > 0 ? "#einheiten" : undefined} />
        <Kachel
          zahl={vorschlaege.length}
          beschriftung="Fächer ohne Lage"
          ton={vorschlaege.length > 0 ? "gelb" : plan.einheiten.length > 0 ? "ok" : undefined}
          href={vorschlaege.length > 0 ? "#faecher" : undefined}
        />
      </Kennzahlen>

      <Card title="Lagekarte" style={{ marginBlockEnd: SPACE.lg }}>
        <Lagekarte faecher={plan.faecher} />
      </Card>

      <Card id="faecher" title="Fächer" style={{ marginBlockEnd: SPACE.lg }}>
        <FaecherEditor
          fachplanId={plan.id}
          faecher={plan.faecher}
          vorschlaege={vorschlaege}
          einheiten={plan.einheiten.length}
        />
      </Card>

      <Card id="einheiten" title="Einheiten">
        <EinheitenZuweisung
          fachplanId={plan.id}
          zugewiesen={plan.einheiten.map((e) => ({ ...e, href: verwaltungDetailPfad("fahrzeuge", e.id) }))}
          verfuegbar={verfuegbar}
        />
      </Card>
    </>
  );
}

export default async function FachplanSeite({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return fachplanInhalt(getDb(), id, stammTypen());
}

export const metadata = { title: "Fachplan" };

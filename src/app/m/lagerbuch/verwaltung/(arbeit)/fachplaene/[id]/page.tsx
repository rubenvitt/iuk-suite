import { Card } from "antd";
import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { SPACE } from "@/core/theme/tokens";
import { Kennzahlen } from "@/core/kennzahl/Kennzahl";
import { getDb, type DB } from "../../../../_db/client";
import { lagerorte } from "../../../../_db/schema";
import { fachSchluessel } from "../../../../_lib/domain/laufweg";
import { amFahrzeug } from "../../../../_lib/domain/taschen";
import { fachplanDetail, fachplanOptionen, lageWarnungen, passtZumTyp, typFuerEinheit } from "../../../../_lib/lesepfade/fachplaene";
import { stammTypen } from "../../../../_lib/stammTypen";
import { verwaltungDetailPfad } from "../../../../_lib/verwaltungPfad";
import { Kachel } from "../../../../_ui/Kachel";
import { Lagekarte } from "../../../../_ui/Lagekarte";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import { EinheitenZuweisung } from "./EinheitenZuweisung";
import { FaecherEditor } from "./FaecherEditor";
import { GrundrissEditor } from "./GrundrissEditor";
import { FachplanAktionen } from "./FachplanAktionen";
import { requireLagerbuchAdmin } from "../../../../_lib/zugang";

export const dynamic = "force-dynamic";

export function fachplanInhalt(db: DB, id: string, typen: ReadonlyMap<string, string> = new Map()): ReactNode {
  const plan = fachplanDetail(db, id);
  if (!plan) notFound();

  const planName = new Map(fachplanOptionen(db).map((p) => [p.id, p.name]));
  // IDA-484: ein eigener Plan gehört genau einer Einheit; er wird von dort aus gepflegt.
  const eigenHref = plan.eigenVon ? verwaltungDetailPfad("fahrzeuge", plan.eigenVon.id) : null;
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
    andererPlan: e.fachplanId ? planName.get(e.fachplanId) ?? "eigener Plan" : null,
    passt: passtZumTyp(plan.name, typFuerEinheit(e, typen)),
  })).sort((a, b) => Number(b.passt) - Number(a.passt));

  // Was an den Einheiten auf diesem Plan steht, aber im Plan keine Lage hat.
  const vorschlaege = [...new Map(plan.einheiten
    .flatMap((e) => lageWarnungen(db, e.id).ohneLage)
    .map((l) => [fachSchluessel(l), l])).values()]
    .sort((a, b) => a.localeCompare(b, "de", { numeric: true }));

  // Was in einer Tasche liegt, liegt auf deren Umriss, nicht auf dem des Fahrzeugs (IDA-540).
  const aussen = plan.faecher.filter(amFahrzeug);

  return (
    <>
      <SeitenKopf
        titel={plan.name}
        zurueck={plan.eigenVon && eigenHref
          ? { titel: plan.eigenVon.name, href: eigenHref }
          : { titel: "Alle Fachpläne", href: "/verwaltung/fachplaene" }}
        aktionen={(
          <FachplanAktionen
            id={plan.id}
            name={plan.name}
            einheiten={plan.einheiten.filter((e) => e.id !== plan.eigenVon?.id).length}
            eigenVon={plan.eigenVon && eigenHref ? { name: plan.eigenVon.name, href: eigenHref } : null}
          />
        )}
      />
      <Kennzahlen>
        <Kachel zahl={plan.faecher.length} beschriftung="Fächer" href={plan.faecher.length > 0 ? "#faecher" : undefined} />
        {plan.eigenVon ? null : (
          <Kachel zahl={plan.einheiten.length} beschriftung="Einheiten" href={plan.einheiten.length > 0 ? "#einheiten" : undefined} />
        )}
        <Kachel
          zahl={vorschlaege.length}
          beschriftung="Fächer ohne Lage"
          ton={vorschlaege.length > 0 ? "gelb" : plan.einheiten.length > 0 ? "ok" : undefined}
          href={vorschlaege.length > 0 ? "#faecher" : undefined}
        />
      </Kennzahlen>

      <Card title="Lagekarte" style={{ marginBlockEnd: SPACE.lg }}>
        {aussen.length > 0 ? (
          <GrundrissEditor
            // Nach dem Speichern oder einem neuen Fach beginnt der Editor mit dem gespeicherten Stand.
            key={JSON.stringify([plan.umriss, aussen.map((f) => [f.id, f.kasten, f.seite, f.reihenfolge])])}
            fachplanId={plan.id}
            umriss={plan.umriss}
            faecher={aussen.map((f) => ({ id: f.id, name: f.name, seite: f.seite, reihenfolge: f.reihenfolge, kasten: f.kasten }))}
          />
        ) : (
          <Lagekarte faecher={[]} umriss={plan.umriss} />
        )}
      </Card>

      <Card id="faecher" title="Fächer" style={{ marginBlockEnd: SPACE.lg }}>
        <FaecherEditor
          fachplanId={plan.id}
          faecher={plan.faecher}
          vorschlaege={vorschlaege}
          einheiten={plan.einheiten.length}
        />
      </Card>

      {plan.eigenVon ? null : (
        <Card id="einheiten" title="Einheiten">
          <EinheitenZuweisung
            fachplanId={plan.id}
            zugewiesen={plan.einheiten.map((e) => ({ ...e, href: verwaltungDetailPfad("fahrzeuge", e.id) }))}
            verfuegbar={verfuegbar}
          />
        </Card>
      )}
    </>
  );
}

export default async function FachplanSeite({ params }: { params: Promise<{ id: string }> }) {
  await requireLagerbuchAdmin();
  const { id } = await params;
  return fachplanInhalt(getDb(), id, stammTypen());
}

export const metadata = { title: "Fachplan" };

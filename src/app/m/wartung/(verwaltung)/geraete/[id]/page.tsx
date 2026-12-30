import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { auditActor, auditDenied } from "@/core/audit/server";
import { qrSvg } from "@/core/qr";
import { bereitgestellteFahrzeuge } from "@/app/m/fahrzeuge/_lib/bereitstellung";
import { getDb } from "../../../_db/client";
import { linkBasisAus, qrZiel } from "../../../_lib/ansicht";
import { bekannteOrte, darfEndgueltigLoeschen, ladeArten, ladeEinsatz, ladeEntnahmen, ladeGeraet, ladeKatalog, ladeGruppen, ladeInhalt, ladeMaengel, ladeUnterlagen, ladeVerlauf } from "../../../_lib/daten";
import { idSchema } from "../../../_lib/eingabe";
import { fahrzeugWahl } from "../../../_lib/fahrzeugbezug";
import { heute } from "../../../_lib/heute";
import { unterwegsStand } from "../../../_lib/unterwegs";
import { einsatzText, unterwegsText } from "../../../_lib/unterwegsText";
import { requireVerwalter, verwaltetGruppe } from "../../../_lib/zugang";
import { GeraetAkte } from "../../../_ui/GeraetAkte";

export const dynamic = "force-dynamic";

/** Die Akte eines Geräts — nur für Verwalter seiner Gruppe; die Gruppe kommt aus der Datenbank (IDOR). */
export default async function AktenSeite({ params }: { params: Promise<{ id: string }> }) {
  const { viewer, rechte } = await requireVerwalter();
  const { id } = await params;
  if (!idSchema.safeParse(id).success) notFound();
  const db = getDb();
  const tag = heute();
  const g = ladeGeraet(db, id, tag);
  if (!g) notFound();
  if (!verwaltetGruppe(rechte, g.gruppeId)) {
    auditDenied("wartung", auditActor(viewer));
    notFound();
  }
  const kopf = await headers();
  // Eine Kiste zeigt, was unterwegs ist; ein Gerät, seit wann und bei wem es im Einsatz ist (IDA-369).
  const einsatz = g.kiste ? null : ladeEinsatz(db, id);
  return (
    <GeraetAkte
      g={g}
      inhalt={g.kiste ? ladeInhalt(db, id) : []}
      maengel={ladeMaengel(db, { gruppen: null, geraetId: id, offen: true })}
      verlauf={ladeVerlauf(db, { gruppen: null, geraetId: id, grenze: 200 })}
      unterlagen={ladeUnterlagen(db, id)}
      entnahmen={ladeEntnahmen(db, id, 20)}
      unterwegsText={g.kiste ? unterwegsText(unterwegsStand(db, id), true) : einsatz && einsatzText(einsatz, true)}
      darfLoeschen={darfEndgueltigLoeschen(db, id)}
      qr={await qrSvg(qrZiel(linkBasisAus(kopf), id))}
      adresse={linkBasisAus(kopf).replace(/^https?:\/\//, "")}
      heute={tag}
      arten={ladeArten(db).map((a) => ({ id: a.id, name: a.name, einzahl: a.einzahl, ikone: a.ikone }))}
      gruppen={ladeGruppen(db).filter((x) => verwaltetGruppe(rechte, x.id)).map((x) => ({ id: x.id, name: x.name }))}
      orte={bekannteOrte(db)}
      fahrzeuge={fahrzeugWahl(bereitgestellteFahrzeuge().fahrzeuge)}
      katalog={ladeKatalog(db)}
    />
  );
}

export const metadata = { title: "Gerät" };

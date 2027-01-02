import { Button } from "antd";
import { notFound } from "next/navigation";
import { zeitFormat } from "@/core/zeit";
import { offeneMaengelZuGeraet } from "../../../../_lib/maengel/daten";
import type { ReactNode } from "react";
import { Seite } from "@/core/seite/Seite";
import { getDb, type DB } from "../../../../_db/client";
import { lagerortOptionen } from "../../../../_lib/lesepfade/bz";
import { geraetById } from "../../../../_lib/lesepfade/geraete";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import { Dienst } from "../../../../_ui/Dienst";
import { Abschnitt, Gruppe, Zeile } from "../../../../_ui/fachblatt/Liste";
import { GeraetForm } from "./GeraetForm";
import { moduleUrl } from "@/core/shell/moduleUrl";
import { UNBESTAETIGT, wartungsstand, type Wartungsstand } from "../../../../_lib/wartungsgeraete";
import { requireLagerbuchAdmin } from "../../../../_lib/zugang";

/** IDA-477: die Akte in der Gerätewartung, wenn es eine gibt; ohne Adresse der Wartung kein Verweis. */
function aktenAdresse(akte: string | undefined): string | null {
  const basis = moduleUrl("wartung");
  return akte && basis ? `${basis.replace(/\/$/, "")}/geraete/${akte}` : null;
}

export const dynamic = "force-dynamic";

/** Form und Form.Item bleiben ausschließlich in der Client-Insel. */
export function geraetSeitenInhalt(db: DB, id: string, jetzt: Date, wartung: Wartungsstand | null = null): ReactNode {
  const detail = geraetById(db, id, jetzt);
  if (!detail) notFound();

  const geraet = detail.geraet;
  const chip = detail.chip;
  const akte = aktenAdresse(wartung?.akten.get(id));
  const beschreibung = geraet.aktiv
    ? [chip && chip.ton !== "ok" ? chip.text : null, wartung?.offen.has(id) ? UNBESTAETIGT : null].filter(Boolean).join(", ")
    : "außer Dienst";
  /* IDA-377: was der Fahrzeug-Check (oder eine Meldung) an diesem Gerät offen hat. */
  const maengel = offeneMaengelZuGeraet(db, id);
  const datum = zeitFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });

  return (
    <Seite typ="formular">
      <SeitenKopf
        titel={geraet.name}
        {...(beschreibung ? { beschreibung } : {})}
        zurueck={{ titel: "Geräte", href: "/verwaltung/geraete" }}
        aktionen={<>
          {akte ? <Button href={akte}>Zur Wartungsakte</Button> : null}
          <Dienst art="geraet" id={geraet.id} name={geraet.name} aktiv={geraet.aktiv} />
        </>}
      />
      {maengel.length > 0 ? (
        <Gruppe titel="Offene Mängel">
          {maengel.map((m) => (
            <Zeile
              key={m.id} id={m.id} href="/verwaltung/maengel" name={m.punkte.join(", ") || "Mangel"} neben={m.beschreibung || undefined}
              wert={datum.format(m.createdAt)} klein={m.ausCheck ? "beim Check" : undefined}
            />
          ))}
        </Gruppe>
      ) : null}
      <Abschnitt titel="Angaben">
        <GeraetForm
          initial={{
            id: geraet.id,
            typ: geraet.typ,
            name: geraet.name,
            barcode: geraet.barcode,
            hiorgId: geraet.hiorgId,
            lagerortId: geraet.lagerortId,
            anmerkung: geraet.anmerkung,
            mtkFaellig: geraet.mtkFaellig,
            beschreibung: geraet.beschreibung,
            ablaufdatum: geraet.ablaufdatum,
            selbsttest: geraet.selbsttest,
            immerPruefen: geraet.immerPruefen,
            fachLabel: geraet.fachLabel,
          }}
          lagerorte={lagerortOptionen(db)}
          wartungsakte={geraet.typ === "medizin" ? akte : null}
        />
      </Abschnitt>
    </Seite>
  );
}

export default async function GeraetblattSeite({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireLagerbuchAdmin();
  const { id } = await params;
  return geraetSeitenInhalt(getDb(), id, new Date(), wartungsstand());
}

export const metadata = { title: "Gerät" };

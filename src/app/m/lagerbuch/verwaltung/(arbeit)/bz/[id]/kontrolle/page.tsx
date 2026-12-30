import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getDb, type DB } from "../../../../../_db/client";
import { bzGeraetDetail } from "../../../../../_lib/lesepfade/bz";
import { SeitenKopf } from "../../../../../_ui/SeitenKopf";
import { KontrolleForm, type KontrolleLevelDto } from "./KontrolleForm";
import { verwaltungDetailPfad } from "../../../../../_lib/verwaltungPfad";
import { requireLagerbuchAdmin } from "../../../../../_lib/zugang";

export const dynamic = "force-dynamic";

type KontrolleFormDto = {
  geraetId: string;
  level1: KontrolleLevelDto;
  level2: KontrolleLevelDto;
  beachtungAktiv: boolean;
};

function formDto(
  detail: NonNullable<ReturnType<typeof bzGeraetDetail>>,
): KontrolleFormDto {
  const geraet = detail.geraet;
  return {
    geraetId: geraet.id,
    level1: {
      label: geraet.level1Label,
      min: geraet.level1Min,
      max: geraet.level1Max,
    },
    level2: {
      label: geraet.level2Label,
      min: geraet.level2Min,
      max: geraet.level2Max,
    },
    /*
     * DRK-311: nur fuer den Erklaertext unter der Wahl — das Formular muss
     * sagen koennen, dass „nein" einen BESTEHENDEN Hinweis nicht aufhebt. Der
     * Wert selbst wird nie vorbelegt (Begruendung an `initialValues`).
     */
    beachtungAktiv: detail.beachtung.erforderlich,
  };
}

export function kontrolleSeiteInhalt(db: DB, id: string): ReactNode {
  // Das Gerät und seine aktuellen Grenzen werden ausschließlich im RSC gelesen.
  // Die Client-Insel erhält ein Date- und funktionsfreies Anzeige-/Action-DTO.
  const detail = bzGeraetDetail(db, id);
  if (!detail) notFound();

  return (
    <>
      <SeitenKopf
        titel="Kontrolle erfassen"
        zurueck={{ titel: detail.geraet.name, href: verwaltungDetailPfad("bz", detail.geraet.id) }}
      />
      <KontrolleForm {...formDto(detail)} />
    </>
  );
}

export default async function KontrolleSeite({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireLagerbuchAdmin();
  const { id } = await params;
  return kontrolleSeiteInhalt(getDb(), id);
}

export const metadata = { title: "Kontrolle erfassen" };

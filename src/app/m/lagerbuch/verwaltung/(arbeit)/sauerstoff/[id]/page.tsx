import { Card } from "antd";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { SPACE } from "@/core/theme/tokens";
import { getDb, type DB } from "../../../../_db/client";
import { ampelTon, fmtVerfallLang, o2VerfallText } from "../../../../_lib/format";
import { standortZeile } from "../../../../_lib/konstanten";
import { lagerorteFuerFlaschen, o2FlascheDetail, type O2MessungZeile } from "../../../../_lib/lesepfade/o2";
import { SCHRIFT } from "../../../../_lib/schrift";
import { fmtTs } from "../../../../_lib/zeit";
import { Kachel } from "../../../../_ui/Kachel";
import { Kennzahlen } from "@/core/kennzahl/Kennzahl";
import { SeitenKopf } from "../../../../_ui/SeitenKopf";
import s from "../../../../_ui/verwaltung.module.css";
import { FlascheAktivToggle } from "./FlascheAktivToggle";
import { MessungForm } from "./MessungForm";
import { ReferenzFelder } from "./ReferenzFelder";
import { VerlaufTabelle, type VerlaufAnzeigeZeile } from "./VerlaufTabelle";
import { requireLagerbuchAdmin } from "../../../../_lib/zugang";

export const dynamic = "force-dynamic";

export function verlaufAnzeigeZeilen(
  verlauf: O2MessungZeile[],
): VerlaufAnzeigeZeile[] {
  return verlauf.map((messung) => ({
    id: messung.id,
    zeitpunktText: fmtTs(messung.ts),
    // ⚠️ `zeitpunktText` ist „TT.MM. HH:MM" und ordnete als Zeichenkette den
    // 2. Oktober vor den 14. September. Die Spalte sortiert deshalb ueber den
    // ISO-Stempel; angezeigt wird weiterhin nur der kurze Text.
    zeitpunktIso: messung.ts.toISOString(),
    druckBar: messung.druckBar,
    herkunft: messung.ausCheck ? "check" : "manuell",
    werText: messung.wer,
    kommentarText: messung.kommentar,
  }));
}

export function o2FlascheInhalt(db: DB, id: string): ReactNode {
  const detail = o2FlascheDetail(db, id);
  if (!detail) notFound();

  const { flasche, status, verfallStatus, verlauf } = detail;
  const juengste = verlauf[0] ?? null;
  const zeilen = verlaufAnzeigeZeilen(verlauf);
  // IDA-441: der Standort mit seinen Fächern — ein Fach gibt es nur auf einer Einheit.
  const ort = lagerorteFuerFlaschen(db).find((o) => o.id === flasche.lagerortId);

  return (
    <>
      <SeitenKopf
        titel={flasche.name}
        zurueck={{ titel: "Sauerstoffflaschen", href: "/verwaltung/sauerstoff" }}
        /*
          IDA-239 — KEIN SCHALTER UND KEIN LÖSCHKNOPF MEHR IM KOPF. Beides steht
          bei den Stammdaten; die Hauptaufgabe der Seite ist die Messung, und
          die steht direkt unter den Kacheln. Der Erklärtext, der hier stand,
          steht jetzt dort, wo er gebraucht wird: am Messformular.
        */
      />

      <Kennzahlen>
        <Kachel
          zahl={juengste ? `${juengste.druckBar} bar` : "–"}
          beschriftung="Aktueller Druck"
        />
        <Kachel
          zahl={status === null ? "unbekannt" : `${status.prozent} %`}
          beschriftung="Füllstand"
          ton={status === null ? "grau" : ampelTon(status.ampel)}
        />
        <Kachel
          zahl={`${flasche.nennfuelldruckBar} bar`}
          beschriftung="Nennfülldruck"
        />
        {/* IDA-448: der Verfall der Flasche, die gerade am Platz steht. */}
        <Kachel
          zahl={flasche.verfall ? fmtVerfallLang(flasche.verfall) : "nicht erfasst"}
          beschriftung="Verfall"
          ton={verfallStatus === null ? "grau" : ampelTon(verfallStatus.ampel)}
        />
        <Kachel
          zahl={(
            // 2 liegt nicht auf der SPACE-Skala (4/8/12/16/24/32) — enger
            // Zweizeiler in einer Kachel, keine Geschwisterzeile in diesem
            // Zuschnitt, die einen Skalenwert nahelegen wuerde.
            <span style={{ display: "grid", gap: 2 }}>
              <span>{flasche.aktiv ? "Aktiv" : "Inaktiv"}</span>
              <span style={SCHRIFT.neben}>{standortZeile(detail.lagerortStandort)}</span>
            </span>
          )}
          beschriftung="Status / Standort"
          ton={flasche.aktiv ? "ok" : "grau"}
        />
      </Kennzahlen>

      {verfallStatus?.abgelaufen && flasche.verfall ? (
        <div className={s.warnbox} style={{ ...SCHRIFT.text, marginBlockEnd: SPACE.lg }}>
          Die Flasche am Platz ist {o2VerfallText(verfallStatus, flasche.verfall)} — gegen eine volle
          Reserveflasche aus dem Handlager tauschen. Beim Tausch trägt der Check den neuen Verfall ein.
        </div>
      ) : null}

      {status?.wechseln ? (
        <div className={s.warnbox} style={{ ...SCHRIFT.text, marginBlockEnd: SPACE.lg }}>
          Wechsel fällig — der Füllstand liegt auf oder unter{" "}
          {status.wechselAbBar} bar ({status.wechselAbProzent} % vom Nennfülldruck).
        </div>
      ) : null}

      {/*
        IDA-239 — DIE MESSUNG ZUERST. Sie ist die häufigste Aufgabe dieser
        Seite und stand bisher UNTER den offenen Stammdaten (gemessen 574 px bei
        1440×900, 789 px bei 1024×768). Die Stammdaten stehen jetzt als
        Lesemodus unter dem Verlauf.
      */}
      <Card title="Neue Messung" style={{ marginBlockEnd: SPACE.lg }}>
        <MessungForm flascheId={flasche.id} />
      </Card>

      <Card title="Messungsverlauf" style={{ marginBlockEnd: SPACE.lg }}>
        <VerlaufTabelle zeilen={zeilen} />
      </Card>

      <ReferenzFelder
        key={flasche.id}
        id={flasche.id}
        name={flasche.name}
        lagerortId={flasche.lagerortId}
        groesseLiter={flasche.groesseLiter}
        nennfuelldruckBar={flasche.nennfuelldruckBar}
        wechselAbProzent={flasche.wechselAbProzent}
        fachLabel={flasche.fachLabel}
        verfall={flasche.verfall}
        faecher={ort?.typ === "fahrzeug" ? ort.faecher ?? [] : null}
        zusatz={(
          <FlascheAktivToggle
            id={flasche.id}
            name={flasche.name}
            aktiv={flasche.aktiv}
          />
        )}
      />
    </>
  );
}

export default async function SauerstoffFlaschePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireLagerbuchAdmin();
  const { id } = await params;
  return o2FlascheInhalt(getDb(), id);
}

export const metadata = { title: "Sauerstoffflasche" };

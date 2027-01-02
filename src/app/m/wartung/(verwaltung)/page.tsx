import Link from "next/link";
import { redirect } from "next/navigation";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { getDb } from "../_db/client";
import { gruppenAuswahl } from "../_lib/ansicht";
import { faelligeFristen, ladeArten, ladeGeraete, ladeGruppen } from "../_lib/daten";
import { STUFE_TEXT, WER_TEXT } from "../_lib/fristen";
import { zahlwort } from "../_lib/geraeteFilter";
import { heute } from "../_lib/heute";
import { wartendeGeraete } from "../_lib/lagerbuchLauf";
import type { GeraetZeile } from "../_lib/typen";
import { istVerwalter, requireZugang } from "../_lib/zugang";
import { GeraetKachel, nachOrt, selbstDran } from "../_ui/bausteine";
import { GruppenFilter } from "../_ui/GruppenFilter";
import { LagerbuchWartende } from "../_ui/LagerbuchUebernahme";
import { Chip, STUFE_FARBE } from "../_ui/teile";
import p from "../_ui/pult.module.css";

export const dynamic = "force-dynamic";

const kachel = (g: GeraetZeile) => <GeraetKachel key={g.id} g={g} href={`/geraete/${g.id}`} von="uebersicht" />;

/**
 * Übersicht der Verwalter (IDA-520): was aus dem Lagerbuch auf Bestätigung wartet (IDA-559), was man selbst warten
 * muss, je Ort; dann was jemand anderes macht; dann, was nicht in Ordnung ist. Wer nichts verwaltet, kommt zu den Geräten.
 */
export default async function Uebersicht({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { rechte } = await requireZugang();
  if (!istVerwalter(rechte)) redirect("/geraete");
  const db = getDb();
  const alleGruppen = ladeGruppen(db);
  const auswahl = gruppenAuswahl(rechte, alleGruppen, (await searchParams).gruppe);
  const geraete = ladeGeraete(db, { gruppen: auswahl.gruppen, heute: heute() });
  const wartend = wartendeGeraete();
  const dran = geraete.filter((g) => selbstDran(g));
  const fremd = faelligeFristen(geraete).filter(({ frist }) => frist.vorlage.wer !== "intern");
  const maengel = geraete.filter((g) => g.zustand !== "ok" && !dran.includes(g));

  return (
    <div className={p.pult}>
      <Seitenkopf
        titel={dran.length ? `${dran.length} ${zahlwort(dran.length, "Gerät ist", "Geräte sind")} dran` : geraete.length && !wartend.length ? "Alles gewartet" : "Übersicht"}
        aktionen={<GruppenFilter wahl={auswahl.wahl} gewaehlt={auswahl.gewaehlt} />}
      />
      <LagerbuchWartende
        geraete={wartend} arten={ladeArten(db).map((a) => ({ id: a.id, name: a.name, einzahl: a.einzahl, ikone: a.ikone }))}
        gruppen={alleGruppen.filter((g) => rechte.gruppen.includes(g.id)).map((g) => ({ id: g.id, name: g.name }))} gewaehlt={auswahl.gewaehlt}
      />
      {nachOrt(dran).map((o) => (
        <section key={`${o.ortArt} ${o.ort}`} className={p.teil} aria-label={o.ort}>
          <h2><Icons8Ikone name={o.ortArt === "fahrzeug" ? "truck" : "warehouse"} groesse={20} /> {o.ort}</h2>
          <div className={p.gitter}>{o.geraete.map(kachel)}</div>
        </section>
      ))}
      {fremd.length > 0 && (
        <section className={p.teil} aria-label="Termin vereinbaren">
          <h2><Icons8Ikone name="phone" groesse={20} /> Termin vereinbaren</h2>
          <div className={p.gitter}>
            {fremd.map(({ geraet: g, frist: f }) => (
              <Link key={g.id + f.vorlage.id} href={`/geraete/${g.id}`} className={`${p.kachel} ${p.kleinKachel}`}>
                <span><Chip farbe={STUFE_FARBE[f.stufe]}>{f.stufe === "ueberfaellig" && !f.faelligAm ? STUFE_TEXT.ueberfaellig : f.text}</Chip></span>
                <strong>{f.vorlage.name}</strong>
                <span className={p.leise}>{g.name}, {WER_TEXT[f.vorlage.wer]}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
      {maengel.length > 0 && (
        <section className={p.teil} aria-label="Mit Mangel">
          <h2><Icons8Ikone name="warning" groesse={20} /> Mit Mangel</h2>
          <div className={p.gitter}>{maengel.map(kachel)}</div>
        </section>
      )}
    </div>
  );
}

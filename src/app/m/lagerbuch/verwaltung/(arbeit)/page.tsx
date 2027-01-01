import { headers } from "next/headers";
import { getDb, type DB } from "../../_db/client";
import { requireLagerbuchHost } from "../../_lib/host";
import { ablaufListe } from "../../_lib/lesepfade/ablauf";
import { bestellvorschlag } from "../../_lib/lesepfade/bestellung";
import { bzGeraeteUebersicht } from "../../_lib/lesepfade/bz";
import { checkHistorie } from "../../_lib/lesepfade/checks";
import { fachBlatt } from "../../_lib/lesepfade/fachblatt";
import { fahrzeugListe, sollFuerFahrzeug } from "../../_lib/lesepfade/fahrzeuge";
import { geraeteUebersicht } from "../../_lib/lesepfade/geraete";
import { lagerListe } from "../../_lib/lesepfade/lager";
import { o2FlaschenUebersicht } from "../../_lib/lesepfade/o2";
import { offeneMaengel } from "../../_lib/maengel/daten";
import { verwaltungDetailPfad } from "../../_lib/verwaltungPfad";
import { requireLagerbuchAdmin } from "../../_lib/zugang";
import { SeitenKopf } from "../../_ui/SeitenKopf";
import { bestellAnzeigeZeile } from "./bestellung/page";
import { anzeigeZeile } from "./checks/page";
import { bzDinge, geraetDinge, o2Dinge } from "./geraete/dinge";
import { HeuteStapel, type HeuteDaten, type Verweis } from "./HeuteStapel";
import { alsKarte, mangelZeit } from "./maengel/page";

export const dynamic = "force-dynamic";

/** Ein Check mit Befund steht so lange auf der Startseite. */
export const CHECK_BEFUND_TAGE = 14;

export function heuteDaten(db: DB, jetzt: Date): HeuteDaten {
  const lager = lagerListe(db);
  const ablauf = lager.map((l) => ({ lagerId: l.id, zeilen: ablaufListe(db, l.id, jetzt) }));
  const einheiten = fahrzeugListe(db).filter((e) => e.aktiv);
  const flaschen = o2Dinge(o2FlaschenUebersicht(db, { jetzt })).filter((d) => d.aktiv && d.faellig);
  const geraete = [...geraetDinge(geraeteUebersicht(db, jetzt)), ...bzDinge(bzGeraeteUebersicht(db, jetzt))].filter((d) => d.aktiv && d.faellig);
  const wechseln = (d: (typeof flaschen)[number]) => d.rot || d.druck?.wechseln === true;
  const verweis = (e: { id: string; name: string }, teile: string[]): Verweis[] =>
    teile.length === 0 ? [] : [{ id: e.id, name: e.name, neben: teile.join(", "), href: verwaltungDetailPfad("fahrzeuge", e.id) }];
  const format = mangelZeit();
  const seit = new Date(jetzt.getTime() - CHECK_BEFUND_TAGE * 86_400_000);
  return {
    abgelaufen: ablauf.map((l) => ({ ...l, zeilen: l.zeilen.filter((z) => z.abgelaufen) })),
    baldAblauf: ablauf.map((l) => ({ ...l, zeilen: l.zeilen.filter((z) => !z.abgelaufen) })),
    sauerstoff: flaschen.filter(wechseln),
    geraete: geraete.filter((d) => d.rot),
    baldDinge: [...geraete.filter((d) => !d.rot), ...flaschen.filter((d) => !wechseln(d))],
    auffuellen: einheiten.flatMap((e) => {
      // Je Artikel, nicht je Fach: der Bestand einer Einheit kennt keine Fächer.
      const fehlt = new Map<string, { name: string; soll: number; ist: number }>();
      for (const p of sollFuerFahrzeug(db, e.id)) {
        if (p.entfernt) continue;
        const bisher = fehlt.get(p.artikelId);
        fehlt.set(p.artikelId, { name: p.artikelName, soll: (bisher?.soll ?? 0) + p.soll, ist: p.fahrzeugBestand });
      }
      return verweis(e, [...fehlt.values()].filter((f) => f.ist < f.soll).map((f) => `${f.soll - f.ist} ${f.name}`));
    }),
    bestellen: lager.map((l) => ({
      lagerId: l.id, zeilen: bestellvorschlag(db, l.id).filter((z) => !z.bestellt).map(bestellAnzeigeZeile),
    })),
    maengel: offeneMaengel(db).map((m) => alsKarte(m, format)),
    checks: checkHistorie(db, { von: seit }).zeilen.map(anzeigeZeile).filter((z) => z.offen.length > 0)
      .map((z) => ({ id: z.id, name: z.name, neben: [z.wann, ...z.offen].join(", "), href: z.href })),
    ohneFach: einheiten.flatMap((e) => {
      const b = fachBlatt(db, { art: "einheit", id: e.id }, jetzt);
      return b === null ? [] : verweis(e, [
        ...b.dinge.filter((x) => x.fach === null).map((x) => x.name),
        ...b.plomben.filter((p) => p.aktiv && p.fach === null).map((p) => p.bezeichnung),
      ]);
    }),
  };
}

export function verwaltungInhalt(db: DB, jetzt: Date) {
  return (
    <>
      <SeitenKopf titel="Heute" />
      <HeuteStapel daten={heuteDaten(db, jetzt)} />
    </>
  );
}

export default async function VerwaltungUebersicht() {
  requireLagerbuchHost(await headers());
  await requireLagerbuchAdmin();
  return verwaltungInhalt(getDb(), new Date());
}

export const metadata = { title: "Heute" };

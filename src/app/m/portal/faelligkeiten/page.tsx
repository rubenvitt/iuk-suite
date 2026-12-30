import { notFound } from "next/navigation";

import { auditActor, auditDenied } from "@/core/audit/server";
import { auth } from "@/core/auth";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { SCHRIFT } from "@/core/theme/schrift";
import { SPACE } from "@/core/theme/tokens";
import { aboVon, vermerkeGruppen } from "@/app/m/portal/_lib/faelligkeiten/abos";
import { auswahlOptionen } from "@/app/m/portal/_lib/faelligkeiten/auswahl";
import { aboFuer, versand } from "@/app/m/portal/_lib/faelligkeiten/konfiguration";
import { FAELLIG_ANZEIGENAME } from "@/app/m/portal/_lib/ntfy";
import { nurSichtbare, sammle, sichtbareQuellen } from "@/app/m/portal/_lib/faelligkeiten/sammeln";
import { sichtSchluessel } from "@/core/faelligkeiten";
import {
  FaelligkeitenAboVerwalten, FaelligkeitenAuswahl, FaelligkeitenEinrichten, FaelligkeitenProbe,
} from "@/app/m/portal/_ui/FaelligkeitenAbo";
import { FaelligkeitenListe } from "@/app/m/portal/_ui/FaelligkeitenListe";
import { NtfyAnleitung } from "@/app/m/portal/_ui/ServerwartungAnleitung";

export const dynamic = "force-dynamic";

/**
 * „WAS STEHT AN" (IDA-297) — die Fristen aller Module an einer Stelle, je Person auf die Module
 * beschränkt, die sie verwaltet (`sichtbareQuellen`, dasselbe Prädikat wie der Riegel des Moduls).
 * Wer keines mehr verwaltet, aber noch ein Abo hat, sieht nur, wie er es beendet.
 *
 * 404 statt 403 für alle ohne ein solches Modul, mit Audit-Zeile — dieselbe Bauform wie
 * `serverwartung/page.tsx`. Das Portal hat keine `loading.tsx`, der 404 ist also echt (Falle 23).
 *
 * Darunter, wenn der Versand eingerichtet ist, das EIGENE Abo der Person: ein eigenes Thema, die Auswahl
 * der Arten, eine Probe. Das Thema erreicht den Browser nur als Prop und nur nach der Prüfung; die
 * Person ist die aus der Sitzung (`session.user.id`), nie eine aus der URL.
 */
export default async function FaelligkeitenPage() {
  const session = await auth();
  const quellen = sichtbareQuellen(sichtSchluessel(session?.user));
  const personId = session?.user?.id;
  if (quellen.length === 0) {
    // Wer alle Module verloren hat, kann sein Abo noch beenden (IDA-516); sonst bleibt es beim 404.
    const rest = personId ? aboVon(personId) : null;
    if (rest) {
      vermerkeGruppen(rest, sichtSchluessel(session?.user));
      return (
        <>
          <Seitenkopf titel="Was steht an" zurueck={{ titel: "Apps & Dienste", href: "/" }} />
          <FaelligkeitenAboVerwalten nurBeenden />
        </>
      );
    }
    auditDenied("portal", auditActor(session?.user));
    notFound();
  }

  const gruppen = nurSichtbare(sammle(quellen, new Date()), sichtSchluessel(session?.user));
  const v = versand();
  const abo = v && personId ? aboVon(personId) : null;
  // Der Stand für den Fall ohne Verzeichnis (lokal); mit Pocket ID fragt der Takt dort (`personenGruppen.ts`).
  if (abo) vermerkeGruppen(abo, sichtSchluessel(session?.user));
  const ntfyAbo = v && abo ? aboFuer(v, abo.thema) : null;

  return (
    <>
      <Seitenkopf
        titel="Was steht an"
        zurueck={{ titel: "Apps & Dienste", href: "/" }}
      />
      <FaelligkeitenListe gruppen={gruppen} />
      {v && personId && (
        <section style={{ marginBlockStart: SPACE.xl, display: "flex", flexDirection: "column", gap: SPACE.lg }}>
          <h2 style={{ ...SCHRIFT.titel, margin: 0 }}>Aufs Telefon</h2>
          {!abo && <FaelligkeitenEinrichten />}
          {abo && (
            <>
              <FaelligkeitenAuswahl push={abo.push} abgewaehlt={abo.abgewaehlt} module={auswahlOptionen(quellen)} />
              {ntfyAbo && (
                <NtfyAnleitung
                  abo={ntfyAbo}
                  anzeigename={FAELLIG_ANZEIGENAME}
                  praefix="faellig"
                  hinweis={{
                    fett: "Gib das Thema nicht weiter.",
                    text: "Es gehört nur dir. Senden kann nur die Suite, mitlesen aber jeder, der das Thema kennt. Kennt es jemand anderes, leg unten ein neues an.",
                  }}
                />
              )}
              <FaelligkeitenProbe />
              <FaelligkeitenAboVerwalten />
            </>
          )}
        </section>
      )}
    </>
  );
}

export const metadata = { title: "Was steht an" };

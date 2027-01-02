/**
 * WANN DER ABGLEICH MIT DEM LAGERBUCH LÄUFT (IDA-477, Regeln in `lagerbuch.ts`): alle zehn Minuten im Hintergrund,
 * sofort nach jeder Änderung an einem Gerät im Lagerbuch und nach jeder Erledigung in der Wartung, gedrosselt beim
 * Öffnen der Geräteliste. Synchron und wirft nie — ein gescheiterter Abgleich darf weder das Lagerbuch noch eine
 * Seite der Wartung aufhalten. Im Audit-Log steht „System“.
 */
import { withAuditContext } from "@/core/audit/server";
import { starteMangelfotoTakt } from "@/core/mangelfotos/frist";
import { imHintergrund } from "@/core/telemetrie/spur";
import { bereitgestellteFahrzeuge } from "@/app/m/fahrzeuge/_lib/bereitstellung";
import { bereitgestellteGeraete, mtkAusWartung } from "@/app/m/lagerbuch/_lib/bereitstellung";
import { getDb } from "../_db/client";
import { loescheAbgelaufeneFotos } from "./fotoFrist";
import { tagInZone } from "./heute";
import { abgleichen, mtkFuerLagerbuch, uebernehmbare, type Abgleichsergebnis } from "./lagerbuch";

const TAKT_MS = 10 * 60_000;
const ERSTLAUF_MS = 60_000;
const DROSSEL_MS = 60_000;
let gestartet = false;
let zuletzt = 0;

export function lagerbuchAbgleichen(jetzt = Date.now()): (Abgleichsergebnis & { mtk: number }) | null {
  zuletzt = jetzt;
  try {
    return withAuditContext({ actor: { kind: "system" } }, () => {
      const ergebnis = abgleichen(getDb(), bereitgestellteGeraete(), bereitgestellteFahrzeuge().fahrzeuge, jetzt);
      let mtk = 0;
      for (const m of mtkFuerLagerbuch(getDb(), tagInZone(jetzt))) if (mtkAusWartung(m.lagerbuchId, m.faellig)) mtk++;
      return { ...ergebnis, mtk };
    });
  } catch (fehler) {
    console.error("[wartung] Abgleich mit dem Lagerbuch fehlgeschlagen:", fehler instanceof Error ? fehler.message : fehler);
    return null;
  }
}

/** Was auf Bestätigung wartet (IDA-559); ist das Lagerbuch nicht lesbar, steht die Seite ohne da. */
export function wartendeGeraete(): ReturnType<typeof uebernehmbare> {
  try {
    return uebernehmbare(getDb(), bereitgestellteGeraete(), bereitgestellteFahrzeuge().fahrzeuge);
  } catch (fehler) {
    console.error("[wartung] Geräte des Lagerbuchs nicht lesbar:", fehler instanceof Error ? fehler.message : fehler);
    return [];
  }
}

/** Beim Öffnen einer Seite: höchstens einmal je Minute. */
export function lagerbuchAbgleichenWennFaellig(jetzt = Date.now()): void {
  if (jetzt - zuletzt < DROSSEL_MS) return;
  lagerbuchAbgleichen(jetzt);
}

export function starteWartungHintergrund(): void {
  if (gestartet) return;
  gestartet = true;
  starteMangelfotoTakt("wartung", (grenze) => loescheAbgelaufeneFotos(getDb(), grenze)); // IDA-525
  const erst = setTimeout(() => {
    imHintergrund("wartung lagerbuch", () => lagerbuchAbgleichen());
    setInterval(() => imHintergrund("wartung lagerbuch", () => lagerbuchAbgleichen()), TAKT_MS).unref?.();
  }, ERSTLAUF_MS);
  erst.unref?.();
}

import { auth } from "@/core/auth";
import { moduleUrl } from "@/core/shell/moduleUrl";
import {
  heuteIso, neuigkeitenFuer, vergleichsStand, type Neuigkeit,
} from "@/app/m/portal/_lib/neuigkeiten/auswahl";
import { formatiereDatum } from "@/app/m/portal/_lib/neuigkeiten/datum";
import { istNeu } from "@/app/m/portal/_lib/neuigkeiten/neu";
import type { Notizblock } from "@/app/m/portal/_lib/neuigkeiten/typen";
import type { NeuigkeitenGesehen } from "@/app/m/portal/_db/schema";
import { modulNeuigkeitenGesehenVon, neuigkeitenGesehenVon } from "@/app/m/portal/_lib/vorlieben";

/*
 * NEUIGKEITEN IM MODUL — der eine Eingang, über den die Shell (`core/shell/FullShell`, `MinimalShell`)
 * an die Notizen kommt. Die Notizen bleiben Sache des Portals: kein Modul importiert
 * `_lib/neuigkeiten` (`register.test.ts`), und `core/shell` darf aus dem Portal nur die Dateien
 * lesen, die `launcherEintraege.test.ts` aufzählt. Über die Grenze geht nur, was der Hinweis zeigt —
 * die ungelesenen Notizen GENAU dieses Moduls, schon formatiert und serialisierbar (Falle 9).
 *
 * Kein `"use client"` (Falle 6).
 */

export type { Notizblock };

/** Mehr zeigt der Hinweis nicht ausgeklappt; der Rest steht unter „Alle Neuigkeiten". */
export const MODUL_NEUIGKEITEN_HOECHSTENS = 3;

export interface ModulNotiz {
  slug: string;
  datum: string;
  /** `16. August 2026` — auf dem Server formatiert, damit das Datumsformat nicht ins Bundle muss. */
  datumText: string;
  titel: string;
  inhalt: readonly Notizblock[];
}

export interface ModulNeuigkeitenDaten {
  modul: string;
  modulTitel: string;
  /** Die neuesten ungelesenen, höchstens `MODUL_NEUIGKEITEN_HOECHSTENS`. */
  eintraege: ModulNotiz[];
  /** Alle ungelesenen, auch die nicht gezeigten. */
  anzahl: number;
  alleHref: string | null;
  /**
   * Pfad, auf dem der Hinweis nicht steht: im Portal die Neuigkeiten selbst — dort liegt die Notiz
   * schon ausgebreitet, und der Besuch zählt als gelesen.
   */
  ausblendenAuf: string | null;
}

/**
 * UNGELESEN IM MODUL heißt: neu gegenüber der Neuigkeiten-Seite des Portals UND gegenüber dem, was im
 * Modul schon gelesen wurde. Wer die Notiz im Portal gesehen hat, bekommt sie im Modul nicht noch
 * einmal; wer sie im Modul gelesen hat, sieht sie im Portal trotzdem als neu — dort steht sie unter
 * allen anderen, und „neu" heißt dort „seit deinem letzten Besuch HIER".
 *
 * Ohne beide Stände gilt das Erstbesuchsfenster aus `vergleichsStand` (14 Tage): sonst begrüßte jedes
 * Modul nach dem Rollout mit seiner ganzen Geschichte. Mit `erstbesuch: false` gibt es ohne Stand
 * nichts — siehe `SUITE_NEUIGKEITEN_ERSTBESUCH` unten.
 */
export function ungeleseneImModul(
  alle: readonly Neuigkeit[],
  modul: string,
  portalStand: NeuigkeitenGesehen | null,
  modulStand: NeuigkeitenGesehen | null,
  heute: string,
  erstbesuch = true,
): Neuigkeit[] {
  if (!erstbesuch && portalStand === null && modulStand === null) return [];
  const seit = vergleichsStand(portalStand, heute);
  return alle.filter(
    (n) => n.modul === modul && istNeu(n, seit) && (modulStand === null || istNeu(n, modulStand)),
  );
}

/** Formt die ungelesenen Notizen in das, was der Hinweis bekommt — `null`, wenn es nichts gibt. */
export function modulNeuigkeitenDaten(
  modul: string,
  ungelesen: readonly Neuigkeit[],
  portalHref: string | null,
): ModulNeuigkeitenDaten | null {
  const [erste] = ungelesen;
  if (!erste) return null;
  return {
    modul,
    modulTitel: erste.modulTitel,
    eintraege: ungelesen.slice(0, MODUL_NEUIGKEITEN_HOECHSTENS).map((n) => ({
      slug: n.slug,
      datum: n.datum,
      datumText: formatiereDatum(n.datum),
      titel: n.titel,
      inhalt: n.inhalt,
    })),
    anzahl: ungelesen.length,
    alleHref: portalHref ? `${portalHref}/neuigkeiten#${encodeURIComponent(erste.slug)}` : null,
    ausblendenAuf: modul === "portal" ? "/neuigkeiten" : null,
  };
}

/**
 * Für die Shell: die ungelesenen Notizen des Moduls für die angemeldete Person, sonst `null`.
 *
 * `SUITE_NEUIGKEITEN_ERSTBESUCH=aus` (setzen die Playwright-Konfigurationen): ohne gemerkten Stand
 * zeigt kein Modul die Zeile. Sonst hinge an jedem e2e-Lauf, welche Notizen gerade jünger als 14 Tage
 * sind — und eine neue Notiz schöbe in fremden Specs eine Zeile über den Inhalt, die Links zählen,
 * Breiten messen oder Knöpfe nach Namen suchen. `e2e/modul-neuigkeiten.spec.ts` setzt sich einen Stand.
 *
 * EIN FEHLER HIER IST STILL. Der Hinweis ist eine Beigabe; eine gesperrte oder fehlende Portal-
 * Datenbank darf nicht jede Seite jedes Moduls mit HTTP 500 beantworten — dieselbe Abwägung wie bei
 * den Diensten im Menü (`launcherEintraege.ts`).
 */
export async function modulNeuigkeiten(modul: string): Promise<ModulNeuigkeitenDaten | null> {
  try {
    const session = await auth();
    const personId = session?.user?.id;
    if (!personId) return null;
    const ungelesen = ungeleseneImModul(
      neuigkeitenFuer(session.user.groups ?? null),
      modul,
      neuigkeitenGesehenVon(personId),
      modulNeuigkeitenGesehenVon(personId, modul),
      heuteIso(),
      process.env.SUITE_NEUIGKEITEN_ERSTBESUCH !== "aus",
    );
    return modulNeuigkeitenDaten(modul, ungelesen, moduleUrl("portal"));
  } catch (fehler) {
    console.error("[modulNeuigkeiten]", fehler);
    return null;
  }
}

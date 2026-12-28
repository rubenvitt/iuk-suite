import { Shell } from "@/core/shell/Shell";
import { getDb } from "../_db/client";
import { wikiNav } from "../_lib/nav";
import { rahmenDaten } from "../_lib/rahmen";
import { requireWikiZugang } from "../_lib/zugang";
import { WikiRahmen } from "../_ui/WikiRahmen";

/**
 * Die App des Wikis (alles außer der Leseansicht `/o/…`, der API und den Dateien): Host, Sitzung und Modulzugang
 * oberhalb jeder `loading.tsx` (Falle 23), dann Suite-Hülle und der Rahmen mit Seitenleiste. Jede Seite ruft den
 * Riegel noch einmal — eine Route Group ist keine Sicherheitsgrenze.
 */
export default async function WikiAppLayout({ children }: { children: React.ReactNode }) {
  const { akteur } = await requireWikiZugang("/");
  const daten = rahmenDaten(getDb(), akteur);
  return (
    <Shell variant="full" moduleKey="wiki" nav={wikiNav({ admin: daten.admin, schreibt: daten.schreibt })}>
      <WikiRahmen daten={daten}>{children}</WikiRahmen>
    </Shell>
  );
}

import { headers } from "next/headers";
import { Seite } from "@/core/seite/Seite";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { requireAbstimmenHost } from "../../../_lib/host";
import { requireAbstimmenZugang } from "../../../_lib/zugang";
import { WahlFormular } from "../../../_ui/wahl/WahlFormular";

export const dynamic = "force-dynamic";

/** Eine Wahl anlegen. Sie startet als Entwurf; geöffnet wird sie auf ihrer eigenen Seite. */
export default async function WahlNeu() {
  requireAbstimmenHost(await headers());
  await requireAbstimmenZugang();
  return (
    <Seite typ="formular">
      <Seitenkopf titel="Wahl anlegen" zurueck={{ titel: "Wahlen", href: "/wahlen" }}
        beschreibung="Die Wahl startet als Entwurf. Bis du sie öffnest, lässt sich alles ändern." />
      <WahlFormular />
    </Seite>
  );
}

export const metadata = { title: "Wahl anlegen" };

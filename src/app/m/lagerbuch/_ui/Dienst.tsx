"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { setGeraetAktiv as setBzAktiv } from "../_actions/bz";
import { setFahrzeugAktiv } from "../_actions/fahrzeuge";
import { setGeraetAktiv } from "../_actions/geraete";
import { deaktiviereElement, loescheElement, pruefeLoeschbar } from "../_actions/loeschen";
import { setFlascheAktiv } from "../_actions/sauerstoff";
import { WeitereTaten, type Tatpunkt } from "./fachblatt/WeitereTaten";
import { Ikone } from "./ikonen";
import { LoeschDialog } from "./LoeschDialog";
import { useTat } from "./useTat";

const ARTEN = {
  geraet: { nomen: "Gerät", setzen: setGeraetAktiv, liste: "/verwaltung/geraete" },
  bzGeraet: { nomen: "BZ-Gerät", setzen: setBzAktiv, liste: "/verwaltung/bz" },
  o2Flasche: { nomen: "Sauerstoffflasche", setzen: setFlascheAktiv, liste: "/verwaltung/sauerstoff" },
  lagerort: { nomen: "Einheit", setzen: setFahrzeugAktiv, liste: "/verwaltung/fahrzeuge" },
} as const;
const PRUEF_FEHLER = "Ob sich das löschen lässt, konnte nicht geprüft werden. Versuch es bitte noch einmal.";

/** IDA-538: außer Dienst stellen und löschen, im Kopf jeder Einzelseite an derselben Stelle. */
export function Dienst({ art, id, name, aktiv, nomen = ARTEN[art].nomen, liste = ARTEN[art].liste, punkte = [] }: {
  art: keyof typeof ARTEN; id: string; name: string; aktiv: boolean; nomen?: string; liste?: string; punkte?: readonly Tatpunkt[];
}) {
  const router = useRouter();
  const tat = useTat();
  const [loeschen, setLoeschen] = useState(false);
  const { setzen } = ARTEN[art];

  const ausfuehren = (aktion: typeof loescheElement, wort: string) => async (): Promise<void> => {
    const fehler = `${nomen} konnte nicht ${wort} werden. Versuch es bitte noch einmal.`;
    const ergebnis = await aktion(art, id).catch(() => null);
    if (!ergebnis?.ok) throw new Error(fehler);
    router.push(liste);
  };

  return (
    <>
      <WeitereTaten
        punkte={[
          ...punkte,
          {
            key: "dienst", text: aktiv ? "Außer Dienst stellen" : "Wieder in Dienst stellen", disabled: tat.laeuft,
            ikone: <Ikone name={aktiv ? "archiv" : "haken"} groesse={16} />,
            onClick: () => tat.tue(
              () => setzen({ id, aktiv: !aktiv }),
              aktiv ? `${name} ist außer Dienst` : `${name} ist wieder in Dienst`,
              () => () => setzen({ id, aktiv }),
            ),
          },
          { key: "loeschen", text: "Löschen", rot: true, ikone: <Ikone name="papierkorb" groesse={16} />, onClick: () => setLoeschen(true) },
        ]}
      />
      <LoeschDialog
        offen={loeschen} name={name} typLabel={nomen} deaktivierenLabel="Außer Dienst stellen"
        pruefen={async () => {
          const ergebnis = await pruefeLoeschbar(art, id).catch(() => null);
          return ergebnis?.ok ? ergebnis.wert : { loeschbar: false, grund: PRUEF_FEHLER, kannDeaktivieren: false };
        }}
        onLoeschen={ausfuehren(loescheElement, "gelöscht")} onDeaktivieren={ausfuehren(deaktiviereElement, "außer Dienst gestellt")}
        onSchliessen={() => setLoeschen(false)}
      />
      {tat.leiste}
    </>
  );
}

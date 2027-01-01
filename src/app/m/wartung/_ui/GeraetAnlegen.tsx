"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Input, Modal } from "antd";
import { loescheEntwurf } from "@/core/entwurf/ablage";
import { EntwurfHinweis } from "@/core/entwurf/EntwurfHinweis";
import { useEntwurf } from "@/core/entwurf/useEntwurf";
import { geraetAnlegenAction } from "../_actions/verwaltung";
import { KURZ_MAX, NAME_MAX } from "../_lib/eingabe";
import type { FahrzeugWahl } from "../_lib/fahrzeugsuche";
import type { BekannteOrte } from "../_lib/typen";
import { Chipwahl, OrtWahl, PlanWahl, VorlagenWahl, type ArtAuswahl, type OrtWert } from "./auswahl";
import { useAktion } from "./useAktion";
import p from "./pult.module.css";

/** Der Entwurf „Gerät anlegen“ (IDA-358). */
export const NEU_ENTWURF = "wartung:geraet:neu";

type Werte = { name: string; gruppeId: string; artId: string | null; vorlage: string | null; ort: OrtWert; hiorgId?: string };

/**
 * Ein Gerät anlegen (IDA-520): Name, Wartungsplan oder Vorlage, Ort, auf Wunsch die HiOrg-ID (IDA-541). Alles Weitere steht danach in der Akte. Die Eingaben
 * liegen bis zum bestätigten Speichern auf dem Gerät (IDA-358).
 */
export function GeraetAnlegen({ gruppen, gewaehlt, arten, orte, fahrzeuge, onSchliessen }: {
  gruppen: { id: string; name: string }[];
  gewaehlt: string | null;
  arten: ArtAuswahl[];
  orte: BekannteOrte;
  fahrzeuge: FahrzeugWahl[];
  onSchliessen: () => void;
}) {
  const router = useRouter();
  const { laeuft, feldFehler, geaendert, fuehreAus } = useAktion();
  const [w, setW] = useState<Werte>({ name: "", gruppeId: gewaehlt ?? gruppen[0]?.id ?? "", artId: null, vorlage: null, ort: { ortArt: "lager", ort: "", fahrzeugId: null } });
  const entwurf = useEntwurf<Werte>({ schluessel: NEU_ENTWURF, stand: w, wiederherstellen: setW });
  const setze = (t: Partial<Werte>) => { setW((alt) => ({ ...alt, ...t })); geaendert(Object.keys(t)); };
  const [versucht, setVersucht] = useState(false);
  const fehlt: Record<string, string | false> = { name: !w.name.trim() && "Name fehlt.", artId: !(w.artId || w.vorlage) && "Wartungsplan oder Vorlage wählen.", ort: !w.ort.ort.trim() && "Ort fehlt." };
  const erstes = Object.keys(fehlt).find((f) => fehlt[f]);
  const anlegen = () => {
    setVersucht(true);
    // Der Knopf bleibt aktiv; er springt zum ersten Feld, dem etwas fehlt (`docs/design/README.md`, Formulare).
    if (erstes) return void document.getElementById(`gw-neu-${erstes}`)?.scrollIntoView?.({ block: "center" });
    speichere();
  };
  const speichere = () => fuehreAus(
    () => geraetAnlegenAction({
      gruppeId: w.gruppeId, artId: w.artId, vorlage: w.vorlage, name: w.name, ...w.ort, hersteller: "", typ: "", seriennr: "", hiorgId: w.hiorgId ?? "", fach: "", stunden: null, hinweise: "", pruefanleitung: "",
    }),
    "Gerät angelegt.",
    (r) => {
      loescheEntwurf(NEU_ENTWURF);
      onSchliessen();
      if (r.id) router.push(`/geraete/${r.id}`);
    },
  );
  const fehler = (f: string) => {
    const text = (versucht && fehlt[f]) || feldFehler[f];
    return text && <span role="alert" className={p.fehler}>{text}</span>;
  };
  return (
    <Modal
      open title="Gerät anlegen" width={720} okText="Anlegen" cancelText="Abbrechen" confirmLoading={laeuft} onCancel={onSchliessen} onOk={anlegen}
      destroyOnHidden
    >
      <div className={p.neu}>
        <EntwurfHinweis entwurf={entwurf} />
        <section id="gw-neu-name">
          <Input id="gw-name" autoFocus maxLength={NAME_MAX} placeholder="Name, zum Beispiel AP 04" aria-label="Name" status={fehler("name") ? "error" : undefined} aria-invalid={fehler("name") ? true : undefined} value={w.name} onChange={(e) => setze({ name: e.target.value })} />
          {fehler("name")}
        </section>
        {arten.length > 0 && <section><h3>Deine Wartungspläne</h3><PlanWahl arten={arten} wert={w.artId} onChange={(artId) => setze({ artId, vorlage: null })} /></section>}
        <section id="gw-neu-artId"><h3>Vorlagen</h3>{fehler("artId")}<VorlagenWahl arten={arten} wert={w.vorlage} onChange={(vorlage) => setze({ vorlage, artId: null })} /></section>
        <section id="gw-neu-ort"><h3>Wo steht es?</h3><OrtWahl key={entwurf.wiederhergestellt ? "entwurf" : "neu"} wert={w.ort} onChange={(ort) => setze({ ort })} orte={orte} fahrzeuge={fahrzeuge} />{fehler("ort")}</section>
        {gruppen.length > 1 && <section><h3>Wer kümmert sich?</h3><Chipwahl name="Gruppe" optionen={gruppen} wert={w.gruppeId} onChange={(gruppeId) => setze({ gruppeId })} />{fehler("gruppeId")}</section>}
        <section>
          <h3>HiOrg-ID</h3>
          <Input aria-label="HiOrg-ID" maxLength={KURZ_MAX} placeholder="z. B. 123K12345" autoComplete="off" value={w.hiorgId ?? ""} onChange={(e) => setze({ hiorgId: e.target.value })} />
          {fehler("hiorgId")}
        </section>
      </div>
    </Modal>
  );
}

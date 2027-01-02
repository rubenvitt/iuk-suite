"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Checkbox, Form, Input, Modal } from "antd";
import { lagerbuchUebernehmenAction } from "../_actions/verwaltung";
import { KURZ_MAX } from "../_lib/eingabe";
import { datum } from "../_lib/fristen";
import { zahlwort } from "../_lib/geraeteFilter";
import { START } from "../_lib/startbestand";
import { Chipwahl, PlanWahl, type ArtAuswahl } from "./auswahl";
import { OrtText } from "./teile";
import { useAktion } from "./useAktion";
import s from "./wartung.module.css";

/** Ein Gerät des Lagerbuchs, das noch keine Akte hat (`_lib/lagerbuch.ts`, `uebernehmbare`). */
export interface UebernehmbaresGeraet {
  id: string;
  name: string;
  /** Aus welchem Bestand des Lagerbuchs (`typ` der Bereitstellung). */
  herkunft: "medizin" | "objekt" | "bz" | "sauerstoff";
  /** Nur bei Medizingeräten: wird mit der Bestätigung die erste Frist der MTK. */
  mtkFaellig: string | null;
  ortArt: "lager" | "fahrzeug";
  ort: string;
  fach: string;
  hiorgId: string;
}

type Props = { geraete: UebernehmbaresGeraet[]; gruppen: { id: string; name: string }[]; arten: ArtAuswahl[]; gewaehlt: string | null };

const NAMEN_MAX = 4;
/** Der Wartungsplan je Herkunft; was hier steht, gehört zur Sanität. Bei Objekten ist beides offen. */
const PLAN = { medizin: START.art.medizin, bz: START.art.bz, sauerstoff: START.art.sauerstoff, objekt: null };
const OHNE_ANGABEN = { hersteller: "", typ: "", seriennr: "", hiorgId: "" };

/** IDA-559: was im Lagerbuch angelegt ist und auf die Bestätigung der Wartung wartet, oben auf Übersicht und Geräteliste. */
export function LagerbuchWartende(props: Props) {
  const [offen, setOffen] = useState(false);
  const namen = props.geraete.map((g) => g.name);
  if (namen.length === 0) return null;
  const mehr = namen.length - NAMEN_MAX;
  return (
    <>
      <Alert
        type="warning" showIcon={false}
        title={`${namen.length} ${zahlwort(namen.length, "Gerät", "Geräte")} aus dem Lagerbuch bestätigen`}
        description={namen.slice(0, NAMEN_MAX).join(", ") + (mehr > 0 ? ` und ${mehr} weitere` : "")}
        action={<Button type="primary" onClick={() => setOffen(true)}>Bestätigen</Button>}
      />
      {offen && <LagerbuchUebernahme {...props} onSchliessen={() => setOffen(false)} />}
    </>
  );
}

/**
 * Geräte des Lagerbuchs bestätigen (IDA-477, IDA-559): Gruppe und Wartungsplan einmal für alle markierten; an einem
 * einzelnen lassen sich Hersteller, Typ und Nummern gleich nachtragen. Name, Ort und Fach führt das Lagerbuch.
 */
function LagerbuchUebernahme({ geraete, gruppen, arten, gewaehlt, onSchliessen }: Props & { onSchliessen: () => void }) {
  const router = useRouter();
  const { laeuft, feldFehler, geaendert, fuehreAus } = useAktion();
  const [ids, setIds] = useState<string[]>(geraete.length === 1 ? [geraete[0].id] : []);
  const [gruppeWahl, setGruppeWahl] = useState<string | null>(null);
  const [artWahl, setArtWahl] = useState<string | null>(null);
  /** Je Gerät, damit eine Seriennummer beim Umwählen nicht am falschen landet. */
  const [alleAngaben, setAlleAngaben] = useState<Record<string, typeof OHNE_ANGABEN>>({});
  const [versucht, setVersucht] = useState(false);

  const markiert = geraete.filter((g) => ids.includes(g.id));
  const einzeln = markiert.length === 1 ? markiert[0] : null;
  const angaben = (einzeln && alleAngaben[einzeln.id]) ?? OHNE_ANGABEN;
  // Vorbelegt, solange niemand selbst gewählt hat; der Plan nur, wenn er für alle markierten derselbe ist.
  const plaene = new Set(markiert.map((g) => PLAN[g.herkunft]));
  const vorschlag = (l: readonly { id: string }[], id: string | null) => l.find((x) => x.id === id)?.id ?? null;
  const gruppeId = gruppeWahl ?? vorschlag(gruppen, plaene.size > 0 && !plaene.has(null) ? START.gruppe.sanitaet : null) ?? gewaehlt ?? gruppen[0]?.id ?? "";
  const artId = artWahl ?? vorschlag(arten, plaene.size === 1 ? [...plaene][0] : null);

  const fehlt: Record<string, string | false> = { ids: markiert.length === 0 && "Markiere mindestens ein Gerät.", artId: !artId && "Wähl einen Wartungsplan." };
  const feld = (f: string) => {
    const text = (versucht && fehlt[f]) || feldFehler[f];
    return text ? { validateStatus: "error" as const, help: text } : {};
  };

  const bestaetigen = () => {
    setVersucht(true);
    const erstes = Object.keys(fehlt).find((f) => fehlt[f]);
    if (erstes) return void document.getElementById(`gw-lb-${erstes}`)?.scrollIntoView?.({ block: "center" });
    fuehreAus(
      () => lagerbuchUebernehmenAction({ ids: markiert.map((g) => g.id), gruppeId, artId, ...(einzeln ? { ...angaben, hiorgId: einzeln.hiorgId ? "" : angaben.hiorgId } : {}) }),
      einzeln ? "Gerät bestätigt." : `${markiert.length} Geräte bestätigt.`,
      (r) => {
        onSchliessen();
        if (r.id) router.push(`/geraete/${r.id}`);
      },
    );
  };

  const text = (g: UebernehmbaresGeraet, f: keyof typeof OHNE_ANGABEN, label: string) => (
    <Form.Item label={label} htmlFor={`gw-lb-${f}`} {...feld(f)}>
      <Input id={`gw-lb-${f}`} value={angaben[f]} maxLength={KURZ_MAX} autoComplete="off" onChange={(e) => { setAlleAngaben({ ...alleAngaben, [g.id]: { ...angaben, [f]: e.target.value } }); geaendert([f]); }} />
    </Form.Item>
  );

  return (
    <Modal
      open
      title="Aus dem Lagerbuch bestätigen"
      width={640}
      okText="Bestätigen"
      cancelText="Abbrechen"
      confirmLoading={laeuft}
      onCancel={onSchliessen}
      onOk={bestaetigen}
      destroyOnHidden
    >
      <Form layout="vertical" component="div">
        <div id="gw-lb-ids"><Form.Item required label="Geräte" {...feld("ids")}>
          <Checkbox.Group value={ids} onChange={(v) => { setIds(v as string[]); geaendert(["ids"]); }} style={{ display: "grid", gap: 8 }}>
            {geraete.map((g) => (
              <Checkbox key={g.id} value={g.id} data-lagerbuch={g.id}>
                <span>{g.name}</span>
                <div className={s.neben}><OrtText ortArt={g.ortArt} ort={g.ort} fach={g.fach} /></div>
                {g.mtkFaellig && <div className={s.neben}>MTK fällig {datum(g.mtkFaellig)}</div>}
              </Checkbox>
            ))}
          </Checkbox.Group>
        </Form.Item></div>
        <Form.Item required label="Gruppe" {...feld("gruppeId")}>
          {gruppen.length > 1
            ? <Chipwahl name="Gruppe" optionen={gruppen} wert={gruppeId} onChange={(g) => { setGruppeWahl(g); geaendert(["gruppeId"]); }} />
            : gruppen[0]?.name}
        </Form.Item>
        <div id="gw-lb-artId"><Form.Item required label="Wartungsplan" {...feld("artId")}>
          <PlanWahl arten={arten} wert={artId} onChange={(a) => { setArtWahl(a); geaendert(["artId"]); }} />
        </Form.Item></div>
        {einzeln && (
          <>
            {text(einzeln, "hersteller", "Hersteller")}
            {text(einzeln, "typ", "Typ")}
            {text(einzeln, "seriennr", "Seriennummer")}
            {einzeln.hiorgId ? <Form.Item label="HiOrg-ID">{einzeln.hiorgId}</Form.Item> : einzeln.herkunft !== "sauerstoff" && text(einzeln, "hiorgId", "HiOrg-ID")}
          </>
        )}
      </Form>
    </Modal>
  );
}

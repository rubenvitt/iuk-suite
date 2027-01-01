"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import {
  Alert,
  Button,
  Checkbox,
  Flex,
  Form,
  Input,
  Modal,
} from "antd";
import { SPACE } from "@/core/theme/tokens";
import {
  fahrzeugTemplateLoesen,
  fahrzeugTemplateSync,
  fahrzeugTemplateZuweisen,
  templateAusFahrzeug,
} from "../../../../_actions/templates";
import {
  ausDieserEinheit,
  einheitNomen,
  type Einheitenart,
} from "../../../../_lib/konstanten";
import type { ActionAusgang } from "../../../../_lib/actionErgebnis";
import { Pillen, type Pille } from "../../../../_ui/Pillen";
import { loescheMarkierung, markiereFelder } from "../../../../_ui/feldFehler";

const ZUWEISEN_FEHLER = "Die Vorlage konnte nicht verknüpft werden. Versuch es bitte noch einmal.";
const SYNC_FEHLER = "Die Vorlage konnte nicht erneut übertragen werden. Versuch es bitte noch einmal.";
const LOESEN_FEHLER = "Die Verknüpfung mit der Vorlage konnte nicht gelöst werden. Versuch es bitte noch einmal.";


type NeueVorlageWerte = {
  name: string;
  verknuepfen: boolean;
};

/**
 * ⚠️ DIE VIER TEXTE DIESER FLAECHE HAENGEN AN DER ART (DRK-309, Reviewrunde 4).
 *
 * Hier steht „Vorlage aus diesem Fahrzeug erstellen" ueber einer Einheit, deren
 * Kopfzeile drei Abschnitte weiter oben einen Chip „Tasche" traegt — derselbe
 * Widerspruch in derselben Ansicht wie am Loeschknopf, und mit derselben Folge:
 * wer zwei sich widersprechende Angaben liest, glaubt keiner von beiden.
 *
 * ⚠️ DER MODALTITEL STAND SCHON AUF „aus dieser Einheit", DER KNOPF DANEBEN
 * NICHT — und genau diese Haelfte ist die schlechtere von beiden. Ein Knopf und
 * der Dialog, den er oeffnet, mit verschiedenen Woertern fuer dieselbe Sache
 * lesen sich wie zwei verschiedene Vorgaenge. Jetzt tragen beide denselben Satz
 * aus demselben Baustein.
 *
 * ⚠️ `templateAusFahrzeug` BLEIBT: der Name der Server Action ist kein
 * Anzeigetext, und eine Tasche ist dort dieselbe Zeile in `lagerorte` wie ein
 * Fahrzeug.
 */
export function TemplateVerknuepfung({
  fahrzeugId,
  aktuelleVorlage,
  vorlagen,
  hatPositionen,
  einheitenart,
}: {
  fahrzeugId: string;
  aktuelleVorlage: { id: string; name: string } | null;
  vorlagen: { id: string; name: string }[];
  hatPositionen: boolean;
  einheitenart: Einheitenart | null;
}) {
  const herkunft = ausDieserEinheit(einheitenart);
  const erstellenTitel = `Vorlage ${herkunft} erstellen`;
  const erstellenFehler = `Die Vorlage konnte nicht ${herkunft} erstellt werden. Versuch es bitte noch einmal.`;
  // Das Feld zeigt die verknuepfte Vorlage (DRK-310); eine abweichende Wahl ist
  // ein Entwurf gegen genau diese Verknuepfung. Kommt eine andere Verknuepfung
  // als Prop an — Verknuepfen, Loesen, „aus Fahrzeug erstellen" —, ist der
  // Entwurf hinfaellig. Kein `key` an der Insel: der bricht die
  // JSON-Sicherheitspruefung der Inselprops in page.test.tsx.
  const aktuelleId = aktuelleVorlage?.id ?? null;
  const [entwurf, setEntwurf] = useState<{ gegen: string | null; wert: string } | null>(null);
  const auswahl = entwurf?.gegen === aktuelleId ? entwurf.wert : aktuelleId ?? "";
  const [fehler, setFehler] = useState<string | null>(null);
  const [modalFehler, setModalFehler] = useState<string | null>(null);
  const [offen, setOffen] = useState(false);
  const [laeuft, startTransition] = useTransition();
  const laufendRef = useRef(false);
  const [form] = Form.useForm<NeueVorlageWerte>();

  // Die aktuelle Vorlage muss Option sein, sonst zeigt der Select ihre rohe
  // ID statt des Namens. Eine inaktive fehlt in `vorlagen` und kommt nach vorn.
  const optionen = useMemo<Pille[]>(() => {
    const liste = vorlagen.map((vorlage) => ({ wert: vorlage.id, text: vorlage.name }));
    if (aktuelleVorlage && !vorlagen.some((vorlage) => vorlage.id === aktuelleVorlage.id)) {
      liste.unshift({ wert: aktuelleVorlage.id, text: aktuelleVorlage.name });
    }
    return liste;
  }, [aktuelleVorlage, vorlagen]);

  async function actionAusfuehren(
    aktion: () => Promise<ActionAusgang>,
    fehlerText: string,
    beiErfolg?: () => void,
  ): Promise<boolean> {
    if (laufendRef.current) return false;
    laufendRef.current = true;
    try {
      const ergebnis = await aktion();
      if (!ergebnis.ok) {
        setFehler(ergebnis.fehler);
        return false;
      }
      setFehler(null);
      // Nach jeder gelungenen Aktion gilt wieder der gespeicherte Stand. Der
      // `gegen`-Vergleich allein reicht nicht: ein Entwurf gegen „keine" kaeme
      // nach Verknuepfen und anschliessendem Loesen wieder zum Vorschein.
      setEntwurf(null);
      beiErfolg?.();
      return true;
    } catch {
      setFehler(fehlerText);
      return false;
    } finally {
      laufendRef.current = false;
    }
  }

  function starten(
    aktion: () => Promise<ActionAusgang>,
    fehlerText: string,
    beiErfolg?: () => void,
  ): void {
    if (laufendRef.current) return;
    startTransition(async () => {
      await actionAusfuehren(aktion, fehlerText, beiErfolg);
    });
  }

  function modalSchliessen(): void {
    if (laufendRef.current) return;
    setOffen(false);
    setModalFehler(null);
    form.resetFields();
  }

  function neueVorlageSpeichern(werte: NeueVorlageWerte): void {
    if (laufendRef.current) return;
    laufendRef.current = true;
    startTransition(async () => {
      try {
        const ergebnis = await templateAusFahrzeug({ fahrzeugId, ...werte });
        if (!ergebnis.ok) {
          markiereFelder(form, ergebnis.feldFehler);
          setModalFehler(ergebnis.fehler);
          return;
        }
        setModalFehler(null);
        setFehler(null);
        setEntwurf(null);
        setOffen(false);
        form.resetFields();
      } catch {
        setModalFehler(erstellenFehler);
      } finally {
        laufendRef.current = false;
      }
    });
  }

  const uebernehmen = (): void => starten(
    () => (auswahl === "" ? fahrzeugTemplateLoesen({ fahrzeugId }) : fahrzeugTemplateZuweisen({ fahrzeugId, templateId: auswahl })),
    auswahl === "" ? LOESEN_FEHLER : ZUWEISEN_FEHLER,
  );

  return (
    <div data-rolle="template-verknuepfung" style={{ display: "grid", gap: SPACE.md }}>
      <Pillen
        name="Vorlage" wert={auswahl} disabled={laeuft} werte={[{ wert: "", text: "Ohne Vorlage" }, ...optionen]}
        onWert={(wert) => setEntwurf({ gegen: aktuelleId, wert })}
      />
      {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
      <Flex gap={SPACE.sm} wrap>
        {auswahl !== (aktuelleId ?? "") ? (
          <Button type="primary" loading={laeuft} onClick={uebernehmen}>Übernehmen</Button>
        ) : (
          <>
            {aktuelleVorlage ? (
              <Button loading={laeuft} onClick={() => starten(() => fahrzeugTemplateSync({ fahrzeugId }), SYNC_FEHLER)}>Erneut übertragen</Button>
            ) : null}
            {hatPositionen ? (
              <Button disabled={laeuft} onClick={() => { setModalFehler(null); setOffen(true); }}>{erstellenTitel}</Button>
            ) : null}
          </>
        )}
      </Flex>

      <Modal
        open={offen}
        title={erstellenTitel}
        footer={null}
        destroyOnHidden
        onCancel={modalSchliessen}
        closable={!laeuft}
        keyboard={!laeuft}
        mask={{ closable: !laeuft }}
      >
        <Form<NeueVorlageWerte>
          form={form}
          layout="vertical"
          initialValues={{ verknuepfen: true }}
          disabled={laeuft}
          preserve={false}
          onValuesChange={(geaendert) => loescheMarkierung(form, geaendert)}
          onFinish={neueVorlageSpeichern}
        >
          {modalFehler ? (
            <Alert
              type="warning"
              showIcon={false}
              title={modalFehler}
              style={{ marginBlockEnd: SPACE.md }}
            />
          ) : null}
          <Form.Item name="name" label="Name">
            <Input aria-label="Vorlagenname" />
          </Form.Item>
          <Form.Item
            name="verknuepfen"
            valuePropName="checked"
          >
            <Checkbox aria-label="Neue Vorlage verknüpfen">
              {einheitNomen(einheitenart)} mit der neuen Vorlage verknüpfen
            </Checkbox>
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={laeuft}>
            Vorlage erstellen
          </Button>
        </Form>
      </Modal>
    </div>
  );
}

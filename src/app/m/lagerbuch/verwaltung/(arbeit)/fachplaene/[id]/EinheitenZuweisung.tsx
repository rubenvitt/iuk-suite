"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Alert, Button, Flex } from "antd";
import { useRouter } from "next/navigation";
import { SPACE } from "@/core/theme/tokens";
import { fachplanZuweisen } from "../../../../_actions/fachplaene";
import { SCHRIFT } from "../../../../_lib/schrift";
import s from "../../../../_ui/fachblatt/fachblatt.module.css";
import { Zeile } from "../../../../_ui/fachblatt/Liste";

export type ZuweisungsEinheit = {
  id: string;
  name: string;
  href: string;
  /** Hat schon einen anderen Plan — sein Name, sonst `null`. */
  andererPlan: string | null;
  /** Passt nach dem Typ aus der Fahrzeugverwaltung zu diesem Plan. */
  passt: boolean;
};

/**
 * IDA-441 — welche Einheiten nach diesem Plan laufen. Oben die zugewiesenen, darunter die Wahl
 * weiterer; was nach dem Typ aus der Fahrzeugverwaltung passt, steht in der Wahl zuerst.
 */
export function EinheitenZuweisung({
  fachplanId,
  zugewiesen,
  verfuegbar,
}: {
  fachplanId: string;
  zugewiesen: { id: string; name: string; href: string }[];
  verfuegbar: ZuweisungsEinheit[];
}) {
  const router = useRouter();
  const [wahl, setWahl] = useState<string[]>([]);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laeuft, start] = useTransition();

  function setzen(ids: string[], planId: string | null): void {
    setFehler(null);
    start(async () => {
      for (const einheitId of ids) {
        const ergebnis = await fachplanZuweisen({ einheitId, fachplanId: planId });
        if (!ergebnis.ok) {
          setFehler(ergebnis.fehler);
          break;
        }
      }
      setWahl([]);
      router.refresh();
    });
  }

  const passende = verfuegbar.filter((e) => e.passt && e.andererPlan === null);

  return (
    <Flex vertical gap={SPACE.md}>
      {zugewiesen.length === 0 ? (
        <p style={{ ...SCHRIFT.neben, margin: 0 }}>Noch keine Einheit läuft nach diesem Plan.</p>
      ) : (
        <ul style={{ margin: 0, paddingInlineStart: 0, listStyle: "none", display: "grid", gap: SPACE.xs }}>
          {zugewiesen.map((e) => (
            <li key={e.id} style={{ display: "flex", gap: SPACE.sm, alignItems: "center", flexWrap: "wrap" }}>
              <Link href={e.href} style={{ fontWeight: 600 }}>{e.name}</Link>
              <Button disabled={laeuft} onClick={() => setzen([e.id], null)} aria-label={`${e.name} vom Plan nehmen`}>
                Vom Plan nehmen
              </Button>
            </li>
          ))}
        </ul>
      )}
      {passende.length > 0 ? (
        <Flex gap={SPACE.sm} align="center" wrap>
          <span style={SCHRIFT.neben}>
            Passt nach dem Typ: {passende.map((e) => e.name).join(", ")}
          </span>
          <Button disabled={laeuft} onClick={() => setzen(passende.map((e) => e.id), fachplanId)}>
            {passende.length === 1 ? "Zuweisen" : `Alle ${passende.length} zuweisen`}
          </Button>
        </Flex>
      ) : null}
      {verfuegbar.length > 0 ? (
        <>
          <div className={s.liste}>
            {verfuegbar.map((e) => (
              <Zeile
                key={e.id} name={e.name} neben={[e.passt ? "passt zum Typ" : null, e.andererPlan ? `bisher ${e.andererPlan}` : null].filter(Boolean).join(", ")}
                an={wahl.includes(e.id)} onAn={() => setWahl((w) => (w.includes(e.id) ? w.filter((id) => id !== e.id) : [...w, e.id]))}
              />
            ))}
          </div>
          <Button style={{ alignSelf: "flex-start" }} disabled={laeuft || wahl.length === 0} onClick={() => setzen(wahl, fachplanId)}>
            {wahl.length > 1 ? `${wahl.length} zuweisen` : "Zuweisen"}
          </Button>
        </>
      ) : null}
      {fehler ? <Alert type="warning" showIcon={false} title={fehler} /> : null}
    </Flex>
  );
}

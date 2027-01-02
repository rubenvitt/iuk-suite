import type { MouseEvent as ReactMouseEvent } from "react";
import type { TableProps } from "antd";
import { Icons8Ikone } from "../ikonen/Icons8Ikone";
import stil from "./zeilenziel.module.css";

/**
 * DIE GANZE ZEILE ÖFFNET DEN EINTRAG (IDA-552). Ein Link, der nur aus dem Text einer Zelle besteht, war nicht als Weg
 * zu erkennen. Mit `zeileOeffnet` löst ein Klick irgendwo in der Zeile den Link oder Knopf aus, der in ihr zuerst
 * steht, und rechts steht ein Pfeil. Für die Tastatur bleibt dieses Element der einzige Halt, die Zeile bekommt keine
 * eigene Rolle (Begründung im Kopf von `Spaltenkarte.tsx`).
 */

/** Die bedienbaren Elemente, deren Klick NICHT die Zeile oder Karte meint. */
export const BEDIENBAR = "a, button, input, select, textarea, label, [role=\"button\"]";

export function oeffneZeile(ereignis: ReactMouseEvent<HTMLElement>): void {
  const zeile = ereignis.currentTarget;
  const ort = ereignis.target as HTMLElement;
  // React reicht auch Klicks aus Menüs und Dialogen hoch, die im DOM ganz woanders hängen (Portale).
  if (!zeile.contains(ort) || ort.closest(BEDIENBAR)) return;
  // Wer Text markiert hat, wollte ihn kopieren.
  if (window.getSelection()?.toString()) return;
  const { ctrlKey, metaKey, shiftKey } = ereignis;
  // Mit den Tasten des echten Klicks: Strg oder Cmd öffnet weiter einen neuen Tab.
  zeile.querySelector("a[href], button")
    ?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey, metaKey, shiftKey }));
}

export function mitZeilenklick<T>(eigenes: TableProps<T>["onRow"]): TableProps<T>["onRow"] {
  return (datensatz, index) => {
    const eigen = eigenes?.(datensatz, index);
    return { ...eigen, className: [eigen?.className, stil.zeile].filter(Boolean).join(" "), onClick: oeffneZeile };
  };
}

export const Zeilenpfeil = () => <span className={stil.pfeil}><Icons8Ikone name="chevron-right" groesse={16} /></span>;

export const PFEIL_BREITE = 40;

/** Rechts fest, sobald die Tabelle waagerecht scrollen kann: der Hinweis darf nicht aus dem Bild laufen. */
export const pfeilspalte = <T,>(scrollt: boolean): NonNullable<TableProps<T>["columns"]>[number] => ({
  key: "oeffnen", title: "", width: PFEIL_BREITE, fixed: scrollt ? "right" : undefined,
  render: () => <Zeilenpfeil />,
  onCell: () => ({ "aria-hidden": true }), onHeaderCell: () => ({ "aria-hidden": true }),
});

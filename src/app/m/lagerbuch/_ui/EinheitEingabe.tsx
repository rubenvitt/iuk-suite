"use client";

import { AutoComplete } from "antd";
import { EINHEITEN } from "../_lib/packung";
import { vorschlagSuche } from "@/core/formular/auswahl";

type EinheitEingabeProps = {
  id?: string;
  value?: string;
  onChange?: (wert: string) => void;
  onBlur?: () => void;
  "aria-label"?: string;
  placeholder?: string;
};

const falte = (text: string) => text.trim().toLocaleLowerCase("de");

/**
 * IDA-445 — EINHEIT AUS DER FESTEN LISTE ODER FREI (Fragebogen 05.12.2026). `AutoComplete` statt
 * `Select`, wie bei der Kategorie: was nicht in der Liste steht, wird eingetippt.
 *
 * Die Liste (`EINHEITEN`) trägt die Schreibweisen, die im Bestand schon stehen („Stk.", „Pkg."),
 * damit dieselbe Einheit nicht in einer zweiten Schreibweise neu entsteht.
 *
 * `value`/`onChange` in der Form, die `Form.Item` einspritzt. Kein `size` (CLAUDE.md, Falle 4).
 */
export function EinheitEingabe({
  id, value, onChange, onBlur, "aria-label": ariaLabel, placeholder,
}: EinheitEingabeProps) {
  return (
    <AutoComplete
      id={id}
      value={value}
      onChange={onChange}
      onBlur={onBlur}
      options={EINHEITEN.map((einheit) => ({ value: einheit }))}
      showSearch={vorschlagSuche(EINHEITEN)}
      aria-label={ariaLabel}
      placeholder={placeholder}
      style={{ width: "100%" }}
    />
  );
}

"use client";

import { useState } from "react";
import { Button, Input, Switch } from "antd";
import { SPACE } from "@/core/theme/tokens";
import { WARTUNGSTEXT_MAX } from "@/core/wartungshinweis";
import { setzeWartungshinweisAction } from "@/app/m/portal/actions";

/**
 * Wartungshinweis an/aus und sein Text (`core/wartungshinweis`). Der Schalter ist kein natives
 * Formularelement, daher trägt ein verstecktes Feld seinen Wert. Action direkt importiert (Falle 9).
 */
export function WartungshinweisForm({ an, text }: { an: boolean; text: string }) {
  const [zeigen, setZeigen] = useState(an);
  return (
    <form action={setzeWartungshinweisAction} data-testid="wartungshinweis-form">
      <input type="hidden" name="an" value={zeigen ? "1" : "0"} />
      <label style={{ display: "flex", alignItems: "center", gap: SPACE.sm, marginBlockEnd: SPACE.md }}>
        <Switch checked={zeigen} onChange={setZeigen} aria-label="Wartungshinweis zeigen" />
        <span>In allen Apps zeigen</span>
      </label>
      <Input.TextArea
        name="text"
        defaultValue={text}
        autoSize={{ minRows: 2, maxRows: 4 }}
        maxLength={WARTUNGSTEXT_MAX}
        showCount
        aria-label="Text des Wartungshinweises"
        style={{ maxInlineSize: 560 }}
      />
      <Button htmlType="submit" type="primary" style={{ marginBlockStart: SPACE.md }}>
        Speichern
      </Button>
    </form>
  );
}

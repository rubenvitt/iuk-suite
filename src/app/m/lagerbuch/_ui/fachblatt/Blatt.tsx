"use client";

import type { ReactNode } from "react";
import { Drawer } from "antd";
import { flyinBreite } from "@/core/theme/flyin";
import modul from "../verwaltung.module.css";
import p from "../pillen.module.css";
import s from "./fachblatt.module.css";

/** Das Blatt, das von rechts kommt: eine Sache, eine Spalte. Immer offen gerendert; zu heißt: nicht da. */
export function Blatt({ titel, onZu, breite = 520, children }: {
  titel: string; onZu: () => void; breite?: number; children: ReactNode;
}) {
  return (
    <Drawer
      open onClose={onZu} title={titel} size={flyinBreite(breite)} rootClassName={modul.modul} destroyOnHidden
      autoFocus={false} focusable={{ focusTriggerAfterClose: false }}
    >
      <div className={`${s.blattInhalt} ${p.schmal}`}>{children}</div>
    </Drawer>
  );
}

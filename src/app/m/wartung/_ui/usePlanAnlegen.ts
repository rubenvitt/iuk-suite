"use client";

import { useRef } from "react";
import { useRouter } from "next/navigation";
import { App } from "antd";
import { randomId } from "@/core/zufallsId";
import { planLoeschenAction, planSpeichernAction } from "../_actions/verwaltung";
import { planFuerServer, type PlanStand } from "./planBearbeiten";
import { useRueckgaengig } from "@/core/rueckgaengig/Rueckgaengig";
import { NICHT_GESPEICHERT } from "./useAktion";

/** Legt einen Wartungsplan an und öffnet ihn: leer, aus einer Vorlage, als Kopie oder wieder nach dem Löschen (`id`). */
export function usePlanAnlegen() {
  const { message } = App.useApp();
  const router = useRouter();
  const { melde } = useRueckgaengig();
  const sperre = useRef(false);
  return async (plan: PlanStand, was?: string, id: string = randomId()) => {
    if (sperre.current) return;
    sperre.current = true;
    try {
      const r = await planSpeichernAction(id, planFuerServer(plan, plan), null);
      if (!r.ok) return void message.error(r.fehler);
      if (was) {
        melde(was, async () => {
          const weg = await planLoeschenAction(id).catch(() => null);
          if (weg?.ok) router.push("/plaene");
          else message.error(weg?.fehler ?? NICHT_GESPEICHERT);
        });
      }
      router.push(`/plaene/${id}`);
    } catch {
      message.error(NICHT_GESPEICHERT);
    } finally {
      sperre.current = false;
    }
  };
}

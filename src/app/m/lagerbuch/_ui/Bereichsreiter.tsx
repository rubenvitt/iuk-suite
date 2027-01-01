"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { bereichVon } from "@/core/shell/navBereiche";
import { aktiverEintrag } from "@/core/shell/SuiteNav";
import { bereichsreiter, LAGERBUCH_NAV } from "../_lib/nav";
import p from "./pillen.module.css";

/**
 * Die Seiten des aktuellen Bereichs über dem Inhalt (IDA-538). Nur auf den Seiten selbst: auf einer
 * Detailseite steht schon ihr Rückweg, und zwei Wege hinaus übereinander wären einer zu viel.
 */
export function Bereichsreiter() {
  const aktiv = aktiverEintrag((usePathname() ?? "").replace(/^\/m\/lagerbuch(?=\/|$)/, ""), LAGERBUCH_NAV);
  const seiten = aktiv?.genau ? bereichsreiter(bereichVon(LAGERBUCH_NAV, aktiv.schluessel)) : [];
  if (!seiten.some((e) => e.key === aktiv?.schluessel)) return null;
  return (
    <nav className={`${p.pillen} ${p.reiter}`} aria-label="Bereich" data-testid="bereichsreiter">
      {seiten.map((e) => (
        <Link key={e.key} href={e.href} className={p.pille} aria-current={e.key === aktiv?.schluessel ? "page" : undefined}>
          {e.title}
        </Link>
      ))}
    </nav>
  );
}

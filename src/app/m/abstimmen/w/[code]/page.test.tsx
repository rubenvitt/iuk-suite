import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AlterStimmzettelLink, { metadata } from "./page";
import { Weiter } from "./Weiter";

/**
 * Alte Links `/w/<CODE>`: nur noch eine Weiterleitung im Browser auf `/w#<CODE>` (`fragmentZiel`, eigener Test in
 * `w/fragment.test.ts`; der echte Weg im e2e `abstimmen.spec.ts`). Zugesichert wird hier, was die Seite NICHT tut:
 * die Datenbank fragen, eine Action rufen, den Code lesen oder vom Server umleiten.
 */
const ordner = join(process.cwd(), "src/app/m/abstimmen/w/[code]");
const seite = readFileSync(join(ordner, "page.tsx"), "utf8");
const weiter = readFileSync(join(ordner, "Weiter.tsx"), "utf8");

describe("alter Stimmzettel-Link", () => {
  it("rendert nur die Weiterleitung, ohne Stimmzettel und ohne den Code", () => {
    const el = AlterStimmzettelLink() as ReactElement;
    expect(el.type).toBe(Weiter);
    const html = renderToStaticMarkup(el);
    expect(html).toContain("Stimmzettel wird geöffnet");
    expect(html).not.toContain("Stimme abgeben");
  });

  it("keine Datenbank, keine Action, keine Parameter, keine Server-Umleitung", () => {
    for (const quelle of [seite, weiter]) {
      expect(quelle).not.toMatch(/_db\/|_actions\/|wahl\/abfragen|wahl\/codes/);
      expect(quelle).not.toMatch(/params|redirect\(|next\/navigation/);
    }
  });

  it("setzt im Browser per `replace` auf das Fragment um, relativ zum eigenen Pfad", () => {
    expect(weiter).toMatch(/^["']use client["'];/);
    expect(weiter).toContain("window.location.replace(fragmentZiel(window.location.pathname))");
  });

  it("sendet keinen Referrer und will nicht in Suchmaschinen", () => {
    expect(metadata.referrer).toBe("no-referrer");
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});

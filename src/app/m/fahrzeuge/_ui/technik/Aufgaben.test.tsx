// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { clickElement, exists, mount, queryAll, unmount } from "@/app/m/qr/_lib/test-dom";
import { Aufgaben } from "./Aufgaben";

const eintraege = [1, 2, 3, 4].map((n) => ({ id: `f${n}`, titel: `RTW 11-83-${n}`, text: "überfällig", href: `/fahrzeug/f${n}` }));

afterEach(async () => { await unmount(); });

describe("Aufgaben", () => {
  it("ohne Aufgaben steht nichts da", async () => {
    await mount(<Aufgaben listen={[]} />);
    expect(exists("[data-rolle='aufgaben']")).toBe(false);
  });

  it("zeigt drei Einträge, der Rest klappt auf", async () => {
    await mount(<Aufgaben listen={[{ schluessel: "fuhrparkcheck", titel: "Fuhrparkcheck fällig", eintraege }]} />);
    expect(queryAll("[data-aufgaben='fuhrparkcheck'] li")).toHaveLength(3);
    await clickElement(queryAll("button").find((b) => b.textContent === "Alle anzeigen")!);
    expect(queryAll("li a").map((a) => a.getAttribute("href"))).toEqual(eintraege.map((e) => e.href));
  });
});

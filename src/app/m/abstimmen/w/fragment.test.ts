import { describe, expect, it } from "vitest";
import { codeAusFragment, fragmentZiel } from "./fragment";

/**
 * Der Wahlcode reist im Fragment (`/w#<CODE>`): den Teil hinter `#` schickt kein Browser an einen Server, also
 * steht er in keinem Zugriffsprotokoll. Hier nur das Lesen und das Umsetzen alter Links — ob es den Code gibt,
 * sagt erst die Action.
 */
describe("Code aus dem Fragment", () => {
  it("liest den Teil hinter #, prozentkodiert oder roh", () => {
    expect(codeAusFragment("#K7QM-3XRP-9TDF")).toBe("K7QM-3XRP-9TDF");
    expect(codeAusFragment("#k7qm%203xrp%209tdf")).toBe("k7qm 3xrp 9tdf");
    expect(codeAusFragment("K7QM-3XRP-9TDF")).toBe("K7QM-3XRP-9TDF");
  });

  it("leer oder nur Weißraum → kein Code", () => {
    expect(codeAusFragment("")).toBeNull();
    expect(codeAusFragment("#")).toBeNull();
    expect(codeAusFragment("#%20%20")).toBeNull();
  });

  it("kaputte Prozentkodierung: dann eben roh — die Action lehnt es ab", () => {
    expect(codeAusFragment("#%E0%A4%A")).toBe("%E0%A4%A");
  });
});

describe("alter Link /w/<CODE> → /w#<CODE>", () => {
  it("auf dem Modulhost", () => {
    expect(fragmentZiel("/w/K7QM-3XRP-9TDF")).toBe("/w#K7QM-3XRP-9TDF");
  });

  it("unter /m/abstimmen auf einem fremden Suite-Host, auch mit Schrägstrich am Ende", () => {
    expect(fragmentZiel("/m/abstimmen/w/K7QM-3XRP-9TDF")).toBe("/m/abstimmen/w#K7QM-3XRP-9TDF");
    expect(fragmentZiel("/m/abstimmen/w/K7QM-3XRP-9TDF/")).toBe("/m/abstimmen/w#K7QM-3XRP-9TDF");
  });

  it("die Prozentkodierung des Pfads bleibt stehen (das Fragment liest sie zurück)", () => {
    expect(fragmentZiel("/w/k7qm%203xrp")).toBe("/w#k7qm%203xrp");
  });
});

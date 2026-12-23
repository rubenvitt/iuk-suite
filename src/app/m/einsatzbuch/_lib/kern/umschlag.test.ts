import { describe, expect, it } from "vitest";
import { ausBase64, zuBase64, zufall } from "./bytes";
import { istBlock, type Blockkopf } from "./format";
import { versiegele, oeffneBlock } from "./block";
import { TESTEINSAETZE } from "./testvektoren/einsaetze";
import {
  erzeugeMlkemSeed, erzeugeSchluesselpaar, MLKEM, mlkemOeffentlichAusSeed, packeAus, packeEin, packeEinHybrid,
  punktAusSpki, QuantenteilFehlt, schluesselIdVon, type Suiteprivat,
} from "./umschlag";

async function suite() {
  const paar = await erzeugeSchluesselpaar();
  const spki = zuBase64(new Uint8Array(await crypto.subtle.exportKey("spki", paar.publicKey)));
  const seed = erzeugeMlkemSeed();
  const kopf: Blockkopf = {
    v: 1, block: 1, prev: "0".repeat(64), versiegelt: "2026-12-23T10:00:00+01:00",
    schluesselId: await schluesselIdVon(paar.publicKey), umgebung: "echt",
  };
  const privat: Suiteprivat = { ecdh: paar.privateKey, spki, mlkemSeed: seed };
  return { paar, spki, seed, kopf, privat, ek: mlkemOeffentlichAusSeed(seed) };
}

describe("Umschlag v2 (hybrid P-256 + ML-KEM-768)", () => {
  it("packt ein und wieder aus", async () => {
    const s = await suite();
    const cek = zufall(32);
    const u = await packeEinHybrid(cek, s.kopf, s.paar.publicKey, s.ek);
    expect(Object.keys(u).sort()).toEqual(["ct", "epk", "iv", "kem"]);
    expect(ausBase64(u.kem!).length).toBe(MLKEM.kapsel);
    expect(await packeAus(u, s.kopf, s.privat)).toEqual(cek);
  });

  it("öffnet weiterhin Umschläge v1, auch mit einem Paar, das schon einen ML-KEM-Teil hat", async () => {
    const s = await suite();
    const cek = zufall(32);
    expect(await packeAus(await packeEin(cek, s.kopf, s.paar.publicKey), s.kopf, s.privat)).toEqual(cek);
  });

  it("verlangt den ML-KEM-Teil: ohne ihn öffnet der P-256-Schlüssel allein keinen v2-Umschlag", async () => {
    const s = await suite();
    const u = await packeEinHybrid(zufall(32), s.kopf, s.paar.publicKey, s.ek);
    await expect(packeAus(u, s.kopf, { ...s.privat, mlkemSeed: null })).rejects.toBeInstanceOf(QuantenteilFehlt);
    await expect(packeAus(u, s.kopf, s.paar.privateKey)).rejects.toBeInstanceOf(QuantenteilFehlt);
  });

  it("scheitert mit fremdem ML-KEM-Seed, veränderter Kapsel, verändertem Kopf oder entfernter Kapsel", async () => {
    const s = await suite();
    const u = await packeEinHybrid(zufall(32), s.kopf, s.paar.publicKey, s.ek);
    await expect(packeAus(u, s.kopf, { ...s.privat, mlkemSeed: erzeugeMlkemSeed() })).rejects.toThrow();
    const kem = ausBase64(u.kem!);
    kem[100] ^= 1;
    await expect(packeAus({ ...u, kem: zuBase64(kem) }, s.kopf, s.privat)).rejects.toThrow();
    await expect(packeAus(u, { ...s.kopf, block: 2 }, s.privat)).rejects.toThrow();
    const { kem: _weg, ...ohneKem } = u;
    await expect(packeAus(ohneKem, s.kopf, s.privat)).rejects.toThrow();
  });

  it("bindet den KEK an den Suite-Punkt: ein anderer SPKI im privaten Teil öffnet nicht", async () => {
    const s = await suite();
    const u = await packeEinHybrid(zufall(32), s.kopf, s.paar.publicKey, s.ek);
    const fremd = zuBase64(new Uint8Array(await crypto.subtle.exportKey("spki", (await erzeugeSchluesselpaar()).publicKey)));
    await expect(packeAus(u, s.kopf, { ...s.privat, spki: fremd })).rejects.toThrow();
  });

  it("ein v2-Block besteht die Formprüfung und öffnet mit dem ausgepackten CEK", async () => {
    const s = await suite();
    const block = await versiegele(TESTEINSAETZE[0], s.kopf, s.paar.publicKey, undefined, s.ek);
    expect(istBlock(block)).toBe(true);
    expect(await oeffneBlock(block, await packeAus(block.umschlag, block.kopf, s.privat))).toEqual(TESTEINSAETZE[0]);
    expect(istBlock({ ...block, umschlag: { ...block.umschlag, extra: "x" } })).toBe(false);
  });

  it("liest den Punkt aus dem SPKI", async () => {
    const s = await suite();
    expect(punktAusSpki(s.spki)).toEqual(new Uint8Array(await crypto.subtle.exportKey("raw", s.paar.publicKey)));
  });
});

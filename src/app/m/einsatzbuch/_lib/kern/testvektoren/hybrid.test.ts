import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { oeffneBlock } from "../block";
import { ausBase64 } from "../bytes";
import { istBlock } from "../format";
import { pruefeKette } from "../kette";
import { packeAus } from "../umschlag";
import eingabenJson from "./eingaben-v2.json";
import erwartetJson from "./erwartet-v2.json";
import { TESTEINSAETZE } from "./einsaetze";
import { erzeugeHybriderwartung, type Hybrideingaben, type Hybriderwartung } from "./hybrid";

const eingaben = eingabenJson as unknown as Hybrideingaben;
const erwartet = erwartetJson as unknown as Hybriderwartung;

describe("Testvektoren Umschlag v2 (Format-Vertrag mit der Desktop-App)", () => {
  it("erwartet-v2.json ist byte-genau das, was die Eingaben erzeugen", async () => {
    const datei = readFileSync(path.join(__dirname, "erwartet-v2.json"), "utf8");
    expect(datei).toBe(JSON.stringify(await erzeugeHybriderwartung(eingaben), null, 2) + "\n");
  });
  it("benutzt den P-256-Schlüssel und die Einsätze der v1-Vektoren", async () => {
    const v1 = JSON.parse(readFileSync(path.join(__dirname, "eingaben.json"), "utf8"));
    expect(eingaben.suite.privat).toEqual(v1.suite.privat);
    expect(eingaben.einsaetze).toEqual(TESTEINSAETZE);
  });
  it("Block 1 ist v1, die übrigen v2, und die gemischte Kette ist intakt", async () => {
    expect(erwartet.bloecke.map((b) => "kem" in b.umschlag)).toEqual([false, true, true]);
    expect(erwartet.bloecke.every(istBlock)).toBe(true);
    expect(await pruefeKette(erwartet.bloecke)).toEqual({ ok: true, vollstaendig: true });
  });
  it("die Suite packt jeden CEK aus, und jeder öffnet seinen Einsatz", async () => {
    const ecdh = await crypto.subtle.importKey("jwk", eingaben.suite.privat, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
    const privat = { ecdh, spki: eingaben.suite.oeffentlichSpki, mlkemSeed: ausBase64(eingaben.suite.mlkemSeed) };
    for (const [i, block] of erwartet.bloecke.entries()) {
      const cek = await packeAus(block.umschlag, block.kopf, privat);
      expect(cek).toEqual(ausBase64(eingaben.bloecke[i].cek));
      expect(await oeffneBlock(block, cek)).toEqual(eingaben.einsaetze[i]);
    }
  });
});

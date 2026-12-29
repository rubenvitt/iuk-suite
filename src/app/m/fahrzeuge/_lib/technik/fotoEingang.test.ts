import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const av = vi.hoisted(() => ({ pruefeFoto: vi.fn<(b: Uint8Array, modul: string) => Promise<{ grund: "fund" | "scanner"; status: 422 | 503; fehler: string } | null>>(async () => null) }));
vi.mock("@/core/av/upload", () => av);

import { nimmFotos, type FotoZiel } from "./fotoEingang";

const ID = "a".repeat(21);
const ZIELE = new Map<string, FotoZiel>([["m1", { art: "meldungen", id: ID, anzahl: 2 }]]);
let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "fz-fotos-")); vi.stubEnv("DATA_DIR", dir); });
afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

async function formular(zweites?: Blob): Promise<FormData> {
  const b = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#888" } }).jpeg().toBuffer();
  const fd = new FormData();
  fd.set("foto:m1:0", new Blob([new Uint8Array(b)]), "a.jpg");
  fd.set("foto:m1:1", zweites ?? new Blob([new Uint8Array(b)]), "b.jpg");
  return fd;
}

describe("nimmFotos (IDA-494)", () => {
  it("prüft jedes Foto und legt sie dann ab", async () => {
    expect(await nimmFotos(await formular(), ZIELE)).toMatchObject({ ok: true, abgelegt: [{ nummer: 0 }, { nummer: 1 }] });
    expect(av.pruefeFoto).toHaveBeenCalledTimes(2);
    expect(readdirSync(join(dir, "fahrzeuge", "meldungen"))).toEqual([`${ID}-0.jpg`, `${ID}-1.jpg`]);
  });
  it("ein Fund im zweiten Foto lehnt die ganze Sendung ab, nichts liegt", async () => {
    av.pruefeFoto.mockResolvedValueOnce(null).mockResolvedValueOnce({ grund: "fund", status: 422, fehler: "Satz" });
    expect(await nimmFotos(await formular(), ZIELE)).toEqual({ ok: false, schluessel: "m1", status: 422, fehler: "Satz" });
    expect(readdirSync(dir)).toEqual([]);
  });
  it("ein unlesbares Bild bleibt ein 400", async () => {
    expect(await nimmFotos(await formular(new Blob(["<svg/>"])), ZIELE)).toMatchObject({ ok: false, status: 400 });
  });
});

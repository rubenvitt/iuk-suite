import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { migriereModule } from "@/core/test-datenbank";

const DIR = "./.data/test-datenbank-test";

beforeEach(() => {
  rmSync(DIR, { recursive: true, force: true });
  vi.stubEnv("DATA_DIR", DIR);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(DIR, { recursive: true, force: true });
});

it("legt nur die genannten Datenbanken und das Audit-Protokoll an", () => {
  migriereModule("uav", "qr");
  expect(readdirSync(DIR).filter((n) => n.endsWith(".db")).sort()).toEqual(["audit.db", "qr.db", "uav.db"]);
});

it("wirft bei einem unbekannten Schlüssel", () => {
  expect(() => migriereModule("gibtsnicht")).toThrow();
});

// Vor JEDEM Fall alle Datenbanken anzulegen, riss auf langsamen Rechnern das Zeitlimit (IDA-500).
it("kein Test legt vor jedem Fall alle Datenbanken an", () => {
  const dateien = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "src/**/*.test.ts", "src/**/*.test.tsx"], { encoding: "utf8" })
    .split("\0")
    .filter((d) => d !== "" && d !== "src/core/test-datenbank.test.ts");
  expect(dateien.length).toBeGreaterThan(100);
  const verstoesse = dateien.filter((d) => /beforeEach\((?!.*\}\);$)(?:(?!\n\}\);)[\s\S])*?^\s*migrateAllModules\(\)/m.test(readFileSync(d, "utf8")));
  expect(verstoesse, "migriereModule(\"<modul>\") aus core/test-datenbank verwenden").toEqual([]);
});

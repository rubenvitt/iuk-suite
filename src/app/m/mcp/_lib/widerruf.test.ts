import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { migrateAllModules } from "@/core/bootstrap";
import { istMcpWiderrufen } from "@/core/konto/mcpAnmeldung";
import { widerrufeAlleSitzungen } from "@/core/konto/widerruf";
import { antwortErlaubt } from "./vermittlung";

/** IDA-516 — „Von allen Geräten abmelden“ und die Tokens, die der MCP-Host vermittelt, gegen die echte `konto.db`. */
beforeAll(() => {
  process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "mcp-widerruf-"));
  migrateAllModules();
});

let nr = 0;
const jwt = (claims: object) => `x.${Buffer.from(JSON.stringify({ ...claims, nr: nr++ })).toString("base64url")}.y`;
function antwort(sub: string, authTime?: number) {
  const t = { access_token: jwt({ sub }), refresh_token: `rt-${nr++}`, id_token: jwt({ sub, auth_time: authTime }) };
  return { ...t, rumpf: JSON.stringify(t) };
}
const CODE = new URLSearchParams({ grant_type: "authorization_code", code: "c" });
const REFRESH = (rt: string) => new URLSearchParams({ grant_type: "refresh_token", refresh_token: rt });

describe("Tokens des MCP-Hosts nach dem Widerruf", () => {
  it("ohne Widerruf geht jede Antwort durch, und ihr Token gilt", () => {
    const a = antwort("p-ohne", 1);
    expect(antwortErlaubt(CODE, a.rumpf)).toBe(true);
    expect(istMcpWiderrufen("p-ohne", a.access_token)).toBe(false);
    expect(antwortErlaubt(CODE, "kein json")).toBe(true);
  });

  it("Token und Refresh-Token von vorher sind tot, eine neue Anmeldung gilt samt ihren Refreshs", () => {
    const vorher = antwort("p", 4_000);
    expect(antwortErlaubt(CODE, vorher.rumpf)).toBe(true);
    widerrufeAlleSitzungen("p", 5_000);
    expect(istMcpWiderrufen("p", vorher.access_token)).toBe(true);
    const erneuert = antwort("p");
    expect(antwortErlaubt(REFRESH(vorher.refresh_token), erneuert.rumpf)).toBe(false);
    expect(istMcpWiderrufen("p", erneuert.access_token)).toBe(true);

    const neu = antwort("p", 5_010);
    expect(antwortErlaubt(CODE, neu.rumpf)).toBe(true);
    expect(istMcpWiderrufen("p", neu.access_token)).toBe(false);
    const weiter = antwort("p");
    expect(antwortErlaubt(REFRESH(neu.refresh_token), weiter.rumpf)).toBe(true);
    expect(istMcpWiderrufen("p", weiter.access_token)).toBe(false);

    widerrufeAlleSitzungen("p", 6_000);
    expect(istMcpWiderrufen("p", weiter.access_token)).toBe(true);
    expect(antwortErlaubt(REFRESH(weiter.refresh_token), antwort("p").rumpf)).toBe(false);
  });

  it("ein Code aus einer Pocket-ID-Sitzung von vor dem Widerruf wird nicht eingelöst", () => {
    widerrufeAlleSitzungen("p-alt", 5_000);
    expect(antwortErlaubt(CODE, antwort("p-alt", 4_999).rumpf)).toBe(false);
    expect(antwortErlaubt(CODE, antwort("p-alt").rumpf)).toBe(false);
  });
});

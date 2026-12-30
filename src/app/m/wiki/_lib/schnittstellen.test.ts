import { afterEach, describe, expect, it, vi } from "vitest";
import { apiAdresseAus, mcpHostAus } from "./schnittstellen";

const kopf = (host: string, proto?: string) => new Headers({ host, ...(proto ? { "x-forwarded-proto": proto } : {}) });
afterEach(() => vi.unstubAllEnvs());

describe("Adressen auf der Seite „Schnittstellen“", () => {
  it("nennt den Host der Anfrage, über den Apex den Wiki-Host", () => {
    vi.stubEnv("SUITE_HOST_WIKI", "wiki.example.org");
    vi.stubEnv("SUITE_HOST_MCP", "mcp.example.org");
    expect(apiAdresseAus(kopf("wiki.localtest.me:3000"))).toBe("http://wiki.localtest.me:3000/api/v1");
    expect(apiAdresseAus(kopf("wiki.example.org", "https"))).toBe("https://wiki.example.org/api/v1");
    expect(apiAdresseAus(kopf("portal.example.org", "https"))).toBe("https://wiki.example.org/api/v1");
    expect(mcpHostAus(kopf("wiki.localtest.me:3000"))).toBe("mcp.localtest.me:3000");
    expect(mcpHostAus(kopf("wiki.example.org"))).toBe("mcp.example.org");
  });
});

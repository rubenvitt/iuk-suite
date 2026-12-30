import { describe, expect, it } from "vitest";
import { GESPERRT_CODE, istOeffentlich, sichererLookup } from "./oeffentlich";

const loese = (host: string, erlaubt?: (ip: string) => boolean) => new Promise<{ code: string | null; adresse: unknown }>((fertig) =>
  sichererLookup(erlaubt)(host, {}, (fehler, adresse) => fertig({ code: fehler?.code ?? null, adresse })));

describe("Ziele außerhalb des eigenen Netzes", () => {
  it("kennt die nicht öffentlichen Netze", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.5", "192.168.178.1", "100.100.1.1", "169.254.169.254", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "::ffff:a00:1", "0.0.0.0"]) {
      expect(istOeffentlich(ip), ip).toBe(false);
    }
    for (const ip of ["93.184.216.34", "2a00:1450:4001:80b::200e"]) expect(istOeffentlich(ip), ip).toBe(true);
  });

  it("ein Name, der ins eigene Netz zeigt, wird beim Auflösen abgelehnt", async () => {
    expect((await loese("localhost")).code).toBe(GESPERRT_CODE);
    expect((await loese("localhost", () => true)).code).toBeNull();
  });
});

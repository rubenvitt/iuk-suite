import { describe, expect, it } from "vitest";
import { istHostMitPort, resolveProto } from "./hostform";
import { moduleForHost } from "./registry";
import { resolveHost } from "./routing";

const BOESE = ["qr.localtest.me:x@boese.example", "qr.localtest.me:80/boese", "qr.localtest.me:", "qr.localtest.me:123456", "a b", "a/b", "a@b", ""];

describe("Host und Protokoll aus Kopfzeilen (IDA-508)", () => {
  it("nimmt nur einen Host mit höchstens einem numerischen Port an", () => {
    for (const gut of ["iuk-ue.de", "QR.localtest.me:3100", "10.0.3.14:3000", "[::1]:3000"]) expect(istHostMitPort(gut), gut).toBe(true);
    for (const b of BOESE) expect(istHostMitPort(b), b).toBe(false);
  });

  it("resolveHost überspringt ein unbrauchbares x-forwarded-host und liefert nie einen unbrauchbaren host", () => {
    for (const b of BOESE) {
      expect(resolveHost(new Headers({ host: "iuk-ue.de", "x-forwarded-host": b })), b).toBe("iuk-ue.de");
      expect(resolveHost(new Headers({ host: b })), b).toBe("");
    }
  });

  it("moduleForHost findet zu einem unbrauchbaren Wert kein Modul", () => {
    expect(moduleForHost("qr.localtest.me:3100")?.key).toBe("qr");
    for (const b of BOESE) expect(moduleForHost(b), b).toBeNull();
  });

  it("resolveProto kennt nur https und http", () => {
    const p = (w?: string) => resolveProto(new Headers(w === undefined ? {} : { "x-forwarded-proto": w }));
    expect([p(), p("https"), p("HTTPS, http"), p("http"), p("https://boese.example/?")]).toEqual(["http", "https", "https", "http", "http"]);
  });
});

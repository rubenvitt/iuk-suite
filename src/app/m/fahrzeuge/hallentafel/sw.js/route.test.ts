import { expect, it } from "vitest";
import { GET } from "./route";

const hole = (host: string) => GET(new Request(`http://${host}/hallentafel/sw.js`, { headers: { host } }));

it("liefert den Worker mit dem Bereich der Tafel, nur auf dem Modul-Host (IDA-503)", async () => {
  const antwort = hole("fahrzeuge.localtest.me");
  expect(antwort.status).toBe(200);
  expect(antwort.headers.get("content-type")).toContain("text/javascript");
  expect(antwort.headers.get("service-worker-allowed")).toBe("/hallentafel");
  expect(hole("portal.localtest.me").status).toBe(404);
});

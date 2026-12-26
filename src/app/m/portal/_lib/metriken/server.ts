/**
 * DER ABRUF DER FACHLICHEN KENNZAHLEN (IDA-483): ein eigener HTTP-Port im Prozess, nur wenn
 * `SUITE_METRIKEN_PORT` gesetzt ist. Kein Route Handler, und das ist die Entscheidung: Traefik leitet nur
 * den Port der App weiter (`compose.yaml`, Label `loadbalancer.server.port`), dieser Port ist also aus dem
 * Netz nie erreichbar — nur aus den Docker-Netzen des Containers (Alloy im Stack `telemetrie` auf
 * iuk-server, über das Netz `proxy`). So braucht es weder Token noch Kopfzeilenprüfung.
 *
 * Ohne die Variable startet nichts: lokal, in Tests, in der CI und bei fremden Installationen.
 * Ein belegter Port hält die Suite nicht auf; er steht einmal im Log.
 */
import { createServer, type Server } from "node:http";
import { alsPrometheusText } from "@/core/metriken";
import { sammleMetriken } from "./sammeln";

export function metrikPort(env: Readonly<Record<string, string | undefined>> = process.env): number | null {
  const roh = env.SUITE_METRIKEN_PORT?.trim();
  if (!roh) return null;
  const port = Number(roh);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error(`[metriken] SUITE_METRIKEN_PORT=${roh} ist kein Port, Kennzahlen bleiben aus`);
    return null;
  }
  return port;
}

export function metrikServer(sammeln: () => string = () => alsPrometheusText(sammleMetriken())): Server {
  return createServer((req, res) => {
    const pfad = (req.url ?? "").split("?")[0];
    if (req.method !== "GET" || pfad !== "/metrics") {
      res.writeHead(404).end();
      return;
    }
    try {
      const text = sammeln();
      res.writeHead(200, { "content-type": "text/plain; version=0.0.4; charset=utf-8" }).end(text);
    } catch (e) {
      console.error("[metriken] Abruf gescheitert:", e);
      res.writeHead(500).end();
    }
  });
}

export function starteMetriken(env: Readonly<Record<string, string | undefined>> = process.env): void {
  const port = metrikPort(env);
  if (port === null) return;
  // Ein zweiter Aufruf im selben Prozess (Neuladen in `next dev`) öffnet keinen zweiten Port.
  const g = globalThis as unknown as { __suiteMetrikServer?: Server };
  if (g.__suiteMetrikServer) return;
  const server = metrikServer();
  server.on("error", (e) => console.error(`[metriken] Port ${port} nicht geöffnet, Kennzahlen bleiben aus:`, e));
  server.listen(port, "0.0.0.0", () => console.info(`[metriken] Kennzahlen auf Port ${port} unter /metrics`));
  server.unref();
  g.__suiteMetrikServer = server;
}

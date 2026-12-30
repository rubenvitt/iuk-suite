/**
 * WAS DIE SEITE „SCHNITTSTELLEN“ ZEIGT — aus den echten Definitionen: die MCP-Werkzeuge aus `WIKI_WERKZEUGE`
 * (`_mcp/werkzeuge.ts`, mit denen der Server sie anmeldet), die Endpunkte aus `ENDPUNKTE` (`_lib/api/endpunkte.ts`,
 * nach denen die Route verteilt). Alles serialisierbar für die Client-Insel (Falle 9). Nur aus Server Components.
 */
import { getModule, prodHostsFor } from "@/core/registry";
import { resolveHost } from "@/core/routing";
import { zeitFormat } from "@/core/zeit";
import type { WikiDb } from "../_db/client";
import { WIKI_WERKZEUGE } from "../_mcp/werkzeuge";
import { API_BASIS, ENDPUNKTE, type Verb } from "./api/endpunkte";
import { istWikiHost } from "./host";
import type { Recht } from "./typen";
import { bereicheLesen, schluesselListe } from "./vorgaenge";
import type { PersonAkteur } from "./zugang";

export interface WerkzeugZeile { name: string; titel: string; schreibt: boolean }
export interface EndpunktZeile { verb: Verb; pfad: string; zweck: string }
export interface SchluesselZeile { id: string; name: string; anfang: string; recht: Recht; bereiche: string; zuletzt: string }
export interface SchnittstellenDaten {
  werkzeuge: WerkzeugZeile[];
  endpunkte: EndpunktZeile[];
  /** `https://<mcp-host>/mcp`, oder `null`, wenn kein MCP-Host eingerichtet ist. */
  mcpAdresse: string | null;
  apiAdresse: string;
  beispiel: string;
  schluessel: SchluesselZeile[];
  bereiche: { id: string; name: string }[];
}

const ZULETZT = zeitFormat("de-DE", { dateStyle: "medium", timeStyle: "short" });

const ohneSchema = (adresse: string) => adresse.replace(/^https?:\/\//, "");

/** Die Adresse, unter der die Anfrage kam; über den Apex (`/m/wiki`) die des Wiki-Hosts, dort liegt die API. */
export function apiAdresseAus(kopf: Headers): string {
  const host = (istWikiHost(kopf) ? null : prodHostsFor(getModule("wiki"))[0]) ?? resolveHost(kopf);
  const proto = kopf.get("x-forwarded-proto")?.split(",")[0].trim() || (host.includes("localtest.me") || host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}${API_BASIS}`;
}

/** Lokal der MCP-Host der Entwicklungsumgebung, sonst der eingerichtete. */
export function mcpHostAus(kopf: Headers): string | null {
  const lokal = /\.localtest\.me(:\d+)?$/.exec(resolveHost(kopf));
  return lokal ? `mcp${lokal[0]}` : prodHostsFor(getModule("mcp"))[0] ?? null;
}

export function schnittstellenDaten(db: WikiDb, akteur: PersonAkteur, kopf: Headers): SchnittstellenDaten {
  const bereiche = bereicheLesen(db, akteur).map((b) => ({ id: b.id, name: b.name }));
  const namen = new Map(bereiche.map((b) => [b.id, b.name]));
  const mcpHost = mcpHostAus(kopf);
  const api = apiAdresseAus(kopf);
  return {
    werkzeuge: WIKI_WERKZEUGE.map((w) => ({ name: w.name, titel: w.titel, schreibt: w.schreibt })),
    endpunkte: ENDPUNKTE.map((e) => ({ verb: e.verb, pfad: e.pfad, zweck: e.zweck })),
    mcpAdresse: mcpHost ? ohneSchema(`https://${mcpHost}/mcp`) : null,
    apiAdresse: ohneSchema(api),
    beispiel: `curl "${api}/suche?q=Akku" \\\n  -H "Authorization: Bearer $WIKI_SCHLUESSEL"`,
    schluessel: schluesselListe(db, akteur).filter((s) => s.widerrufenAm === null).map((s) => ({
      id: s.id, name: s.name, anfang: s.anfang, recht: s.recht,
      bereiche: s.bereichIds.map((id) => namen.get(id)).filter(Boolean).join(", "),
      zuletzt: s.zuletztAm === null ? "nie" : ZULETZT.format(s.zuletztAm),
    })),
    bereiche,
  };
}

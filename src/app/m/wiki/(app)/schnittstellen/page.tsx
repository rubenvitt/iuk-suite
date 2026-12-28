import { headers } from "next/headers";
import { Seite } from "@/core/seite/Seite";
import { getDb } from "../../_db/client";
import { schnittstellenDaten } from "../../_lib/schnittstellen";
import { requireWikiZugang } from "../../_lib/zugang";
import { Schnittstellen } from "../../_ui/schnittstellen/Schnittstellen";

export const dynamic = "force-dynamic";
export const metadata = { title: "Schnittstellen" };

/**
 * „Schnittstellen“ (nur Modul-Admins): MCP-Werkzeuge, HTTP-API und API-Schlüssel. Der Riegel steht auch hier und
 * nicht nur im Layout (eine Route Group ist keine Sicherheitsgrenze, `_lib/zugang.ts`).
 */
export default async function SchnittstellenSeite() {
  const { akteur } = await requireWikiZugang("/schnittstellen", { admin: true });
  return (
    <Seite typ="formular">
      <Schnittstellen daten={schnittstellenDaten(getDb(), akteur, await headers())} />
    </Seite>
  );
}

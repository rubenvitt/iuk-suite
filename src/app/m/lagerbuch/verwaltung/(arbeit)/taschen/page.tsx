import { getDb } from "../../../_db/client";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";
import { einheitenInhalt } from "../fahrzeuge/page";

export const dynamic = "force-dynamic";

export default async function TaschenSeite() {
  await requireLagerbuchAdmin();
  return einheitenInhalt(getDb(), "tasche", new Date());
}

export const metadata = { title: "Taschen" };

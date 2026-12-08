import { headers } from "next/headers";
import { MenueRahmen } from "@/core/shell/MenueRahmen";
import { Arbeitsdichte } from "@/core/theme/Arbeitsdichte";
import { requireAbstimmenHost } from "../_lib/host";
import { ABSTIMMEN_NAV } from "../_lib/nav";
import { requireAbstimmenZugang } from "../_lib/zugang";

/**
 * Druckflächen (Zettel mit Wahlcodes): dieselbe Hülle wie die Verwaltung, aber mit `druck` — beim Drucken
 * fällt das Menü weg (Vorbild `wartung/(druck)/layout.tsx`). Host und Zugang stehen hier, Besitz prüft die
 * Seite aus der Datenbank (`verwaltbareWahlOder404`): eine Route Group ist keine Sicherheitsgrenze.
 */
export default async function AbstimmenDruckLayout({ children }: { children: React.ReactNode }) {
  requireAbstimmenHost(await headers());
  await requireAbstimmenZugang();
  return (
    <MenueRahmen moduleKey="abstimmen" nav={ABSTIMMEN_NAV} druck>
      <Arbeitsdichte>{children}</Arbeitsdichte>
    </MenueRahmen>
  );
}

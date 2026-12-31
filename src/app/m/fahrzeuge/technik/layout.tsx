import { headers } from "next/headers";
import { requireFahrzeugeHost } from "../_lib/host";
import { HalleThema } from "@/core/theme/HalleThema";

/**
 * Das Telefon am Fahrzeug (IDA-490): keine Suite-Hülle, große Bedienelemente (Falle 4: ohne Shell 56/72). Den Rahmen
 * setzt die Seite (`_ui/check/CheckRahmen.tsx`), weil er am Zugriff und am Fahrzeug hängt.
 * Außerhalb der Route Groups, weil `(verwaltung)` eine Anmeldung verlangt; den Zugriff prüft die Seite selbst.
 * Ohne `loading.tsx` daneben (Falle 23).
 */
export default async function TechnikLayout({ children }: { children: React.ReactNode }) {
  requireFahrzeugeHost(await headers());
  return <HalleThema>{children}</HalleThema>;
}

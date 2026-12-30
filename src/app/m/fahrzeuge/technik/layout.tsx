import { headers } from "next/headers";
import { Shell } from "@/core/shell/Shell";
import { requireFahrzeugeHost } from "../_lib/host";
import { HalleThema } from "@/core/theme/HalleThema";

/**
 * Das Telefon am Fahrzeug (IDA-490): schmale Hülle, große Bedienelemente (Falle 4: `MinimalShell` = 56/72).
 * Außerhalb der Route Groups, weil `(verwaltung)` eine Anmeldung verlangt; den Zugriff prüft die Seite selbst.
 * Ohne `loading.tsx` daneben (Falle 23).
 */
export default async function TechnikLayout({ children }: { children: React.ReactNode }) {
  requireFahrzeugeHost(await headers());
  return <Shell variant="minimal" moduleKey="fahrzeuge"><HalleThema>{children}</HalleThema></Shell>;
}

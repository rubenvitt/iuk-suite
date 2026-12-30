import { Shell } from "@/core/shell/Shell";
import { HalleThema } from "@/core/theme/HalleThema";
import { besucher } from "../_lib/zugang";
import s from "../_ui/wartung.module.css";

/** Am Gerät (QR-Code, Kurzadresse), in der „Halle“: schmale Hülle mit großen Bedienelementen. Riegel je Seite (`g/[id]/laden.ts`). */
export default async function WartungGeraetLayout({ children }: { children: React.ReactNode }) {
  await besucher();
  return (
    <Shell variant="minimal" moduleKey="wartung">
      <HalleThema><div className={`${s.modul} ${s.halle}`}>{children}</div></HalleThema>
    </Shell>
  );
}

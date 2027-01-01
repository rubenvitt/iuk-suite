import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { ImportForm } from "./ImportForm";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";

export const dynamic = "force-dynamic";

export default async function ImportSeite() {
  await requireLagerbuchAdmin();
  return (
    <>
      <SeitenKopf titel="Import" />
      <ImportForm />
    </>
  );
}

export const metadata = { title: "Import" };

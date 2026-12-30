import { SeitenKopf } from "../../../_ui/SeitenKopf";
import { ImportForm } from "./ImportForm";
import { requireLagerbuchAdmin } from "../../../_lib/zugang";

export const dynamic = "force-dynamic";

export default async function ImportSeite() {
  await requireLagerbuchAdmin();
  return (
    <>
      <SeitenKopf
        titel="CSV-Import"
        beschreibung="Spalten: Name · Einheit · Fach · Mindestbestand · Startbestand, optional als sechste Kategorie. Trennzeichen Komma oder Semikolon; die Kopfzeile ist optional. Ein Startbestand über 0 wird als Korrektur-Buchung „CSV-Startbestand“ im Journal erfasst."
      />
      <ImportForm />
    </>
  );
}

export const metadata = { title: "Import" };

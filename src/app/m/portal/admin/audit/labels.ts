import { getModule } from "@/core/registry";
import { zeitFormat } from "@/core/zeit";
import { AUDIT_MODULES, type AuditAction, type AuditEvent, type AuditResult } from "@/core/audit/types";
export const MODULE_LABELS = Object.fromEntries(AUDIT_MODULES.map(key => [key, key === "konto" ? "Konto" : getModule(key).title]));
export const ACTION_LABELS: Record<AuditAction, string> = { create: "Angelegt", update: "Geändert", delete: "Gelöscht", sign_in: "Angemeldet", sign_out: "Abgemeldet", session_revoke: "Sitzungen widerrufen", access_denied: "Zugriff verweigert", download: "Heruntergeladen", export: "Exportiert" };
export const RESULT_LABELS: Record<AuditResult,string> = { success: "Erfolgreich", denied: "Verweigert", failure: "Fehlgeschlagen" };
export const OBJECT_LABELS: Record<string,string> = {
 services:"Dienst",rueckmeldung:"Feedback zur App",portal_einstellungen:"Portaleinstellung",faelligkeiten_abos:"Abo „Was steht an“",presets:"QR-Vorlage",evenings:"Dienstabend",groups:"Gruppe",responses:"Anonyme Rückmeldung",surveys:"Umfrage",user_groups:"Gruppenzuordnung",ehrlich_kasten:"Link von „Ehrlich gesagt“",ehrlich_mitteilungen:"Mitteilung (Ehrlich gesagt)",ehrlich_nachrichten:"Antwort oder Rückfrage (Ehrlich gesagt)",ehrlich_notizen:"Interne Notiz (Ehrlich gesagt)",quizze:"Quiz",quiz_runden:"Quizrunde",
 aufraeum_laeufe:"Aufräumlauf",inbox_files:"Abgegebene Datei",share_files:"Geteilte Datei",shares:"Dateifreigabe",zugangslinks:"Abgabelink",
 artikel:"Artikel",buchungen:"Lagerbuchung",bz_geraete:"Betriebsstundengerät",bz_kontrollen:"Betriebsstundenkontrolle",bz_beachtung:"Beachtung am BZ-Gerät",chargen:"Charge",checks:"Fahrzeugkontrolle",demo_einstellung:"Demo-Check-Schalter",fach_verfall:"Verfall im Fach",fachplaene:"Fachplan",faecher:"Fach",fach_verfaelle:"Verfall in den Fächern einer Einheit",fahrzeug_templates:"Fahrzeugvorlage",geraete:"Lagergerät",inventur_positionen:"Inventurposition",inventuren:"Inventurlauf",lager_artikel:"Artikel im Bund-Lager",lagerort_verfall:"Verfall am Lagerort",lagerorte:"Lagerort",maengel:"Mangelmeldung",o2_flaschen:"Sauerstoffflasche",o2_messungen:"Sauerstoffmessung",plomben:"Plombe",soll_positionen:"Sollposition",template_positionen:"Vorlagenposition",tokens:"Helferzugang",
 aufgaben:"Aufgabe",dateien:"Aufgabendatei",nachweise:"Nachweis",personen:"Person",routinen:"Routine",verlauf:"Aufgabenverlauf",
 device_events:"Funkgeräteereignis",devices:"Funkgerät",loans:"Ausleihe",software_versions:"Softwarestand",zugangscodes:"Ausleihzugang",
 executions:"Durchführung",participants:"Trainingsteilnehmer",task_status:"Trainingsfortschritt",tasks:"Trainingsaufgabe",
 sitzung_widerruf:"Sitzungswiderruf",gruppenmitgliedschaft:"Gruppenmitgliedschaft (Rechte)",rechte:"Rechteverwaltung",
 session:"Anmeldung",sessions:"Sitzungen",idp_refresh:"Sitzung beim Identitätsanbieter",access:"Modulzugriff",access_throttled:"Weitere Ablehnungen nicht einzeln protokolliert",login_required:"Modulzugriff ohne Anmeldung",share_access:"Freigabezugriff",audit_log:"Audit-Log",browser_export:"Browserexport",bereich:"Bereich außerhalb des Kärtchens",
 share_file:"Datei aus Freigabe",share_archive:"Archiv aus Freigabe",inbox_file:"Datei aus Abgabe",inbox_archive:"Archiv der Abgaben",group_export:"Gruppenauswertung",evening_export:"Dienstabendauswertung",checklist_collection:"Fahrzeug-Checklisten",device_collection:"Funkgeräteübersicht",participant_export:"Teilnehmerauswertung",participant_collection:"Teilnehmerübersicht",vehicle_collection:"Fahrzeugliste",proof_file:"Nachweisdatei",
 qr_png:"QR-Code als PNG",
 fahrzeug:"Fahrzeug (Einsatztagebuch)",person:"Person (Einsatztagebuch)",stichwort:"Alarmstichwort",qualifikation:"Qualifikation (Einsatztagebuch)",einstellung:"Einstellung",schluesselpaar:"Schlüsselpaar des Einsatztagebuchs",
 rechner:"Einsatztagebuch-Rechner",anker_abweichung:"Anker-Abweichung (Einsatztagebuch)",umsystem:"Umsystem-Verbindung (Einsatztagebuch)",freigabe:"Schlüsselfreigabe (Einsatztagebuch)",
 einsatzbuch_reader_oeffnen:"Einsatzdatei im Reader geöffnet",einsatzbuch_reader_druck:"Einsatzbericht aus dem Reader gedruckt",
 plan:"Kommunikationsplan",plan_bearbeitung:"Bearbeitung eines Kommunikationsplans",plan_mitglied:"Eingeladene Person eines Kommunikationsplans",bib_stelle:"Stelle (Planbibliothek)",bib_einheit:"Einheit (Planbibliothek)",bib_verbindung:"Verbindung (Planbibliothek)",plan_freigabe:"Freigabelink eines Plans",briefkopf:"Briefkopf (Kommunikationspläne)",eigenes_zeichen:"Eigenes Zeichen (Kommunikationspläne)",
 helfer:"Helfer (aus HiOrg)",hiorg_verbindung:"Verbindung zu HiOrg-Server",importlauf:"Abgleich der Helfer",
 stammfahrzeug:"Fahrzeug (Stammdaten)",fahrzeugakte:"Fahrzeugakte",pruefung:"Prüfung eines Fahrzeugs",reifensatz:"Reifensatz eines Fahrzeugs",hallenlink:"Link für die Hallentafel",hallenplan:"Grundriss der Fahrzeughalle",meldelink:"Link zum Melden von Mängeln am Fahrzeug",technikcheck:"Fahrzeugcheck",fuhrparkplan:"Termin und Prüfpunkte des Fuhrparkchecks",fahrzeugmeldung:"Fahrzeugmeldung",einsatzwechsel:"Wechsel der Einsatzbereitschaft",meldungsergaenzung:"Ergänzung einer Fahrzeugmeldung",meldungsverknuepfung:"Fahrzeugmeldung am Check",meldungsverlauf:"Verlauf einer Fahrzeugmeldung",
 planung:"Schichtplanung",einheit:"Abschnitt oder Fahrzeug (Schichtplanung)",schicht:"Schicht",temp_helfer:"Temporärer Helfer (Schichtplanung)",zuordnung:"Einteilung in eine Schicht",veranstaltung:"Veranstaltung",veranstaltung_zugang:"Abruf-Zugang (Veranstaltungen)",
 mitglied:"Mitglied (Gemeinschaft)",vorhaben:"Event oder Projekt (Gemeinschaft)",aufgabe:"Aufgabe (Gemeinschaft)",zustaendig:"Zuständigkeit für eine Aufgabe (Gemeinschaft)",sperrzeit:"Sperrzeit (Vermietung)",anfrage:"Mietanfrage",vertragsdatei:"Unterschriebenes Dokument der Vermietung",vertragsvorlage:"Vorlage der Vermietung",vertragsdokument:"Dokument einer Vermietung",vertragsunterschrift:"Unterschrift in einem Dokument der Vermietung",
 gruppe:"Gruppe (Gerätewartung)",verwalter:"Verwalter einer Gruppe (Gerätewartung)",art:"Wartungsplan (Gerätewartung)",frist:"Frist einer Geräteart",pruefart:"Prüfung durch andere (Gerätewartung)",art_pruefart:"Prüfung in einem Wartungsplan",geraet_pruefart:"Abweichende Prüfung eines Geräts",geraet_schritt:"Abweichender Schritt eines Geräts",eintrag_schritt:"Erledigter Schritt einer Wartung",startfrist:"Erste Frist eines Geräts aus dem Lagerbuch",checkpunkt:"Schritt eines Wartungsplans",checkpunkt_pruefart:"Prüfart eines Checklistenpunkts",geraet:"Gerät (Gerätewartung)",eintrag:"Prüfung oder Wartung eines Geräts",mangel:"Mangel an einem Gerät",unterlage:"Unterlage an einem Gerät",inhalt:"Inhaltsliste einer Materialkiste",entnahme:"Entnahme aus einer Materialkiste",entnahme_position:"Teil einer Entnahme",
 bereiche:"Bereich (Wiki)",seiten:"Seite (Wiki)",revisionen:"Fassung einer Seite (Wiki)",seiten_dateien:"Datei an einer Seite (Wiki)",api_schluessel:"API-Schlüssel (Wiki)",gruppen:"Gruppe (Wiki)",gruppen_mitglieder:"Mitglied einer Gruppe (Wiki)",
 wahlen:"Wahl",wahl_kandidaten:"Kandidierende Person einer Wahl",wahl_codes:"Wahlcode",wahl_urne:"Stimme in der Urne (anonym)",wahl_stimmzettel:"Ausgezählter Stimmzettel (anonym)",wahl_ergebnis:"Wahlergebnis",umfragen:"Umfrage (Abstimmen)",umfrage_antworten:"Antwort auf eine Umfrage (anonym)",
 lagerort:"Lagerort (Verpflegungslager)",charge:"Charge (Verpflegungslager)",buchung:"Buchung (Verpflegungslager)",helfer_link:"Helfer-Link (Verpflegungslager)",
 lagemonitor_anzeige:"Anzeige des Lagemonitors",lagemonitor_zugang:"Zugang des Lagemonitors",helfer_zugang:"Zugang für Lifeline Hub (Helfer)",lagemonitor_meldung:"Meldung am Lagemonitor",lagemonitor_link:"Link für den Online-Lagemonitor",lagemonitor_kategorie:"Meldekategorie des Lagemonitors",lagemonitor_fahrzeug:"Fahrzeug auf der Karte des Lagemonitors",lagemonitor_kartenobjekt:"Objekt der Lagekarte",quellzuordnung:"Fahrzeugzuordnung (Stammdaten)",
};
export function objectLabel(type: string): string { return OBJECT_LABELS[type] ?? "Weiteres Objekt"; }
/** `sub` → heutiger Name aus dem Verzeichnis. Fehlt jemand (gelöscht, gesperrt, Ausfall), gilt der Name aus dem Eintrag. */
export type AuditNames = Record<string,string>;
/** Nur für die Liste: eine UUID schrumpft auf ihre ersten acht Zeichen, jeder Zusatz davor bleibt. Voll steht sie in den Details. */
export function shortActorId(id: string): string { return id.replace(/\b([0-9a-f]{8})(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, "$1"); }
/**
 * `label` darf bei `kind: "user"` selbst gewählt sein, also auch „System“ lauten. Deshalb gehören
 * Art und Kennung (`kindLabel`, `id`) immer daneben: Nur System und Anonym stehen ohne beides da.
 */
export function actorLabel(event: AuditEvent, names: AuditNames = {}): { label: string; kindLabel?: string; id?: string } {
 const actor=event.actor;
 if (!("id" in actor)) return { label:actor.kind === "system" ? "System" : "Anonym" };
 if (actor.kind === "access") return { label:"Gemeinsamer Zugang", kindLabel:"Zugang", id:actor.id };
 const current=Object.hasOwn(names,actor.id) ? names[actor.id] : undefined;
 return { label:current?.trim() || actor.name?.trim() || "Ohne Namen", kindLabel:"Person", id:actor.id };
}
// In der Suite-Zone (DRK-469), mit Zonenkürzel („MESZ"): ein Protokolleintrag muss eindeutig bleiben, auch rund um die Zeitumstellung.
const formatter = zeitFormat("de-DE", { year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23",timeZoneName:"short" });
export function auditTime(time: number): string { return formatter.format(time); }

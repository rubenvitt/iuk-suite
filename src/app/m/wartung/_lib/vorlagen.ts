/**
 * FERTIGE WARTUNGSPLÄNE (IDA-520). Aus einer Vorlage entsteht ein eigener Plan, der danach nichts mehr mit ihr zu tun
 * hat. Einen Speicher für eigene Vorlagen gibt es nicht: jeder eigene Plan lässt sich kopieren.
 *
 * Intervalle der Elektroprüfung nach DGUV Vorschrift 3 sind Richtwerte und im Plan änderbar. Kein `"use client"` (Falle 6).
 */
import type { Icons8Name } from "@/core/ikonen/katalog";
import type { Anlass } from "./fristen";
import type { Fremd } from "./pruefplan";

export interface VorlageSchritt { text: string; hinweis: string; monate: number | null; stunden: number | null; anlass: Anlass | null }
export interface VorlagePruefung { name: string; wer: Fremd; monate: number }
export interface Vorlage {
  id: string;
  bereich: string;
  name: string;
  ikone: Icons8Name;
  stundenPflicht: boolean;
  kiste: boolean;
  schritte: VorlageSchritt[];
  pruefungen: VorlagePruefung[];
}

type S = string | [text: string, hinweis: string];
const alle = (monate: number, ...l: S[]): VorlageSchritt[] =>
  l.map((s) => ({ text: typeof s === "string" ? s : s[0], hinweis: typeof s === "string" ? "" : s[1], monate, stunden: null, anlass: null }));

const DGUV: VorlagePruefung = { name: "Elektroprüfung (DGUV V3)", wer: "elektrofachkraft", monate: 12 };
const FACHFIRMA: VorlagePruefung = { name: "Wartung", wer: "fachfirma", monate: 12 };

const COMPUTER = [
  ...alle(3, ["Windows-Updates", "So lange suchen, bis nichts mehr ansteht. Danach neu starten."], "Fireboard aktualisieren", "LARDIS aktualisieren",
    ["Outlook-Anmeldung", "Outlook öffnen, neue Mails kommen an. Passwort abgelaufen: am GF-Rechner ein neues setzen."],
    ["Dateien aufräumen", "Downloads, Desktop und Papierkorb. Keine alten Einsatzdaten liegen lassen."]),
  ...alle(6, ["Internet und Drucker", "Eine Seite im Browser öffnen, eine Testseite drucken."],
    ["Akku und Netzteil", "Nur bei Laptops: ohne Netzteil starten, nach 30 Minuten den Ladestand ablesen."]),
  ...alle(12, ["Kabel und Lüftung", "Stecker fest, Lüftung frei von Staub."], ["Verschlüsselung", "Laufwerk verschlüsselt, Wiederherstellungsschlüssel abgelegt."],
    ["Konten und Zugänge", "Wer hat noch Zugriff? Alte Konten entfernen."], ["Windows-Version", "Bekommt noch Sicherheitsupdates."]),
];

/** Halbjahr und Jahr nach dem Wartungshandbuch der DJI Matrice 350 RTK (Basic 6 Monate, Standard 12 Monate). */
const UAV = [
  ...alle(3, ["Gehäuse und Arme", "Keine Risse oder Brüche, die Arme rasten fest ein."], ["Propeller", "Keine Risse, Kerben oder Verformungen."],
    ["Akkus", "Nicht beschädigt, nicht aufgebläht, Kontakte sauber."], ["Fernsteuerungen", "Gehäuse und Display ohne Schaden."],
    ["Kamera und Zubehör", "Ohne Schaden, montieren und kurz testen."], ["Updates", "Drohne, Akkus und Fernsteuerungen."], "Kontrollflug",
    ["Einpacken und laden", "Alles im Fahrzeug, Akkus laden."]),
  ...alle(6, ["Motoren und Schrauben", "Motoren drehen von Hand frei, nichts schleift. Schrauben an Motoren und Propellern fest."],
    ["Akkupflege", "Ladezyklen in der App ablesen. Voll geladen unterscheiden sich die Zellen um weniger als 0,1 V."],
    ["Sensoren", "Sichtsensoren reinigen. Kalibrieren, wenn die App es verlangt."]),
  ...alle(12, ["Propeller tauschen", "Nach einem Jahr oder 300 Flugstunden."], ["Herstellerwartung klären", "DJI empfiehlt sie alle 12 Monate oder 300 Flugstunden."],
    ["Versicherung und Kennzeichnung", "Haftpflicht gilt noch, Kennzeichnung an der Drohne ist lesbar."]),
];

const STROMERZEUGER = alle(6,
  ["Prüfstatus überprüfen", "Anhand der Prüfplakette oder des letzten Prüfberichts kontrollieren, ob die jährliche UVV- und Fachprüfung fristgerecht erfolgt ist. Den nächsten Prüftermin dokumentieren. Ist die Prüfung überfällig oder fehlt der Nachweis, die zuständige Stelle informieren."],
  ["Sichtprüfung", "Gehäuse, Rahmen, Griffe, Schutzabdeckungen, Bedienelemente und Steckdosen auf Schäden und festen Sitz prüfen. Auf Öl-, Kraftstoff- und gegebenenfalls Kühlmittelspuren am Gerät und darunter achten."],
  ["Zubehör", "Verlängerungsleitungen, Verteiler, Erdungsspieß mit Leitung, Abgasschlauch und Schlauch für den externen Tankbetrieb auf Vollständigkeit und Schäden prüfen. Prüfen, ob die Betriebsanleitung im vorgesehenen Fach liegt."],
  ["Ölstand", "Gerät waagerecht aufstellen. Ölstand bei abgestelltem Motor nach Betriebsanleitung prüfen. Bei zu niedrigem Ölstand freigegebenes Motoröl nachfüllen und den Mangel dokumentieren."],
  ["Kraftstoff", "Kraftstoffart und Füllstand prüfen. Der Tank muss mindestens zu drei Vierteln gefüllt sein. Der Reservekanister muss bis zur zulässigen Füllmarke gefüllt sein. Tank, Kanister, Verschlüsse und Kraftstoffleitungen auf Dichtheit prüfen."],
  ["Luftfilter und Kühlung", "Luftfilter nach Betriebsanleitung auf Verschmutzung, Schäden und festen Sitz prüfen. Kühlluftöffnungen freihalten. Bei Flüssigkeitskühlung den Kühlmittelstand am kalten Gerät prüfen."],
  ["Starterbatterie", "Falls vorhanden, Batterie auf festen Sitz und Schäden prüfen. Anschlüsse auf Korrosion kontrollieren. Ladezustand und Funktion der vorgesehenen Ladeeinrichtung prüfen."],
  ["Handstarter und Starterseil", "Falls vorhanden, Starterseil vor der Inbetriebnahme bei abgestelltem Motor langsam herausziehen. Auf Scheuerstellen, ausgefranste Fasern und Risse prüfen. Startergriff auf festen Sitz prüfen. Seil kontrolliert zurückführen. Es muss sich vollständig aufrollen."],
  ["Aufstellung und Schutzmaßnahme", "Gerät im Freien waagerecht und standsicher aufstellen. Abgase von Personen, Gebäudeöffnungen und Luftansaugungen wegführen. Schutzmaßnahme für die vorgesehene Betriebsart prüfen. Erdung oder Potenzialausgleich nach Betriebsanleitung herstellen, sofern erforderlich."],
  ["Start", "Gerät ohne angeschlossene Verbraucher nach Betriebsanleitung starten. Auf gleichmäßigen Motorlauf, Warnanzeigen, ungewöhnliche Geräusche und auffällige Abgase achten."],
  ["Not-Aus-Schalter", "Falls vorhanden, Not-Aus-Schalter bei laufendem Motor ohne angeschlossene Verbraucher betätigen. Der Motor muss sofort stoppen und der Schalter muss einrasten. Schalter nach Betriebsanleitung entriegeln und zurücksetzen. Das Gerät darf dabei nicht selbstständig wieder anlaufen. Anschließend den Motor erneut starten."],
  ["Warmlauf", "Motor nach dem Neustart 10 Minuten ohne Last warmlaufen lassen. Bei Geräten ohne Not-Aus-Schalter beginnt der Warmlauf nach dem ersten Start. Motorlauf und Betriebsanzeigen beobachten."],
  ["Beleuchtung", "Falls vorhanden, Geräte- und Arbeitsbeleuchtung während des Warmlaufs einschalten. Prüfen, ob alle Leuchten gleichmäßig und ohne Flackern leuchten."],
  ["Isolationsüberwachung", "Falls vorhanden, Prüftaste nach Betriebsanleitung betätigen. Prüfen, ob die vorgesehene Störmeldung und gegebenenfalls die Abschaltung erfolgen. Anschließend die Einrichtung nach Betriebsanleitung zurücksetzen."],
  ["Fehlerstromschutzschalter (FI/RCD)", "Falls vorhanden, die Prüftaste jedes vorgesehenen FI/RCD betätigen. Der jeweilige Schalter muss auslösen. Anschließend wieder einschalten."],
  ["Probelauf unter Last", "Geeignete Prüflasten anschließen und schrittweise zuschalten. Gerät mindestens 30 Minuten mit 60–80 % der zulässigen Dauerleistung betreiben. Bei Drehstrom die Last gleichmäßig auf die Phasen verteilen. Auf Warnmeldungen, ungewöhnliche Geräusche und auffällige Abgase achten."],
  ["Spannung und Frequenz", "Spannung und Frequenz unter Last ablesen und dokumentieren. Werte mit den zulässigen Herstellerangaben abgleichen. Bei Geräten mit 230/400 V und 50 Hz die Spannung der genutzten Ausgänge und die Frequenz prüfen. Auf Schwankungen achten."],
  ["Abschalten und Abkühlen", "Verbraucher schrittweise abschalten und vom Gerät trennen. Motor 10 Minuten ohne Last nachlaufen lassen. Gerät anschließend nach Betriebsanleitung abstellen und gegen unbeabsichtigtes Starten sichern."],
  ["Rückbau und Einsatzbereitschaft", "Gerät und Abgasteile vollständig abkühlen lassen. Zubehör abbauen, reinigen und sicher verstauen. Kraftstoffvorrat wiederherstellen. Betriebsstunden, Prüfergebnis, Mängel und Einsatzbereitschaft dokumentieren."],
);

const ZELTHEIZUNG = alle(6,
  ["Prüfstatus überprüfen", "Anhand der Prüfplakette oder des letzten Prüfberichts kontrollieren, ob die jährliche UVV- und Fachprüfung fristgerecht erfolgt ist. Den nächsten Prüftermin dokumentieren. Ist die Prüfung überfällig oder fehlt der Nachweis, die zuständige Stelle informieren."],
  ["Sichtprüfung", "Gehäuse, Griffe, Verschlüsse, Schutzgitter, Stecker und Anschlussleitung auf Schäden und festen Sitz prüfen. Auf Brennstoffspuren am Gerät und darunter achten."],
  ["Zubehör", "Warmluftschläuche, Verteiler, Abgasrohr, Raumthermostat mit Leitung, CO-Warner und Betriebsanleitung auf Vollständigkeit prüfen. Schläuche, Rohre und Verbindungen auf Risse, Verformungen und fehlende Befestigungen prüfen."],
  ["Brennstoff", "Füllstand von Tank und Reservekanister prüfen. Brennstoffart mit der Herstellerfreigabe abgleichen. Tank, Kanister, Verschlüsse und Brennstoffleitungen auf Dichtheit prüfen."],
  ["CO-Warner", "Gehäuse, Batteriestatus und Ablaufdatum prüfen. Testtaste nach Betriebsanleitung betätigen. Der Warner muss das vorgesehene Testsignal ausgeben. Für den Probelauf am vorgesehenen Überwachungsort aufstellen."],
  ["Aufstellung und Abgasführung", "Gerät im Freien standsicher aufstellen und die vorgeschriebenen Abstände einhalten. Abgasrohr sicher befestigen. Abgase von Zeltöffnungen und Luftansaugung wegführen."],
  ["Luftführung und Thermostat", "Ansaug- und Ausblasöffnungen freihalten. Warmluftschläuche und Verteiler sicher befestigen und knickfrei verlegen. Raumthermostat anschließen und den Fühler außerhalb des direkten Warmluftstroms platzieren."],
  ["Probelauf im Heizbetrieb", "Gerät nach Betriebsanleitung starten und mindestens 30 Minuten im Heizbetrieb laufen lassen. Prüfen, ob warme Luft an allen vorgesehenen Auslässen ankommt. Auf Störmeldungen, ungewöhnliche Geräusche, Rauch und Abgasgeruch achten."],
  ["Raumthermostat", "Solltemperatur unter die aktuelle Raumtemperatur stellen. Der Brenner muss abschalten. Solltemperatur wieder erhöhen und prüfen, ob der Brenner bei Wärmebedarf selbstständig startet."],
  ["Überhitzungsschutz", "Störanzeige und Zustand des Sicherheitstemperaturbegrenzers prüfen. Einen Funktionstest nur nach dem vorgesehenen Herstellerverfahren durchführen. Ist eine Fachprüfung erforderlich, deren Fälligkeit prüfen und den Status dokumentieren."],
  ["Abschalten und Nachkühlen", "Heizbetrieb am Geräteschalter beenden. Prüfen, ob das Gebläse zur Nachkühlung weiterläuft und selbstständig abschaltet. Erst danach die Stromversorgung trennen."],
  ["Rückbau und Einsatzbereitschaft", "Gerät und Abgasrohr vollständig abkühlen lassen. Zubehör abbauen, reinigen und trocken verstauen. Brennstoffvorrat wiederherstellen, Prüfergebnis und Mängel dokumentieren."],
);

export const BEREICHE = ["Computer und Software", "Technik ohne Computer", "Strom und Wärme", "Medizinprodukte", "Brandschutz und Sonstiges"] as const;
const [PC, TECHNIK, STROM, MEDIZIN, SONST] = BEREICHE;

const V = (id: string, bereich: string, name: string, ikone: Icons8Name, schritte: VorlageSchritt[], pruefungen: VorlagePruefung[] = [], rest: Partial<Vorlage> = {}): Vorlage =>
  ({ id, bereich, name, ikone, stundenPflicht: false, kiste: false, schritte, pruefungen, ...rest });

export const VORLAGEN: readonly Vorlage[] = [
  V("computer", PC, "Computer", "computer", COMPUTER, [DGUV]),
  V("tablet", PC, "Tablet und Telefon", "phone", [...alle(3, "System-Updates", "Apps aktualisieren", ["Akku und Ladekabel", "Keine Wölbung, lädt zuverlässig."]),
    ...alle(12, "Konten und Zugänge")]),
  V("drohne", PC, "UAV", "drone", UAV),
  V("server", TECHNIK, "Server", "server", [...alle(3, ["Läuft und ist erreichbar", "Startet ohne Fehlermeldung, die Rechner kommen darauf."],
    ["Updates", "System und Firmware, bis nichts mehr ansteht."]), ...alle(6, ["Netzteil und Kabel", "Stecker fest, Lüftung frei von Staub, Zubehör vollständig."]),
    ...alle(12, ["Sicherung", "Daten und Einstellungen sind gesichert, die Sicherung lässt sich öffnen."],
      ["Konten und Zugänge", "Wer hat noch Zugriff? Alte Konten entfernen."])], [DGUV]),
  V("netzwerk", TECHNIK, "Netzwerktechnik", "server", alle(12, ["Sichtprüfung", "Case, Verschlüsse, Griffe und Rackschrauben fest, Lüftung frei, Kabel ohne Knick."],
    ["Einschalten", "Alles startet, Lüfter laufen, keine Fehler-LED."], ["Im Controller online", "Alle Geräte sind adoptiert und online."],
    ["Firmware aktuell", "Ausstehende Updates im Controller einspielen."], ["Konfiguration gesichert", "Backup aus dem Controller exportieren und ablegen."],
    ["Port-Stichprobe", "Laptop an einen Port: bekommt eine Adresse, Gegenstelle oder Internet erreichbar."], "Inhalt vollständig"), [DGUV]),
  V("drucker", TECHNIK, "Drucker", "print", [...alle(3, "Testseite vom Einsatzrechner", "Papier und Toner"), ...alle(12, "Reinigen und Firmware")], [DGUV]),
  V("richtfunk", TECHNIK, "Richtfunk und WLAN", "walkie-talkie", alle(12, ["Sichtprüfung", "Gehäuse, Dichtungen und Buchsen ohne Schaden, Halterung vollständig."],
    ["Verbindungstest", "Richtfunk: Paar aufbauen, Signal ablesen. WLAN: sichtbar, Telefon verbindet."], ["Firmware aktuell", "Ausstehende Updates einspielen."],
    ["Zubehör vollständig", "PoE-Injektoren, Halterungen, Kabel."], ["Beschriftung", "Paar und Kiste beschriftet, Inventarnummern lesbar."])),
  V("stromerzeuger", STROM, "Stromerzeuger", "engine", STROMERZEUGER, [FACHFIRMA, DGUV], { stundenPflicht: true }),
  V("zeltheizung", STROM, "Zeltheizgebläse", "fire", ZELTHEIZUNG, [FACHFIRMA, DGUV]),
  V("powerstation", STROM, "Akkus und Powerstationen", "charging-battery", alle(3, "Sichtprüfung", "Ladestand", "Kurz unter Last", "Ladegerät und Kabel"), [DGUV]),
  // Fristen nach MPBetreibV 2025: Anlage 2 (MTK, Infrarotthermometer jährlich), § 12 mit Anlage 1 (STK, alle zwei Jahre).
  V("mtk", MEDIZIN, "Blutdruck und Fieberthermometer", "heart-pulse", [], [{ name: "Messtechnische Kontrolle (MTK)", wer: "fachfirma", monate: 24 }]),
  V("mtk-infrarot", MEDIZIN, "Ohr- und Infrarotthermometer", "heart-pulse", [], [{ name: "Messtechnische Kontrolle (MTK)", wer: "fachfirma", monate: 12 }]),
  V("stk", MEDIZIN, "Defibrillator und Beatmung", "heart-pulse", [], [{ name: "Sicherheitstechnische Kontrolle (STK)", wer: "fachfirma", monate: 24 }]),
  V("medizin-funktion", MEDIZIN, "Pulsoximeter, Absaugpumpe, Sauerstoff", "heart-pulse", alle(12, ["Sichtprüfung", "Gehäuse, Kabel und Schläuche ohne Schaden."],
    ["Funktion testen", "Einschalten, Akku oder Batterien, Anzeige und Leistung."], ["Herstellerwartung klären", "Fristen stehen in der Gebrauchsanweisung."])),
  V("feuerloescher", SONST, "Feuerlöscher", "fire", alle(12, ["Sichtprüfung", "Plombe, Druckanzeige, Schlauch, Prüfplakette."]),
    [{ name: "Prüfung nach DIN 14406-4", wer: "fachfirma", monate: 24 }]),
  V("trinkwasserschlauch", SONST, "Trinkwasserschläuche", "water", alle(6, "Sichtprüfung", "Desinfizieren", "Spülen", "Trocken verschließen")),
  V("materialkiste", SONST, "Materialkisten", "package", alle(3, "Durchzählen"), [], { kiste: true }),
];

import { envHostsFor } from "@/core/hosts";
import { adminGroupsFor, envAccessGroupsFor, hasAnyGroup } from "@/core/groups";
import { istHostMitPort } from "@/core/hostform"; import type { Icons8Name } from "@/core/ikonen/katalog";

/** Wie in `hosts.ts`: nur „String rein, String oder undefined raus" — bewusst nicht `NodeJS.ProcessEnv`. */
type EnvLike = Record<string, string | undefined>;

export type ShellVariant = "full" | "minimal" | "kiosk";
export type SwitcherGroupSource = "access" | "admin";

export interface ModuleDef {
  key: string;
  title: string;
  icon: Icons8Name; // Schlüssel des Icons8-Katalogs (`core/ikonen`)
  shell: ShellVariant;
  requiresAuth: boolean;
  /**
   * Zugang zum Modul überhaupt. Leer = jeder Eingeloggte darf.
   * Überschreibbar per `SUITE_ACCESS_GROUP_<KEY>`. Nicht direkt lesen, sondern
   * über `requiredGroupsFor()` — sonst greift die Env-Konfiguration an dieser
   * Stelle nicht (dieselbe Falle wie bei `prodHosts` unten).
   */
  requiredGroups: string[];
  /**
   * Wer das Modul **administrieren** darf — zusätzlich zum Suite-Admin, der
   * überall darf. Überschreibbar per `SUITE_ADMIN_GROUP_<KEY>`.
   * Nicht direkt lesen, sondern über `isModuleAdmin()` aus `core/groups`.
   */
  adminGroups: string[];
  /**
   * Fallback-Hosts, wenn `SUITE_HOST_<KEY>` nicht gesetzt ist. Nicht direkt
   * lesen — immer über `prodHostsFor()`, sonst greift die Env-Konfiguration an
   * dieser Stelle nicht (genau so entstand Post-Cutover-Befund 2, als der
   * App-Switcher an der Registry vorbei baute).
   */
  prodHosts: string[];
  showInSwitcher: boolean;
  /**
   * Welche Pocket-ID-Gruppen den Einstieg im App-Switcher sichtbar machen.
   *
   * Das ist absichtlich getrennt von `requiresAuth`: Module wie feedback,
   * files und lagerbuch haben anonyme Teilpfade und muessen fuer das Routing
   * `requiresAuth: false` behalten. Der Link im Switcher zeigt aber jeweils
   * auf ihren gruppengeschuetzten Einstieg. Die Quellen verweisen auf die
   * env-faehigen Access-/Admin-Listen statt Gruppennamen zu duplizieren.
   * `admin` meint dabei bewusst nur `adminGroupsFor`, nicht automatisch den
   * Suite-Admin: feedback, files und lagerbuch trennen Betrieb und Einsicht.
   * Leer bedeutet: kein Gruppenzwang fuer diesen App-Einstieg.
   */
  switcherGroupSources: SwitcherGroupSource[];
}

// Wegwerf-Module (alpha/beta/kioskdemo) beweisen den Keystone; portal ist das erste echte Modul.
export const MODULES: ModuleDef[] = [
  // portal: keine modul-eigene Admin-Gruppe — Admin ist hier der Suite-Admin
  // (ADMIN_GROUP). Das ist genau das bisherige Verhalten, nur nicht mehr im
  // Modul dupliziert.
  { key: "portal", title: "Portal", icon: "apps", shell: "full",
    requiresAuth: true, requiredGroups: [], adminGroups: [],
    prodHosts: ["iuk-ue.de"], showInSwitcher: true, switcherGroupSources: [] },
  // Anonym, weil der Generator ohne Login funktionieren muss (Offline-PWA im
  // Einsatz). Der Admin-Bereich schützt sich selbst über core/auth/guards —
  // requiresAuth: true wäre hier falsch und würde den anonymen Zugang nehmen.
  { key: "qr", title: "QR-Codes", icon: "qr-code", shell: "minimal",
    requiresAuth: false, requiredGroups: [], adminGroups: ["qr-admin"],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: [] },
  // feedback: gemischt wie qr — anonyme Teilnahme (/f/...) braucht keinen Login,
  // requiresAuth:false. Dadurch prüft canAccess() unten requiredGroups HIER
  // NIE (früher Ausstieg bei !requiresAuth) — die generische Middleware-Gate
  // (core/routing.ts + proxy.ts) gated die Verwaltung also nicht. Durchgesetzt
  // wird requiredGroups stattdessen in `_lib/requireFeedbackAccess.ts`
  // (Backstop-Guard, den beide Verwaltungs-Layouts rufen), zusammen mit der
  // Ownership-Guard (assertGroupAccess) auf den einzelnen Seiten.
  // adminGroups bleibt der Voll-Admin (alle Gruppen, via isFeedbackAdmin).
  //
  // DIE BEIDEN WERTE HIER SIND VORGABEN, KEINE FESTSCHREIBUNG: eine Instanz mit
  // anders benannten SSO-Gruppen setzt SUITE_ACCESS_GROUP_FEEDBACK (Zugang) und
  // SUITE_ADMIN_GROUP_FEEDBACK (Voll-Admin) in der .env. Beide Wege lesen über
  // requiredGroupsFor()/adminGroupsFor(), nicht diese Felder direkt.
  // `kummerkasten-leser` (IDA-314): die Vertrauenspersonen von „Ehrlich gesagt" betreten das Modul, sehen aber
  // ohne Zuordnung keine Gruppe — die Dienstabende bleiben bei `user_groups`/`fachgruppen` (`_lib/access.ts`).
  { key: "feedback", title: "Dienstabend", icon: "comment", shell: "full",
    requiresAuth: false, requiredGroups: ["feedback-nutzer", "feedback-admin", "kummerkasten-leser"],
    adminGroups: ["feedback-admin"], prodHosts: [], showInSwitcher: true,
    switcherGroupSources: ["access", "admin"] },
  // files: zwei Prod-Hosts in EINER Variable, die Reihenfolge trägt die Rolle
  // (Index 0 = Verwaltung/Shares, Index 1 = Inbox) — siehe _lib/hostRolle.ts.
  // requiresAuth MUSS false bleiben: sonst schickt die Middleware jeden anonymen
  // /s/<id>- und /u/<token>-Aufruf in den Login (routing.ts:71-73), und zwar
  // sofort beim Cutover. Dadurch liest canAccess() requiredGroups hier NIE
  // (früher Ausstieg bei !requiresAuth, registry.ts:133) — durchgesetzt wird der
  // Zugang modul-intern in _lib/access.ts.
  //
  // prodHosts: [] — vor dem Cutover hat das Modul keine Prod-Domain, dieselbe
  // Lage wie bei qr und feedback. In Dev/E2E kommen die Hosts aus SUITE_HOST_FILES.
  // icon: ein Schlüssel des Icons8-Katalogs (`core/ikonen/katalog.ts`), und
  // das ist TYPSEITIG erzwungen (`Icons8Name`). Bis 2026-09-30 war `icon` ein
  // freier String gegen eine Map in `core/shell/icons.ts`, und ein dort
  // fehlender Name fiel STILL auf das Portal-Zeichen zurück — „Dateien" war
  // dann vom „Portal" nicht zu unterscheiden, im Umschalter-Panel UND im
  // Portal-Raster jeder Suite-Seite. Heute ist ein unbekannter Name ein
  // typecheck-Fehler statt eines stillen Duplikats.
  //
  //
  //
  { key: "files", title: "Dateien", icon: "folder", shell: "full",
    requiresAuth: false, requiredGroups: [], adminGroups: ["files-admin"],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: ["access", "admin"] },
  // lagerbuch: EIN Host (lagerbuch.iuk-ue.de), aber die Domain steht ausschliesslich
  // in SUITE_HOST_LAGERBUCH — Betreiberauflage vom 03.08.2026 („zu 100 % konfigurierbar").
  // prodHosts bleibt deshalb leer, wie bei qr, feedback und files.
  //
  // requiresAuth MUSS false bleiben: /t/<code> ist der einzige Weg in die
  // Helfer-Sitzung und wird OHNE jede Sitzung aufgerufen, /g/<code> entscheidet
  // seine Rolle selbst, und das Gate auf / ist der Einstieg beider. Mit
  // requiresAuth: true schickt decideRoute (routing.ts:71-73) jeden anonymen
  // Aufruf in den Login — und zwar sofort beim Cutover, fuer jedes gedruckte
  // Etikett gleichzeitig.
  // Dadurch liest canAccess() requiredGroups hier NIE (frueher Ausstieg bei
  // !requiresAuth). Durchgesetzt wird der Verwaltungszugang
  // modul-intern in _lib/zugang.ts, der Host in _lib/host.ts.
  { key: "lagerbuch", title: "Lagerbuch", icon: "warehouse", shell: "full",
    requiresAuth: false, requiredGroups: [], adminGroups: ["lagerbuch-admin"],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: ["admin"] },
  // aufgaben: Aufgabenverteilung und Zeitplanung fuer BuFDis
  // (docs/superpowers/specs/2026-08-13-modul-aufgaben-design.md).
  //
  // requiresAuth: true — und das ist hier RICHTIG, obwohl qr, feedback, files
  // und lagerbuch daneben ausdruecklich das Gegenteil festschreiben. Deren
  // Begruendung ist jeweils ein ANONYMER TEILPFAD (/f/…, /s/…, /t/…, der
  // QR-Generator). Dieses Modul hat keinen: jede Ansicht setzt eine bekannte
  // Person voraus. Ein uebernommenes `false` wuerde den generischen
  // Middleware-Riegel abschalten und die Durchsetzung komplett ins Modul
  // verlagern, ohne dass dadurch irgendetwas moeglich wuerde.
  //
  // requiredGroups ist eine VORGABE, keine Festschreibung: eine Instanz mit
  // anders benannten SSO-Gruppen setzt SUITE_ACCESS_GROUP_AUFGABEN. Die Gruppe
  // MUSS in Pocket ID existieren, bevor das Modul produktiv erreichbar ist —
  // eine nicht existierende Gruppe hier sperrt jeden aus, den Betreiber
  // eingeschlossen. Lokal unkritisch: AUTH_DEV_LOGIN nimmt Gruppen als freies
  // Feld an.
  //
  // adminGroups traegt die KOORDINATIONSROLLE — seit dem Quellenwechsel vom
  // 2026-08-15 die ganze, nicht mehr nur die Personenverwaltung
  // (`_lib/zugang.ts`s `akteurFuer` → `canAdminModule("aufgaben")`, Entwurf
  // `docs/superpowers/specs/2026-08-15-aufgaben-koordination-aus-gruppe-design.md`,
  // Nachtrag zu Spec §4).
  //
  // DIE ZEILENROLLEN `bufdi`/`auftrag` BLEIBEN IN DER MODULTABELLE `personen`,
  // und die Begruendung aus Spec §4 traegt fuer sie unveraendert: BuFDis
  // rotieren jaehrlich (ein ganzer Jahrgang, jeden Sommer, von jemandem mit
  // Pocket-ID-Zugang zu pflegen), und am JWT haengt ein Verzugsfenster von bis
  // zu einer Stunde. Fuer die KOORDINATION traegt dieselbe Begruendung nicht:
  // sie wechselt selten, der Betreiber pflegt die Gruppe in Pocket ID ohnehin,
  // und ein zweites Register in der Modultabelle lief mit dem ersten
  // auseinander — was erst auffiel, wenn jemand nicht mehr hineinkam. Ohne
  // diesen Weg gaebe es auf einer frischen Produktivdatenbank ueberhaupt
  // niemanden, der die erste Person anlegen darf.
  //
  // ⚠️ EIN TIPPFEHLER IN SUITE_ADMIN_GROUP_AUFGABEN SPERRT DAMIT JEDE
  // KOORDINATION AUS, nicht nur `/personen`. Der Rueckweg ist die
  // Suite-Admin-Gruppe (`isModuleAdmin` laesst sie mit durch) — s. `.env.example`
  // und `docs/runbooks/aufgaben-inbetriebnahme.md`.
  //
  // showInSwitcher: true seit Aufgabe 16 — das Modul ist jetzt vollstaendig begehbar (alle Seiten
  // aus Spec §8 stehen, die Modulnavigation baut ihre Eintraege aus denselben Praedikaten, die die
  // Routen gaten). `src/app/m/aufgaben/registry.test.ts` haelt beide Stufen fest.
  //
  // icon: ein Schluessel des Icons8-Katalogs (`core/ikonen/katalog.ts`),
  // typseitig erzwungen — ein unbekannter Name ist ein typecheck-Fehler, kein
  // stiller Rueckfall auf das Portal-Zeichen.
  //
  { key: "aufgaben", title: "Aufgaben", icon: "task", shell: "full",
    requiresAuth: true, requiredGroups: ["aufgaben-nutzer"],
    adminGroups: ["aufgaben-admin"], prodHosts: [],
    showInSwitcher: true, switcherGroupSources: ["access"] },
  // radio: EIN Prod-Host (radio.iuk-ue.de), und er steht AUSSCHLIESSLICH in
  // SUITE_HOST_RADIO — dieselbe Auflage wie bei lagerbuch (registry.ts:106-108).
  // prodHosts bleibt deshalb leer, wie bei qr, feedback, files und lagerbuch.
  //
  // requiresAuth MUSS false bleiben: /t/<code> ist der Weg, den ein gescannter
  // QR-Code nimmt, und das Gate auf / ist der Einstieg der anonymen Ausleihe.
  // Mit requiresAuth: true schickte decideRoute (routing.ts:71-73) JEDEN anonymen
  // Aufruf in den Login — und zwar sofort beim Umschwenk des Routers, ohne
  // Parallelfenster.
  // Dadurch liest canAccess() requiredGroups hier NIE (frueher Ausstieg,
  // registry.ts:260), und /m/radio/admin/... erbt KEIN Middleware-Gating.
  // Durchgesetzt wird der Verwaltungszugang modulintern in _lib/zugang.ts, der
  // Host in _lib/host.ts.
  //
  // switcherGroupSources: [] und NICHT ["admin"] wie lagerbuch — die Kachel im
  // App-Umschalter IST der zweite Zugangsweg zur Ausleihe (Betreiberentscheidung
  // 5), auch fuer Personen ohne Verwaltungsgruppe. Ein ["admin"] hier verbaute
  // genau diesen Weg (visibleSwitcherModules, registry.ts:271-279).
  //
  // adminGroups ist eine VORGABE, keine feste Zuweisung — SUITE_ADMIN_GROUP_RADIO
  // ueberschreibt sie (adminGroupsFor, core/groups.ts:102-109). "radio-admin"
  // ist der Vorschlag aus Spec:766; der tatsaechliche Gruppenname in Pocket ID ist
  // offen (⬜ E1, .env.example:74-75) und faellig vor Cut 26.
  { key: "radio", title: "Funkgeräte", icon: "walkie-talkie", shell: "full",
    requiresAuth: false, requiredGroups: [], adminGroups: ["radio-admin"],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: [] },
  // uav: Teilnehmer melden sich mit einem Dauer-Code an (kein SSO) → requiresAuth:false.
  // Die Verwaltung gated `_lib/requireUavAdmin.ts` (Layout UND jeder Handler unter api/admin/).
  // Vorgabe uav-admin (Betreiber, 28.08.2026); Instanzwert über SUITE_ADMIN_GROUP_UAV.
  { key: "uav", title: "Drohnentraining", icon: "drone", shell: "minimal",
    requiresAuth: false, requiredGroups: [], adminGroups: ["uav-admin"],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: ["admin"] },
  // einsatzbuch: Einsatzbuch v2 (docs/superpowers/specs/2026-09-24-einsatzbuch-v2-design.md).
  // requiresAuth: false wie radio und uav — die Geräte-Schnittstellen der Desktop-App tragen
  // eigene Tokens (Stufe 5). Den Seitenzugang setzt `_lib/zugang.ts` durch, und zwar NUR über
  // die Zugangsgruppe, nicht über den Suite-Admin: hier liegt die Freigabe der Einsatz-Schlüssel.
  // Den Host hält `_lib/host.ts`. Im Umschalter nur für die Zugangsgruppe
  // (`switcherGroupSources: ["access"]`).
  { key: "einsatzbuch", title: "Einsatztagebuch", icon: "book", shell: "full",
    requiresAuth: false, requiredGroups: ["einsatzbuch-nutzer"], adminGroups: [],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: ["access"] },
  // kommplan: Kommunikationspläne (Spec 2026-09-30). requiresAuth:false für die Token-Ansicht (Phase 5); Zugang und Host in _lib/.
  { key: "kommplan", title: "Kommunikationspläne", icon: "genealogy", shell: "full",
    requiresAuth: false, requiredGroups: ["kommplan-nutzer"], adminGroups: ["kommplan-admin"],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: ["access", "admin"] },
  // helfer: aus HiOrg-Server importierte Helfer, bereitgestellt fürs Einsatzbuch (IDA-249). requiresAuth:
  // true — kein anonymer Teilpfad, also riegelt schon die Middleware. Zugang NUR über die eigene Gruppe:
  // wer die Suite administriert, sieht deshalb noch keine Personaldaten (`_lib/zugang.ts`). Importieren,
  // freigeben und löschen dürfen nur die Modul-Admins, die zusätzlich die Zugangsgruppe tragen.
  { key: "helfer", title: "Helfer", icon: "people", shell: "full",
    requiresAuth: true, requiredGroups: ["helfer-nutzer"], adminGroups: ["helfer-admin"],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: ["access"] },
  // fahrzeuge: die Fahrzeuge als Stammdaten der Suite (IDA-254). Keine Personaldaten, deshalb öffnet auch die
  // Admin-Gruppe allein das Modul; anlegen und ändern nur Modul-Admins (`_lib/zugang.ts`).
  { key: "fahrzeuge", title: "Fahrzeuge", icon: "truck", shell: "full",
    requiresAuth: true, requiredGroups: ["fahrzeuge-nutzer", "fahrzeuge-admin"], adminGroups: ["fahrzeuge-admin"],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: ["access"] },
  // schichtplan: Schichtplanung im Voraus für Veranstaltungen und große Lagen (IDA-313). Personaldaten
  // (Namen aus dem Helfer-Modul, temporäre Helfer mit Telefon), deshalb Zugang nur über die eigenen
  // Gruppen; planen dürfen alle mit Zugang, eine Planung löschen nur Modul-Admins (`_lib/zugang.ts`).
  { key: "schichtplan", title: "Schichtplanung", icon: "calendar", shell: "full",
    requiresAuth: true, requiredGroups: ["schichtplan-nutzer", "schichtplan-admin"], adminGroups: ["schichtplan-admin"],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: ["access"] },
  // veranstaltungen: geplante Dienste wie Sanitätsdienste, Betreuungen und Übungen (IDA-415). Die
  // Schichtplanung hängt eine Planung an eine Veranstaltung. Keine Personaldaten, aber Absprachen mit
  // Veranstaltern; deshalb eigene Gruppen. Pflegen dürfen alle mit Zugang, löschen nur Modul-Admins.
  { key: "veranstaltungen", title: "Veranstaltungen", icon: "megaphone", shell: "full",
    requiresAuth: true, requiredGroups: ["veranstaltungen-nutzer", "veranstaltungen-admin"], adminGroups: ["veranstaltungen-admin"],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: ["access"] },
  // abstimmen: geheime Wahlen und Umfragen. requiresAuth: false, weil die Teilnahme ohne Anmeldung geht:
  // Stimmzettel (`/w`, Code im Fragment), Umfrage (`/u/…`), Beamer (`/beamer/…`) und öffentliches Ergebnis (`/ergebnis/…`) —
  // das Geheimnis im Pfad bzw. der Code ist dort der Zugang (Vorbild feedback). Die Verwaltung riegelt
  // `_lib/zugang.ts` über die Gruppen; die Middleware gatet sie hier nicht.
  { key: "abstimmen", title: "Abstimmen", icon: "checked-checkbox", shell: "full",
    requiresAuth: false, requiredGroups: ["abstimmen-nutzer", "abstimmen-admin"], adminGroups: ["abstimmen-admin"],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: ["access", "admin"] },
  // gemeinschaft: die Helfergruppe „Gemeinschaft“ (IDA-320) mit Events, Projekten, Aufgaben und der Vermietung der
  // Bar (IDA-315). requiresAuth: false, weil drei Teile ohne Anmeldung gehen: Bar anfragen (`/bar`), Statusseite
  // einer Anfrage (`/status/<code>`) und der persönliche Link eines Mitglieds (`/mein/<link>`) — Mitglieder haben
  // bewusst kein Konto. Die Leitung riegelt `_lib/zugang.ts` über die Admin-Gruppe (der Suite-Admin zählt mit).
  { key: "gemeinschaft", title: "Gemeinschaft", icon: "meeting", shell: "full",
    requiresAuth: false, requiredGroups: [], adminGroups: ["gemeinschaft-admin"],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: ["admin"] },
  // unterkunft: Rechner für Unterkunft und Zelte von Betroffenen (IDA-322), vorübergehend neben Lifeline Hub
  // (dort LLH-1520). Rechnet nur im Browser, ohne Datenbank und ohne Endpunkt, liest und schreibt keine
  // Einsatzdaten — deshalb jeder Angemeldete, keine eigene Gruppe.
  { key: "unterkunft", title: "Unterkunftsrechner", icon: "tent", shell: "full",
    requiresAuth: true, requiredGroups: [], adminGroups: [],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: [] },
  // wartung: Gerätewartung (IDA-312, IDA-337) — Geräte mehrerer Gruppen mit Prüf- und Wartungsfristen.
  // requiresAuth: false, weil jeder mit dem QR-Code am Gerät einen Mangel melden darf, auch ohne Anmeldung
  // (`/g/<id>`, `/g/<id>/mangel`). Alles andere riegelt `_lib/zugang.ts` (Login, `requiredGroups`); wer welche
  // Gruppe verwaltet, ordnet der Admin im Modul zu.
  { key: "wartung", title: "Gerätewartung", icon: "engine", shell: "full",
    requiresAuth: false, requiredGroups: ["wartung-nutzer", "wartung-admin"], adminGroups: ["wartung-admin"],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: ["access"] },
  // verpflegung: Verpflegungslager (IDA-316, POC IDA-311) — Lebensmittel mit tagesgenauem MHD. requiresAuth: false,
  // weil Helferinnen und Helfer am Telefon per Helfer-Link ohne Anmeldung buchen (`/t/<code>`, wie im Lagerbuch).
  // Alles andere riegelt `_lib/zugang.ts` (Login, `requiredGroups`, Admin für Lagerorte und Helfer-Links).
  { key: "verpflegung", title: "Verpflegungslager", icon: "cutlery", shell: "full",
    requiresAuth: false, requiredGroups: ["verpflegung-nutzer", "verpflegung-admin"], adminGroups: ["verpflegung-admin"],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: ["access"] },
  // lagemonitor: Verwaltung des Lagemonitors im FüKw (LGM-5). requiresAuth: false, weil der Lagemonitor
  // seine Einstellungen mit eigenem Schlüssel unter `api/konfiguration` abholt; die Seiten riegelt
  // `_lib/zugang.ts` über die Admin-Gruppe (der Suite-Admin zählt mit).
  { key: "lagemonitor", title: "Lagemonitor", icon: "monitor", shell: "full",
    requiresAuth: false, requiredGroups: [], adminGroups: ["lagemonitor-admin"],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: ["admin"] },
  // wiki (WIKI-5): Nachschlagewerk der Bereitschaft, löst BookStack ab. requiresAuth: false, weil ein Bereich per
  // Freigabelink ohne Anmeldung lesbar ist (`/o/<token>`, das Geheimnis im Pfad ist der Zugang). Alles andere riegelt
  // `_lib/zugang.ts` (Login, `requiredGroups`, Rechte je Bereich); die HTTP-API trägt eigene Schlüssel (`wk_…`).
  { key: "wiki", title: "Wiki", icon: "open-book", shell: "full",
    requiresAuth: false, requiredGroups: ["wiki-nutzer"], adminGroups: ["wiki-admin"],
    prodHosts: ["wiki.iuk-ue.de"], showInSwitcher: true, switcherGroupSources: ["access", "admin"] },
  // mcp (IDA-367): der MCP-Server der Suite, ein Endpunkt für alle Module (`m/mcp`, Werkzeuge je Modul unter
  // `<modul>/_mcp`). Keine Seiten, kein Login-Umweg: angemeldet wird per Bearer-Token von Pocket ID, und jedes
  // Werkzeug prüft die Rechte seines Moduls selbst. Deshalb `requiresAuth: false` und nicht im Umschalter.
  // Der Host steht nur in `SUITE_HOST_MCP` (Vorschlag `mcp.iuk-ue.de`).
  { key: "mcp", title: "MCP-Server", icon: "link", shell: "minimal",
    requiresAuth: false, requiredGroups: [], adminGroups: [],
    prodHosts: [], showInSwitcher: false, switcherGroupSources: [] },
  { key: "alpha", title: "Alpha", icon: "square", shell: "full",
    requiresAuth: true, requiredGroups: ["alpha-users"], adminGroups: [],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: ["access"] },
  // gamma: authentifiziertes Voll-Shell-Modul ohne Gruppenzwang — SSO-Cross-Ziel im Keystone-E2E.
  { key: "gamma", title: "Gamma", icon: "chevron-up", shell: "full",
    requiresAuth: true, requiredGroups: [], adminGroups: [],
    prodHosts: [], showInSwitcher: true, switcherGroupSources: [] },
  { key: "beta", title: "Beta", icon: "globe", shell: "minimal",
    requiresAuth: false, requiredGroups: [], adminGroups: [],
    prodHosts: [], showInSwitcher: false, switcherGroupSources: [] },
  { key: "kioskdemo", title: "Kiosk Demo", icon: "monitor", shell: "kiosk",
    requiresAuth: false, requiredGroups: [], adminGroups: [],
    prodHosts: [], showInSwitcher: false, switcherGroupSources: [] },
];

const BY_KEY = new Map(MODULES.map((m) => [m.key, m]));

export function getModule(key: string): ModuleDef {
  const m = BY_KEY.get(key);
  if (!m) throw new Error(`Unknown module: ${key}`);
  return m;
}

/** Wie getModule, wirft aber nicht — für Keys aus ungeprüftem Input (z. B. URL-Segmenten). */
export function findModule(key: string): ModuleDef | null {
  return BY_KEY.get(key) ?? null;
}

/**
 * Die geltenden Prod-Hosts eines Moduls: `SUITE_HOST_<KEY>` gewinnt, sonst der
 * Fallback aus der Registry. Eine leer gesetzte Variable heißt bewusst „keine
 * Prod-Hosts" — damit lässt sich ein Cutover ohne Rebuild zurücknehmen.
 */
export function prodHostsFor(mod: ModuleDef, env: EnvLike = process.env): string[] {
  return envHostsFor(mod.key, env) ?? mod.prodHosts;
}

/**
 * Die geltenden Zugangsgruppen eines Moduls: `SUITE_ACCESS_GROUP_<KEY>` gewinnt,
 * sonst der Registry-Wert. Anders als bei `prodHostsFor` ist eine LEER gesetzte
 * Variable KEINE Aussage, sondern wirkungslos — die Begründung steht an
 * `envAccessGroupsFor` in `core/groups` (kurz: bei `requiresAuth: true` wäre die
 * leere Liste eine stille Öffnung für alle Eingeloggten).
 *
 * Jeder Weg, der über den Modulzugang entscheidet, muss durch DIESE Funktion —
 * `canAccess()` unten und die modul-eigenen Guards (`requireFeedbackAccess`).
 */
export function requiredGroupsFor(mod: ModuleDef, env: EnvLike = process.env): string[] {
  return envAccessGroupsFor(mod.key, env) ?? mod.requiredGroups;
}

export function moduleForHost(host: string, env: EnvLike = process.env): ModuleDef | null {
  if (!istHostMitPort(host)) return null; const h = host.split(":")[0].toLowerCase();
  for (const m of MODULES) {
    if (h === `${m.key}.localtest.me`) return m;
    if (prodHostsFor(m, env).some((p) => p.toLowerCase() === h)) return m;
  }
  return null;
}

export function canAccess(
  mod: ModuleDef,
  groups: string[] | null,
  env: EnvLike = process.env,
): boolean {
  if (!mod.requiresAuth) return true;
  if (groups === null) return false;
  const erlaubt = requiredGroupsFor(mod, env);
  if (erlaubt.length === 0) return true;
  return erlaubt.some((g) => groups.includes(g));
}

export function visibleSwitcherModules(
  groups: string[] | null,
  env: EnvLike = process.env,
): ModuleDef[] {
  return MODULES.filter((mod) => {
    if (!mod.showInSwitcher || !canAccess(mod, groups, env)) return false;
    if (mod.switcherGroupSources.length === 0) return true;

    const required = mod.switcherGroupSources.flatMap((source) =>
      source === "access" ? requiredGroupsFor(mod, env) : adminGroupsFor(mod, env),
    );
    return hasAnyGroup(groups, required);
  });
}

/**
 * DER ZWEITE EINSTIEG EINES MODULS: seine Verwaltung als eigene Kachel im Portal und im
 * App-Umschalter (DRK-495). Die Modulkachel zeigt auf die Wurzel des Moduls — bei `radio`
 * ist das die anonyme Ausleihe, und die Verwaltung lag nur hinter „Zur Verwaltung“.
 *
 * SICHTBAR NUR FÜR DIE, DIE DIE VERWALTUNG AUCH ÖFFNEN DÜRFEN — sonst führte die Kachel in
 * ein 404. Maßgeblich sind `adminGroupsFor` und, wo das Modul eine zweite Stufe kennt, die
 * Gruppe aus `weitereGruppeEnv`. Deren Lesart ist die des Moduls (bei `radio`
 * `updaterGruppe()` in `_lib/zugang.ts`): EIN getrimmter Name, leer heißt „keine Gruppe“,
 * kein Komma-Split. Wer dort die Lesart ändert, ändert sie hier mit.
 *
 * AM DATEIENDE und nicht als Feld von `ModuleDef`: gut zwanzig Zeilenanker aus den Modulen
 * zeigen in diese Datei, und ein Feld im Interface verschöbe sie alle (Vorbild: die
 * Algorithmus-Schritte am Ende von `core/theme/theme.ts`).
 */
export interface VerwaltungsEinstieg {
  modul: string;
  titel: string;
  /** Pfad auf dem Host des Moduls, mit führendem Schrägstrich. */
  pfad: string;
  /** Name einer Umgebungsvariable mit EINER weiteren Gruppe, die die Verwaltung öffnet. */
  weitereGruppeEnv?: string;
}

export const VERWALTUNGSEINSTIEGE: readonly VerwaltungsEinstieg[] = [
  { modul: "radio", titel: "Funkgeräte-Verwaltung", pfad: "/admin",
    weitereGruppeEnv: "SUITE_UPDATER_GROUP_RADIO" },
];

/** Die Gruppen, die den Verwaltungseinstieg eines Moduls sehen. */
export function verwaltungsGruppenFor(
  einstieg: VerwaltungsEinstieg,
  env: EnvLike = process.env,
): string[] {
  const gruppen = adminGroupsFor(getModule(einstieg.modul), env);
  const weitere = einstieg.weitereGruppeEnv ? env[einstieg.weitereGruppeEnv]?.trim() : undefined;
  return weitere ? [...gruppen, weitere] : gruppen;
}

/**
 * VERTRAULICHE ANSICHTEN: Pfade (INTERNE Form `/m/<key>/…`), deren Antworten `no-store`, `noindex` und
 * `no-referrer` tragen (`antwortKoepfeFuer` in `core/routing`, gesetzt vom Proxy). Zuerst die Token-Ansicht
 * der Kommunikationspläne; seit dem Modul helfer (IDA-249) das ganze Modul, weil jede seiner Seiten
 * Personaldaten zeigt. Am Dateiende aus demselben Grund wie `VERWALTUNGSEINSTIEGE`.
 */
export const VERTRAULICHE_ANSICHTEN: readonly { modul: string; muster: RegExp }[] = [
  { modul: "kommplan", muster: /^\/m\/kommplan\/t\/[^/]/ },
  { modul: "helfer", muster: /^\/m\/helfer(\/|$)/ },
  // gemeinschaft: persönlicher Link eines Mitglieds und Statusseite einer Bar-Anfrage — der Code im Pfad ist der Zugang.
  { modul: "gemeinschaft", muster: /^\/m\/gemeinschaft\/(mein|status)\/[^/]/ },
  // feedback (IDA-314): Einwurf und Abholen von „Ehrlich gesagt" — das Secret steht im Pfad, die Antwort hinter dem Code.
  { modul: "feedback", muster: /^\/m\/feedback\/k(\/|$)/ },
  // feedback, Live-Quiz: Beitrittscode (Handy) bzw. Moderations-Secret (Beamer) im Pfad — no-store, noindex, no-referrer.
  { modul: "feedback", muster: /^\/m\/feedback\/(q|beamer)\/[^/]/ },
  // abstimmen: Stimmzettel (`/w` selbst, der Code steht im Fragment), Umfrage, Beamer, Ergebnis (Geheimnis im Pfad).
  { modul: "abstimmen", muster: /^\/m\/abstimmen\/(w|u|beamer|ergebnis)(\/|$)/ },
  // fahrzeuge (IDA-409): Hallentafel ohne Anmeldung, der Schlüssel steht in der Abfrage (`?k=`).
  { modul: "fahrzeuge", muster: /^\/m\/fahrzeuge\/hallentafel\/?$/ },
  // fahrzeuge (IDA-490): technischer Check am Fahrzeug, Übergang aus dem Lagerbuch und Fotos — Sitzung ohne Konto.
  { modul: "fahrzeuge", muster: /^\/m\/fahrzeuge\/technik(\/(uebergang|senden|sperren|foto|abmelden))?\/?$/ },
  // fahrzeuge (IDA-490): Mangel melden ohne Anmeldung, der Schlüssel des Meldelinks steht in der Abfrage (`?k=`).
  { modul: "fahrzeuge", muster: /^\/m\/fahrzeuge\/melden(\/senden)?\/?$/ },
  // wiki: Leseansicht über den Freigabelink eines Bereichs (`/o/<token>…`), das Geheimnis steht im Pfad.
  { modul: "wiki", muster: /^\/m\/wiki\/o\/[^/]/ },
];

/**
 * STRÖME UNTER DEN VERTRAULICHEN ANSICHTEN (Server-Sent Events): ihr `cache-control` ist
 * `no-store, no-transform`. Der Proxy überschreibt den Kopf des Route Handlers; ohne
 * `no-transform` dürfte ein Zwischenhändler den Strom puffern oder komprimieren, und Ereignisse
 * kämen gebündelt oder gar nicht an. Nur Pfade, die auch in `VERTRAULICHE_ANSICHTEN` stehen.
 */
export const VERTRAULICHE_STROEME: readonly RegExp[] = [/^\/m\/feedback\/(q|beamer)\/[^/]+\/strom\/?$/];

/**
 * DIE FACHLICHEN BEREICHE DER APPS (IDA-338): nach ihnen ordnet „Alle Apps & Dienste“ die Apps,
 * sobald jemand so viele Einträge sieht, dass die flache Liste nicht mehr trägt
 * (`VIELE_EINTRAEGE_AB` in `core/shell/launcherAuswahl.ts`). Die Reihenfolge der Bereiche ist die
 * Reihenfolge auf dem Schirm; ein Modul ohne Eintrag landet unter `BEREICH_WEITERE_APPS`.
 * Am Dateiende aus demselben Grund wie `VERWALTUNGSEINSTIEGE`.
 */
export const APP_BEREICHE: readonly { titel: string; module: readonly string[] }[] = [
  { titel: "Einsatz & Lage", module: ["einsatzbuch", "lagemonitor", "kommplan", "radio", "uav"] },
  { titel: "Material & Technik", module: ["lagerbuch", "verpflegung", "fahrzeuge", "wartung", "qr", "unterkunft"] },
  { titel: "Menschen & Planung", module: ["helfer", "veranstaltungen", "schichtplan", "aufgaben", "gemeinschaft", "abstimmen"] },
  { titel: "Austausch", module: ["portal", "wiki", "files", "feedback"] },
];

export const BEREICH_WEITERE_APPS = "Weitere Apps";

export function bereichFuer(modulKey: string): string {
  return APP_BEREICHE.find((b) => b.module.includes(modulKey))?.titel ?? BEREICH_WEITERE_APPS;
}

/**
 * EINSTIEGSHOSTS (IDA-340): ein eigener Host, der nur EINEN Pfadraum eines Moduls bedient. Jeder Pfad
 * auf diesem Host geht nach `/m/<modul><praefix>…`; `ehrlich.…/` ist der Einwurf von „Ehrlich gesagt“,
 * `ehrlich.…/abholen` das Abholen. Der Host steht in `env` (NICHT unter `SUITE_HOST_`, dort meldet
 * `validateHostConfig` jeden Namen ohne Modul), lokal und im e2e gilt `devHost`.
 * Gating wie beim Modulhost (`decideRoute`). Am Dateiende aus demselben Grund wie `VERWALTUNGSEINSTIEGE`.
 */
export interface Einstiegshost {
  modul: string;
  env: string;
  devHost: string;
  /** Interner Pfadraum unter `/m/<modul>`, mit führendem Schrägstrich, ohne Schrägstrich am Ende. */
  praefix: string;
}

export const EINSTIEGSHOSTS: readonly Einstiegshost[] = [
  { modul: "feedback", env: "SUITE_EINSTIEG_HOST_EHRLICH", devHost: "ehrlich-gesagt.localtest.me", praefix: "/k" },
];

/** Der geltende Host eines Einstiegs: die Variable (getrimmt, klein), sonst keiner. */
export function einstiegsHostAusEnv(e: Einstiegshost, env: EnvLike = process.env): string | null {
  const roh = env[e.env]?.trim().toLowerCase();
  return roh ? roh : null;
}

export function einstiegFuerHost(host: string, env: EnvLike = process.env): Einstiegshost | null {
  const h = host.split(":")[0].toLowerCase();
  if (h === "") return null;
  return EINSTIEGSHOSTS.find((e) => h === e.devHost || h === einstiegsHostAusEnv(e, env)) ?? null;
}

/** Boot-Prüfung der Einstiegshosts (`assertHostConfig`): reiner Hostname, kein Modulhost. */
export function einstiegsHostFehler(env: EnvLike = process.env): string[] {
  const fehler: string[] = [];
  for (const e of EINSTIEGSHOSTS) {
    const host = einstiegsHostAusEnv(e, env);
    if (host === null) continue;
    if (host.includes("/") || host.includes(":")) {
      fehler.push(`${e.env}: "${host}" muss ein reiner Hostname sein — ohne Protokoll und ohne Port.`);
      continue;
    }
    const belegt = MODULES.find((m) => prodHostsFor(m, env).includes(host));
    if (belegt) fehler.push(`${e.env}: "${host}" ist schon Host des Moduls ${belegt.key}.`);
  }
  return fehler;
}

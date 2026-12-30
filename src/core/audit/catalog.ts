import type { AuditModule } from "./types";
/**
 * Explicit inventory. Adding a schema table requires a coverage decision here and a migration.
 * `unauditedColumns` lets an audited table's UPDATE trigger leave a reasoned set of touch-only
 * columns (e.g. a last-contact timestamp) out of its WHEN predicate; `catalog.test.ts` still checks
 * every other persisted column is covered, and that every named column actually exists.
 */
export type AuditTableDecision =
  | { mode: "audited" | "anonymous"; primaryKey: readonly string[]; unauditedColumns?: { columns: readonly string[]; reason: string } }
  | { mode: "excluded"; reason: string };
export const AUDIT_TABLES = {
  "portal": {
    "launcher_vorlieben": {
      "mode": "excluded",
      "reason": "Persönliche Bedienvorliebe (Angeheftet, Zuletzt im Launcher); ändert sich bei jedem Modulwechsel."
    },
    "faelligkeiten_abos": {
      "mode": "audited",
      "primaryKey": [
        "person_id"
      ],
      "unauditedColumns": {
        "columns": [
          "gruppen",
          "gesendete_woche"
        ],
        "reason": "Gruppenstand beim Seitenbesuch und die vom wöchentlichen Takt vermerkte Woche; Einrichten, Auswahl, Themenwechsel und Beenden sind auditiert."
      }
    },
    "services": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "portal_einstellungen": {
      "mode": "audited",
      "primaryKey": [
        "schluessel"
      ]
    }
  },
  "qr": {
    "presets": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    }
  },
  "feedback": {
    "evenings": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "groups": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "responses": {
      "mode": "anonymous",
      "primaryKey": [
        "id"
      ]
    },
    "surveys": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "user_groups": {
      "mode": "audited",
      "primaryKey": [
        "user_id",
        "group_id"
      ]
    },
    "known_users": {
      "mode": "excluded",
      "reason": "Anzeigenamen-Cache bei Seitenaufrufen; Rechte stehen in user_groups."
    },
    "ehrlich_kasten": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "ehrlich_mitteilungen": {
      "mode": "anonymous",
      "primaryKey": [
        "id"
      ]
    },
    "ehrlich_nachrichten": {
      "mode": "anonymous",
      "primaryKey": [
        "id"
      ]
    },
    "ehrlich_notizen": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "quizze": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "quiz_runden": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ],
      "unauditedColumns": {
        "columns": [
          "schritt",
          "schritt_seit",
          "hoechster_schritt",
          "hoechster_seit"
        ],
        "reason": "Jeder Klick des Beamers schaltet den Schritt (samt weitestem Schritt); Anlegen und Beenden werden auditiert."
      }
    },
    "quiz_teilnahmen": {
      "mode": "excluded",
      "reason": "Live-Spieldaten anonymer Teilnehmender, Hunderte Zeilen je Abend; ein Audit-Eintrag je Antwort brächte Zeitstempel je Person ins Protokoll."
    },
    "quiz_antworten": {
      "mode": "excluded",
      "reason": "Live-Spieldaten anonymer Teilnehmender, Hunderte Zeilen je Abend; ein Audit-Eintrag je Antwort brächte Zeitstempel je Person ins Protokoll."
    }
  },
  "files": {
    "aufraeum_laeufe": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "download_logs": {
      "mode": "excluded",
      "reason": "Fachliches Download-Protokoll; bereitgestellte Downloads werden explizit protokolliert."
    },
    "inbox_files": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "share_files": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "shares": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "zugangslinks": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    }
  },
  "lagerbuch": {
    "artikel": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "ausgeblendete_kategorien": {
      "mode": "excluded",
      "reason": "Persönliche Ansichtseinstellung der Artikelliste je Konto; keine Bestands- oder Stammdatenänderung."
    },
    "buchungen": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "bz_geraete": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "bz_kontrollen": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "chargen": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "checks": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "fahrzeug_templates": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "fachplaene": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "faecher": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "fach_verfall": {
      "mode": "excluded",
      "reason": "Gebündelt statt je Fach: der Schreibweg (`_lib/schreibpfade/fachVerfall.ts`) schreibt je Vorgang, Aktion und Einheit einen Eintrag `fach_verfaelle`; die Zeile trägt Quelle und Zeitpunkt selbst."
    },
    "geraete": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "inventur_positionen": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "inventuren": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "lager_artikel": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "lagerort_verfall": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "lagerorte": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "maengel": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ],
      "unauditedColumns": {
        "columns": [
          "gemeldet_at"
        ],
        "reason": "Vermerk des Sofort-Pushs über „Was steht an“; Meldung und Erledigen sind auditiert."
      }
    },
    "o2_flaschen": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "o2_messungen": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "plomben": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "soll_positionen": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "template_positionen": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "tokens": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "users": {
      "mode": "excluded",
      "reason": "SSO-Anzeigenamen-Cache; keine lokale Rechtequelle."
    }
  },
  "aufgaben": {
    "aufgaben": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "dateien": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "nachweise": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "personen": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "routinen": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "verlauf": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    }
  },
  "radio": {
    "device_events": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "devices": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "loans": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "software_versions": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "users": {
      "mode": "excluded",
      "reason": "SSO-Anzeigenamen-Cache; keine lokale Rechtequelle."
    },
    "zugangscodes": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    }
  },
  "uav": {
    "executions": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "participants": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "sessions": {
      "mode": "excluded",
      "reason": "Technische Sitzungen; An- und Abmeldung werden explizit protokolliert."
    },
    "task_status": {
      "mode": "audited",
      "primaryKey": [
        "participant_id",
        "task_id"
      ]
    },
    "tasks": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    }
  },
  "einsatzbuch": {
    "fahrzeug": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "person": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "stichwort": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "qualifikation": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "einstellung": {
      "mode": "audited",
      "primaryKey": [
        "schluessel"
      ]
    },
    "umsystem": {
      "mode": "audited",
      "primaryKey": [
        "system"
      ],
      "unauditedColumns": {
        "columns": [
          "sperre_abgelehnt_am"
        ],
        "reason": "Antwort von Suchlage beim Weiterreichen einer Verknüpfung, keine Eingabe der Verwaltung."
      }
    },
    "schluesselpaar": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "stammdatenstand": {
      "mode": "excluded",
      "reason": "Technischer Versionszähler (ETag); jede Änderung, die ihn erhöht, steht bereits als Audit-Zeile der Stammdatentabelle im Log."
    },
    "rechner": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ],
      "unauditedColumns": {
        "columns": [
          "letzter_kontakt",
          "letzte_sicherung"
        ],
        "reason": "Technische Kontaktzeiten des Geräts, keine fachliche Änderung am Rechner."
      }
    },
    "anker": {
      "mode": "excluded",
      "reason": "Hash-Meldungen des Rechners, keine Inhalte; Abweichungen stehen auditiert in anker_abweichung."
    },
    "plz_verzeichnis": {
      "mode": "excluded",
      "reason": "Zwischenspeicher der Straßen je Postleitzahl aus der OpenPLZ API; keine Eingaben der Verwaltung."
    },
    "umsystem_verknuepfung": {
      "mode": "excluded",
      "reason": "Meldungen des Rechners, welche Umsystem-Einsätze ein versiegelter Block nennt; keine Eingaben der Verwaltung."
    },
    "anker_abweichung": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "einmalcode": {
      "mode": "excluded",
      "reason": "Kurzlebige Einmalcodes der Anmeldung; die Anmeldung selbst ist als Sitzung nachvollziehbar, die Freigabe auditiert."
    },
    "sitzung": {
      "mode": "excluded",
      "reason": "Technische Sitzungen des Rechners (30 min); jede Schlüsselfreigabe steht auditiert in freigabe."
    },
    "freigabe": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    }
  },
  "kommplan": {
    "plan": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ],
      "unauditedColumns": {
        "columns": [
          "inhalt",
          "version",
          "aktualisiert_am",
          "aktualisiert_von"
        ],
        "reason": "Inhalt und Speichertakt des Editors (Autosave etwa jede Sekunde); gespeicherte Inhaltsänderungen stehen gebündelt in plan_bearbeitung, höchstens eine Zeile je Person, Plan und 15 Minuten."
      }
    },
    "plan_bearbeitung": {
      "mode": "audited",
      "primaryKey": [
        "plan_id",
        "nutzer"
      ]
    },
    "plan_mitglied": {
      "mode": "audited",
      "primaryKey": [
        "plan_id",
        "nutzer"
      ]
    },
    "kommplan_person": {
      "mode": "excluded",
      "reason": "Anzeigenamen-Cache bei Seitenaufrufen (Quelle der Einladungs-Suche); Rechte stehen in plan_mitglied."
    },
    "bib_stelle": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "bib_einheit": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "bib_verbindung": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "plan_freigabe": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ],
      "unauditedColumns": {
        "columns": [
          "zuletzt_abgerufen",
          "abrufe"
        ],
        "reason": "Abrufzähler des Token-Links; Ausstellen, Ändern und Widerrufen bleiben auditiert."
      }
    },
    "briefkopf": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "eigenes_zeichen": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    }
  },
  "helfer": {
    "helfer": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "einstellung": {
      "mode": "audited",
      "primaryKey": [
        "schluessel"
      ]
    },
    "hiorg_verbindung": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ],
      "unauditedColumns": {
        "columns": [
          "refresh_token",
          "erneuert_am"
        ],
        "reason": "HiOrg ersetzt das Refresh-Token bei jeder Erneuerung, also bei jedem Abgleich; Verbinden und Trennen bleiben auditiert, der Abgleich selbst steht in importlauf."
      }
    },
    "anmeldevorgang": {
      "mode": "excluded",
      "reason": "Angefangenes Verbinden mit HiOrg (state und PKCE-Verifier), zehn Minuten gültig; die Verbindung selbst ist auditiert."
    },
    "importlauf": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "helfer_zugang": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ],
      "unauditedColumns": {
        "columns": [
          "zuletzt_abgeholt_am"
        ],
        "reason": "Technische Kontaktzeit: Lifeline Hub holt regelmäßig ab, das ist keine fachliche Änderung am Zugang."
      }
    }
  },
  "fahrzeuge": {
    "stammfahrzeug": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "quellzuordnung": {
      "mode": "audited",
      "primaryKey": [
        "quelle",
        "quell_id"
      ]
    },
    "fahrzeugakte": {
      "mode": "audited",
      "primaryKey": [
        "stamm_id"
      ]
    },
    "pruefung": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "reifensatz": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "hallenlink": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ],
      "unauditedColumns": {
        "columns": [
          "zuletzt_gesehen_am"
        ],
        "reason": "Technische Kontaktzeit: die Hallentafel lädt sich etwa minütlich neu, das ist keine fachliche Änderung am Link."
      }
    },
    "meldelink": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ],
      "unauditedColumns": {
        "columns": [
          "zuletzt_gesehen_am"
        ],
        "reason": "Technische Kontaktzeit: jeder Aufruf der Meldeseite, das ist keine fachliche Änderung am Link."
      }
    },
    "hallenplan": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "fuhrparkplan": {
      "mode": "audited",
      "primaryKey": [
        "stamm_id"
      ]
    },
    "technikcheck": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "fahrzeugmeldung": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ],
      "unauditedColumns": {
        "columns": [
          "sofort_vermerkt_am"
        ],
        "reason": "Vermerk des Sofort-Pushs über „Was steht an“; Meldung, Bearbeitung und Erledigen sind auditiert."
      }
    },
    "einsatzwechsel": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "meldungsergaenzung": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "meldungsverknuepfung": {
      "mode": "audited",
      "primaryKey": [
        "meldung_id",
        "check_id"
      ]
    },
    "meldungsverlauf": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    }
  },
  "schichtplan": {
    "planung": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ],
      "unauditedColumns": {
        "columns": [
          "aktualisiert_am"
        ],
        "reason": "Stempel, den jede Änderung an Schicht, Einteilung, Einheit oder Aushilfe mitsetzt; die Änderung selbst steht in der Zeile ihrer Tabelle."
      }
    },
    "einheit": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "schicht": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "temp_helfer": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "zuordnung": {
      "mode": "audited",
      "primaryKey": [
        "schicht_id",
        "quelle",
        "helfer_id"
      ]
    }
  },
  "gemeinschaft": {
    "mitglied": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "vorhaben": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "aufgabe": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "zustaendig": {
      "mode": "audited",
      "primaryKey": [
        "aufgabe_id",
        "mitglied_id"
      ]
    },
    "sperrzeit": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "anfrage": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "vertragsdatei": {
      "mode": "audited",
      "primaryKey": [
        "anfrage_id",
        "art"
      ]
    },
    "vertragsvorlage": {
      "mode": "audited",
      "primaryKey": [
        "raum",
        "art"
      ]
    },
    "vertragsdokument": {
      "mode": "audited",
      "primaryKey": [
        "anfrage_id",
        "art"
      ]
    },
    "vertragsunterschrift": {
      "mode": "audited",
      "primaryKey": [
        "anfrage_id",
        "art",
        "feld_id"
      ]
    }
  },
  "wartung": {
    "gruppe": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "verwalter": {
      "mode": "audited",
      "primaryKey": [
        "gruppe_id",
        "nutzer"
      ]
    },
    "unterlage": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "person": {
      "mode": "excluded",
      "reason": "Anzeigenamen-Cache bei Seitenaufrufen (Quelle der Personensuche); Rechte stehen in verwalter."
    },
    "art": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "pruefart": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "startfrist": {
      "mode": "audited",
      "primaryKey": [
        "geraet_id",
        "pruefart_id"
      ]
    },
    "art_pruefart": {
      "mode": "audited",
      "primaryKey": [
        "art_id",
        "pruefart_id"
      ]
    },
    "geraet_pruefart": {
      "mode": "audited",
      "primaryKey": [
        "geraet_id",
        "pruefart_id"
      ]
    },
    "checkpunkt": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "geraet_schritt": {
      "mode": "audited",
      "primaryKey": [
        "geraet_id",
        "checkpunkt_id"
      ]
    },
    "eintrag_schritt": {
      "mode": "audited",
      "primaryKey": [
        "eintrag_id",
        "checkpunkt_id"
      ]
    },
    "geraet": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "eintrag": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "mangel": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "inhalt": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "entnahme": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "entnahme_position": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    }
  },
  "verpflegung": {
    "lagerort": { "mode": "audited", "primaryKey": ["id"] },
    "artikel": { "mode": "audited", "primaryKey": ["id"] },
    "charge": { "mode": "audited", "primaryKey": ["id"] },
    "buchung": { "mode": "audited", "primaryKey": ["id"] },
    "helfer_link": {
      "mode": "audited",
      "primaryKey": ["id"],
      "unauditedColumns": {
        "columns": ["zuletzt_am"],
        "reason": "Zeitpunkt des letzten Öffnens, reine Anzeige in der Linkliste; Anlegen und Sperren sind auditiert, das Öffnen steht als Anmeldeereignis im Log."
      }
    },
    "vermerk": {
      "mode": "excluded",
      "reason": "Technischer Versandvermerk der Tagesmeldung (welcher Tag schon gemeldet wurde); kein fachlicher Inhalt."
    }
  },
  "lagemonitor": {
    "lagemonitor_anzeige": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "lagemonitor_zugang": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ],
      "unauditedColumns": {
        "columns": [
          "zuletzt_abgeholt_am"
        ],
        "reason": "Technische Kontaktzeit: der Lagemonitor holt jede Minute ab, das ist keine fachliche Änderung am Zugang."
      }
    },
    "lagemonitor_meldung": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "lagemonitor_link": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "lagemonitor_kategorie": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "lagemonitor_kartenobjekt": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "lagemonitor_fahrzeug": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ],
      "unauditedColumns": {
        "columns": [
          "breite",
          "laenge",
          "gemeldet_am"
        ],
        "reason": "Die Position kommt mit jeder Abholung des Lagemonitors; im Audit stünde sonst das Bewegungsprofil, das es nach LGM-10 nicht geben soll."
      }
    }
  },
  "veranstaltungen": {
    "veranstaltung": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "veranstaltung_zugang": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ],
      "unauditedColumns": {
        "columns": [
          "zuletzt_abgeholt_am"
        ],
        "reason": "Technische Kontaktzeit: Lifeline Hub holt regelmäßig ab, das ist keine fachliche Änderung am Zugang."
      }
    }
  },
  "abstimmen": {
    "wahlen": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "wahl_kandidaten": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "wahl_codes": {
      "mode": "anonymous",
      "primaryKey": [
        "wahl_id",
        "nummer"
      ]
    },
    "wahl_urne": {
      "mode": "anonymous",
      "primaryKey": [
        "id"
      ]
    },
    "wahl_stimmzettel": {
      "mode": "anonymous",
      "primaryKey": [
        "id"
      ]
    },
    "wahl_ergebnis": {
      "mode": "audited",
      "primaryKey": [
        "wahl_id"
      ]
    },
    "umfragen": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "umfrage_antworten": {
      "mode": "anonymous",
      "primaryKey": [
        "id"
      ]
    }
  },
  "wiki": {
    "bereiche": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "seiten": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "revisionen": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "seiten_dateien": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "freigabe_aufrufe": {
      "mode": "excluded",
      "reason": "Reiner Zähler der Aufrufe über den Freigabelink je Tag, ohne Person und ohne IP; jeder Aufruf schreibt."
    },
    "api_schluessel": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ],
      "unauditedColumns": {
        "columns": [
          "zuletzt_am"
        ],
        "reason": "Technische Kontaktzeit: jede Anfrage mit dem Schlüssel vermerkt sie, das ist keine Änderung am Schlüssel."
      }
    },
    "seiten_suche": {
      "mode": "excluded",
      "reason": "Virtuelle FTS5-Tabelle der Volltextsuche; Trigger an seiten führen sie nach, sie hält nur eine Kopie von Titel und Inhalt."
    },
    "gruppen": {
      "mode": "audited",
      "primaryKey": [
        "id"
      ]
    },
    "gruppen_mitglieder": {
      "mode": "audited",
      "primaryKey": [
        "gruppe_id",
        "nutzer"
      ]
    },
    "personen": {
      "mode": "excluded",
      "reason": "Anzeigenamen-Cache beim Öffnen des Wikis (Quelle der Personensuche); Rechte stehen in gruppen_mitglieder."
    }
  },
  "konto": {
    "sitzung_widerruf": {
      "mode": "audited",
      "primaryKey": [
        "sub"
      ]
    },
    "totes_refresh_token": {
      "mode": "excluded",
      "reason": "Technischer Vermerk (Fingerabdruck) zu einem von Pocket ID abgelehnten Refresh-Token; das Ende der Sitzung steht als session_revoke/idp_refresh im Protokoll."
    },
    "mcp_anmeldung": {
      "mode": "excluded",
      "reason": "Technischer Vermerk (Fingerabdruck) je MCP-Token, bei jedem Refresh neu; der Widerruf selbst ist über sitzung_widerruf auditiert."
    }
  }
} as const satisfies Record<AuditModule, Record<string, AuditTableDecision>>;
export const AUDIT_SOURCES = Object.keys(AUDIT_TABLES) as AuditModule[];
export function auditMigrationsFolder(module: AuditModule): string {
  return module === "konto" ? "src/core/konto/_db/migrations" : `src/app/m/${module}/_db/migrations`;
}

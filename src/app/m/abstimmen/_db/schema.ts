/**
 * Die Datenbank des Moduls `abstimmen` (geheime Wahlen und Umfragen). Dieser Stand trägt nur die
 * Audit-Infrastruktur; die Tabellen kommen mit den Aufgaben, die sie nutzen.
 */
export { auditOutbox } from "@/core/audit/_db/schema";

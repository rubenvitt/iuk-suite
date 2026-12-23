//! Das Datenformat des Einsatzbuchs (Spec §3) — Rust-Gegenstück zu
//! `src/app/m/einsatzbuch/_lib/kern/format.ts`. Feldreihenfolge und Schlüssel sind mit der
//! TS-Seite abgestimmt: Wer hier ein Feld ändert, ändert den Fingerabdruck jedes künftigen
//! Blocks. `deny_unknown_fields` auf den Deserialisierungstypen spiegelt `hatGenauSchluessel`
//! im TS-Kern — ein unbekannter Schlüssel ist dort wie hier ein Fehler, keine Toleranz.
use serde::{Deserialize, Serialize};

/// Vorgänger-Hash des ersten Blocks — 64 Nullen (SHA-256-Hex-Länge).
pub const GENESIS: &str = "0000000000000000000000000000000000000000000000000000000000000000";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FahrzeugStand {
    pub id: String,
    pub typ: String,
    pub kennung: String,
    pub ruf: String,
    pub standort: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PersonStand {
    pub id: String,
    pub name: String,
    pub quali: String,
    pub ov: String,
    pub fahrzeug_id: Option<String>,
}

/// „Behandelt vor Ort" (BVO) oder „behandelt und transportiert" (`Patientenart` im TS-Kern).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Patientenart {
    VorOrt,
    Transport,
}

/// Eine Zeile je Patient: Einsatznummer des übernehmenden Rettungsdienstes und bei einem
/// Transport, wer gefahren hat (Freitext). `durch` ist bei `VorOrt` leer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PatientStand {
    pub art: Patientenart,
    pub einsatznummer: String,
    pub durch: String,
}

/// Ein Einsatz in einem Umsystem, mit dem dieser Einsatz verknüpft ist (IDA-359, `UmsystemEinsatz`
/// im TS-Kern), als Schnappschuss beim Versiegeln. `system` ist eine Kennung (heute nur
/// `suchlage`) und bewusst kein Enum: Ein weiteres Umsystem kommt ohne Formatänderung dazu, und
/// ein älterer Leser lehnt seinen Block nicht ab. `id` ist die Einsatz-ID dort, als Text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UmsystemEinsatz {
    pub system: String,
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Einsatz {
    pub v: u8,
    pub nummer: String,
    pub stichwort: String,
    pub beginn_datum: String,
    pub beginn_zeit: String,
    pub ende_datum: Option<String>,
    pub ende_zeit: Option<String>,
    pub strasse: String,
    pub ort: String,
    pub objekt: String,
    pub fahrzeuge: Vec<FahrzeugStand>,
    pub personal: Vec<PersonStand>,
    pub vor_ort: u32,
    pub transport: u32,
    pub notizen: String,
    /// Einsatznummer der Leitstelle, Freitext (IDA-284), Gegenstück zu `leitstellenNummer?` im
    /// TS-Kern. `None` fehlt im Klartext ganz: Ein Einsatz ohne sie bleibt byte-gleich zum
    /// ersten Format, und der Rundlauf in `oeffne_block` bleibt gültig. Gelesen ab diesem Stand,
    /// geschrieben erst ein Release später (Zwei-Schritt-Regel, Runbook `einsatzbuch-release.md`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub leitstellen_nummer: Option<String>,
    /// Optional und nie leer geschrieben: Ohne Angaben je Patient fehlt der Schlüssel, und der
    /// Einsatz ist byte-gleich zu dem, was Versionen vor dem Feld versiegelt haben. Ein
    /// geschriebenes `[]` scheitert am Rundlauf in `krypto::oeffne_block` wie an `istEinsatz`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub patienten: Vec<PatientStand>,
    /// Verknüpfte Umsysteme (IDA-359), optional und nie leer geschrieben wie `patienten`: Ohne
    /// Verknüpfung fehlt der Schlüssel, und der Einsatz bleibt byte-gleich zum bisherigen Format.
    /// Gelesen ab diesem Stand, geschrieben erst ein Release später (Zwei-Schritt-Regel, Runbook
    /// `einsatzbuch-release.md`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub umsysteme: Vec<UmsystemEinsatz>,
}

/// Test-Rechner versiegeln immer `Test` (Spec §12). Steht in Hash und AAD, lässt sich also
/// nicht still entfernen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Umgebung {
    Echt,
    Test,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Blockkopf {
    pub v: u8,
    pub block: u64,
    pub prev: String,
    pub versiegelt: String,
    pub schluessel_id: String,
    pub umgebung: Umgebung,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Umschlag {
    pub epk: String,
    /// Nur Umschlag v2 (hybrid P-256 + ML-KEM-768, IDA-481): die ML-KEM-Kapsel, 1088 Byte in
    /// Base64. Fehlt sie, ist es v1; dann fehlt sie auch im JCS und damit im Blockhash, sodass
    /// jeder v1-Block byte-gleich bleibt.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kem: Option<String>,
    pub iv: String,
    pub ct: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Block {
    pub kopf: Blockkopf,
    pub iv: String,
    pub daten: String,
    pub umschlag: Umschlag,
    pub hash: String,
}

impl Blockkopf {
    /// Fund aus Phase C: Eine Blocknummer über der Grenze sicherer Ganzzahlen (`jcs::kanonisch`)
    /// ließ diese Methode früher mit `.expect(..)` abstürzen, statt den Fehler zu melden. Eine
    /// solche Blocknummer entsteht im Normalbetrieb nicht (`grenzen::kette_hat_platz` begrenzt
    /// die Kette weit darunter), aber eine manipulierte Datenbankzeile darf trotzdem nie in
    /// einen Panic laufen — deshalb `Result` statt eines stillen Aufrufvertrags „das geht immer
    /// gut“.
    pub fn kanonisch(&self) -> Result<String, crate::jcs::JcsFehler> {
        crate::jcs::kanonisch(&serde_json::to_value(self).expect("Blockkopf ist serialisierbar"))
    }
}

impl Einsatz {
    pub fn kanonisch(&self) -> Result<String, crate::jcs::JcsFehler> {
        crate::jcs::kanonisch(&serde_json::to_value(self).expect("Einsatz ist serialisierbar"))
    }
}

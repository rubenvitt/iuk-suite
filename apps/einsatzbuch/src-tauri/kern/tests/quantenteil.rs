//! Umschlag v2 im Rechner (IDA-482): Der öffentliche ML-KEM-768-Teil der Suite wird gespeichert,
//! wenn er zum gepinnten Schlüssel passt, und jede Versiegelung danach trägt `kem`. Der Block lässt
//! sich mit beiden privaten Teilen öffnen, wie es `packeAus` in `umschlag.ts` tut — hier unabhängig
//! nachgerechnet, damit der Test nicht nur die eigene Versiegelung spiegelt.
mod hilfe;

use aes_gcm::aead::{Aead, Payload};
use aes_gcm::{Aes256Gcm, KeyInit};
use base64::Engine as _;
use chrono::{TimeZone, Utc};
use einsatzbuch_kern::buch::{Betrieb, Buch, BuchFehler};
use einsatzbuch_kern::format::{Block, Einsatz, Umgebung};
use einsatzbuch_kern::krypto;
use hkdf::Hkdf;
use ml_kem::{Decapsulate, DecapsulationKey, MlKem768, Seed};
use p256::{PublicKey, SecretKey, ecdh};
use sha2::{Digest, Sha256};

fn vektor_v2() -> (serde_json::Value, serde_json::Value) {
    (hilfe::vektor("eingaben-v2.json"), hilfe::vektor("erwartet-v2.json"))
}

fn eingerichtet(ordner: &std::path::Path) -> Buch {
    let mut buch = Buch::oeffne(ordner, Betrieb::Echt).unwrap();
    buch.richte_ein(&hilfe::test_einrichtung(Umgebung::Echt), hilfe::RECHNER_ID, hilfe::RECHNER_NAME).unwrap();
    buch
}

fn letzter_block(buch: &Buch) -> Block {
    let json: String = buch.verbindung().query_row("SELECT json FROM bloecke ORDER BY block DESC LIMIT 1", [], |r| r.get(0)).unwrap();
    serde_json::from_str(&json).unwrap()
}

/// Öffnet einen v2-Block mit beiden privaten Suite-Teilen und liefert den Einsatz.
fn oeffne_v2(block: &Block, eingaben: &serde_json::Value) -> Einsatz {
    let d = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(eingaben["suite"]["privat"]["d"].as_str().unwrap()).unwrap();
    let suite_privat = SecretKey::from_slice(&d).unwrap();
    let seed = Seed::try_from(krypto::aus_b64(eingaben["suite"]["mlkemSeed"].as_str().unwrap()).unwrap().as_slice()).unwrap();
    let dk = DecapsulationKey::<MlKem768>::from_seed(seed);

    let u = &block.umschlag;
    let kem = krypto::aus_b64(u.kem.as_deref().expect("v2 trägt kem")).unwrap();
    assert_eq!(kem.len(), 1088);
    let epk = krypto::aus_b64(&u.epk).unwrap();
    let ss_mlkem = dk.decapsulate(&kem.as_slice().try_into().unwrap());
    let ss_ecdh = ecdh::diffie_hellman(suite_privat.to_nonzero_scalar(), PublicKey::from_sec1_bytes(&epk).unwrap().as_affine());
    let suite_punkt = &krypto::aus_b64(eingaben["suite"]["oeffentlichSpki"].as_str().unwrap()).unwrap()[26..];
    let kontext = Sha256::new().chain_update(&kem).chain_update(&epk).chain_update(suite_punkt).finalize();
    let mut ikm = ss_mlkem.as_slice().to_vec();
    ikm.extend_from_slice(ss_ecdh.raw_secret_bytes());
    let mut info = b"einsatzbuch/v2/umschlag".to_vec();
    info.extend_from_slice(&kontext);
    // Ein leerer Puffer, den HKDF füllt; kein fester Schlüssel.
    let mut kek = aes_gcm::Key::<Aes256Gcm>::default();
    Hkdf::<Sha256>::new(None, &ikm).expand(&info, kek.as_mut_slice()).unwrap();

    let kopf = &block.kopf;
    let aad = kopf.kanonisch().unwrap();
    let iv: [u8; 12] = krypto::aus_b64(&u.iv).unwrap().try_into().unwrap();
    let cek = Aes256Gcm::new(&kek)
        .decrypt(&iv.into(), Payload { msg: &krypto::aus_b64(&u.ct).unwrap(), aad: aad.as_bytes() })
        .expect("Umschlag v2 öffnet sich mit beiden privaten Teilen");
    let iv: [u8; 12] = krypto::aus_b64(&block.iv).unwrap().try_into().unwrap();
    let klartext = Aes256Gcm::new_from_slice(&cek)
        .unwrap()
        .decrypt(&iv.into(), Payload { msg: &krypto::aus_b64(&block.daten).unwrap(), aad: aad.as_bytes() })
        .unwrap();
    serde_json::from_slice(&klartext).unwrap()
}

#[test]
fn ohne_quantenteil_versiegelt_der_rechner_v1() {
    let ordner = tempfile::tempdir().unwrap();
    let mut buch = eingerichtet(ordner.path());
    assert_eq!(buch.quantenteil().unwrap(), None);
    hilfe::versiegele_einen_einsatz(&mut buch, Utc.with_ymd_and_hms(2026, 12, 23, 10, 0, 0).unwrap(), 1);
    assert_eq!(letzter_block(&buch).umschlag.kem, None);
}

#[test]
fn mit_quantenteil_versiegelt_der_rechner_v2_und_die_suite_oeffnet_ihn() {
    let (eingaben, erwartet) = vektor_v2();
    let ordner = tempfile::tempdir().unwrap();
    let mut buch = eingerichtet(ordner.path());
    let id = buch.einrichtung().unwrap().unwrap().schluessel_id;
    assert_eq!(id, erwartet["schluesselId"].as_str().unwrap(), "v2-Vektoren nutzen den Suite-Schlüssel der v1-Vektoren");
    let ek = erwartet["mlkemOeffentlich"].as_str().unwrap();

    hilfe::versiegele_einen_einsatz(&mut buch, Utc.with_ymd_and_hms(2026, 12, 23, 10, 0, 0).unwrap(), 1);
    buch.uebernehme_quantenteil(&id, ek).unwrap();
    assert_eq!(buch.quantenteil().unwrap().as_deref(), Some(ek));
    hilfe::versiegele_einen_einsatz(&mut buch, Utc.with_ymd_and_hms(2026, 12, 23, 11, 0, 0).unwrap(), 2);

    let block = letzter_block(&buch);
    assert_eq!(block.kopf.block, 2);
    let einsatz = oeffne_v2(&block, &eingaben);
    assert_eq!(einsatz.v, 1);
    // Über einen Neustart hinweg bleibt der Teil.
    drop(buch);
    let buch = Buch::oeffne(ordner.path(), Betrieb::Echt).unwrap();
    assert_eq!(buch.quantenteil().unwrap().as_deref(), Some(ek));
}

#[test]
fn ein_fremder_oder_kaputter_quantenteil_wird_nicht_uebernommen() {
    let (_, erwartet) = vektor_v2();
    let ordner = tempfile::tempdir().unwrap();
    let mut buch = eingerichtet(ordner.path());
    let id = buch.einrichtung().unwrap().unwrap().schluessel_id;
    let ek = erwartet["mlkemOeffentlich"].as_str().unwrap();

    assert!(matches!(buch.uebernehme_quantenteil("0123456789abcdef", ek), Err(BuchFehler::AndererSchluessel { .. })));
    assert!(matches!(buch.uebernehme_quantenteil(&id, "AAAA"), Err(BuchFehler::UngueltigerSchluessel(_))));
    let modulus_verletzt = krypto::b64(&[0xffu8; krypto::MLKEM_OEFFENTLICH_BYTES]);
    assert!(matches!(buch.uebernehme_quantenteil(&id, &modulus_verletzt), Err(BuchFehler::UngueltigerSchluessel(_))));
    assert_eq!(buch.quantenteil().unwrap(), None);
}

#[test]
fn ohne_einrichtung_gibt_es_keinen_quantenteil() {
    let (_, erwartet) = vektor_v2();
    let ordner = tempfile::tempdir().unwrap();
    let mut buch = Buch::oeffne(ordner.path(), Betrieb::Echt).unwrap();
    assert_eq!(buch.quantenteil().unwrap(), None);
    let ek = erwartet["mlkemOeffentlich"].as_str().unwrap();
    assert!(matches!(buch.uebernehme_quantenteil(erwartet["schluesselId"].as_str().unwrap(), ek), Err(BuchFehler::NichtEingerichtet)));
}

/// v4→v5: Eine Datei des Vorgängers wird beim Öffnen gehoben; Einrichtung und Blöcke bleiben, und
/// der Rechner versiegelt weiter v1, bis die Suite ihren Teil ausreicht.
#[test]
fn migration_von_v4_auf_v5_behaelt_alles_und_bleibt_bei_v1() {
    let ordner = tempfile::tempdir().unwrap();
    let pfad = ordner.path().join(Betrieb::Echt.datei());
    {
        let mut buch = eingerichtet(ordner.path());
        hilfe::versiegele_einen_einsatz(&mut buch, Utc.with_ymd_and_hms(2026, 12, 23, 10, 0, 0).unwrap(), 1);
    }
    {
        let conn = rusqlite::Connection::open(&pfad).unwrap();
        conn.execute_batch("DROP TABLE quantenteil").unwrap();
        conn.pragma_update(None, "user_version", 4).unwrap();
    }
    let mut buch = Buch::oeffne(ordner.path(), Betrieb::Echt).unwrap();
    let version: i64 = buch.verbindung().query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
    assert_eq!(version, 5);
    assert_eq!(buch.quantenteil().unwrap(), None);
    assert_eq!(buch.kettenkopf().unwrap().map(|(n, _)| n), Some(1));
    hilfe::versiegele_einen_einsatz(&mut buch, Utc.with_ymd_and_hms(2026, 12, 23, 11, 0, 0).unwrap(), 2);
    assert_eq!(letzter_block(&buch).umschlag.kem, None);
}

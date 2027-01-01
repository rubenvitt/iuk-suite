"use client";

import { useState } from "react";
import { Alert, Button, Checkbox, Input, Typography } from "antd";
import { createPresetAction, updatePresetAction } from "@/app/m/qr/actions";
import { fingerabdruck, loescheEntwurf } from "@/core/entwurf/ablage";
import { EntwurfHinweis } from "@/core/entwurf/EntwurfHinweis";
import { useEntwurf } from "@/core/entwurf/useEntwurf";
import type { FeldFehler } from "@/core/formular/fehler";
import { payloadToQrString } from "@/app/m/qr/_lib/payload";
import { exceedsQrCapacity, ZU_LANG } from "@/app/m/qr/_lib/qr";
import { RAHMEN } from "@/app/m/qr/_lib/style";
import { ergaenzeSchema, istWebAdresse, KEINE_WEB_ADRESSE } from "@/app/m/qr/_lib/url";
import { SPACE, TAP, TAP_ROW, TAP_XL } from "@/core/theme/tokens";
import type { Preset, QrKind, QrPayload } from "@/app/m/qr/_lib/types";

const KINDS: { value: QrKind; label: string }[] = [
  { value: "url", label: "Web-Adresse" },
  { value: "text", label: "Freier Text" },
  { value: "tel", label: "Telefon" },
  { value: "wifi", label: "WLAN" },
  { value: "vcard", label: "Kontakt" },
];

/**
 * Vorschläge für das Feld „Symbol" (IDA-390): ein Emoji tippt am Rechner kaum jemand. Das Feld
 * bleibt frei — wer ein anderes Zeichen will, tippt es. Der Name ist der zugängliche Name des
 * Knopfs; ein Screenreader liest „📶" sonst als „Antennenbalken".
 */
const SYMBOLE: { zeichen: string; name: string }[] = [
  { zeichen: "📶", name: "WLAN" },
  { zeichen: "🌐", name: "Web" },
  { zeichen: "📞", name: "Telefon" },
  { zeichen: "👤", name: "Kontakt" },
  { zeichen: "📍", name: "Ort" },
  { zeichen: "🚑", name: "Rettungsdienst" },
  { zeichen: "📋", name: "Liste" },
  { zeichen: "ℹ️", name: "Info" },
];

const ENCRYPTIONS = [
  { value: "WPA", label: "WPA / WPA2" },
  { value: "WEP", label: "WEP" },
  { value: "nopass", label: "Keine" },
];

/**
 * ALLE `size="large"` UND `TAP_ROW`/`TAP_XL` IN DIESER DATEI BLEIBEN
 * (Durchgang Aufgabe 13). Dieses Formular rendert unter `qr/admin`, und `qr`
 * läuft auf `MinimalShell` (core/shell/MinimalShell.tsx) mit dem
 * Handschuh-Maß der Suite (`controlHeight: 56`, `controlHeightLG: 72`) — die
 * 44px-Arbeitsdichte aus Aufgabe 5 gilt hier NICHT, anders als auf den
 * `FullShell`-Verwaltungsseiten der anderen Module. Kein Rest, kein Versehen.
 */

/**
 * Die beiden Auswahlfelder bleiben NATIVE `<select>` statt antds `Select` — das
 * ist kein Versehen, sondern eine Anforderung dieses Formulars:
 *
 * 1. `action={createPresetAction}` serialisiert das Formular selbst. `parse` in
 *    actions.ts liest `formData.get("kind")`. antds `Select` rendert kein
 *    namenstragendes Formularelement, das der Browser mitschickte — die Art
 *    käme als leerer String an und `parse` schlüge mit „kind ungültig: " fehl.
 * 2. `preset-form.test.tsx` treibt das Feld über den `HTMLSelectElement`-
 *    Prototyp-Setter und prüft `select[name="kind"]`, `.disabled` und die Zahl
 *    der Felder namens `kind`; `e2e/qr.spec.ts` prüft `getByLabel("Art")`
 *    auf `toBeDisabled()`. Keine dieser Zusicherungen überlebt einen Wechsel
 *    auf ein `div`-basiertes Auswahlfeld.
 *
 * Damit steht das Feld ausserhalb von antds Token-System und braucht seine
 * Masse explizit. Die Hoehe kommt aus derselben Quelle wie die der
 * antd-Komponenten (`controlHeightLG` = `TAP_XL`), damit sie nicht auseinander
 * laufen.
 */
const nativeSelectStyle: React.CSSProperties = {
  minHeight: TAP_XL,
  paddingInline: SPACE.md,
  borderRadius: 8,
  border: RAHMEN,
  background: "transparent",
  color: "inherit",
  font: "inherit",
};

/**
 * Client-Komponente, weil die sichtbaren Felder vom gewaehlten `kind` abhaengen.
 *
 * Die Action liest genau EIN Feld `value` (siehe `parse` in actions.ts). Fuer
 * wifi/vcard traegt deshalb ein verstecktes `value` das JSON, und die
 * Unterfelder bleiben ohne `name` — ein zweites Feld namens `value` wuerde
 * `formData.get("value")` sonst auf die falsche Eingabe zeigen lassen.
 * Das JSON wird beim Rendern aus dem State abgeleitet, nicht in einem
 * onSubmit-Handler: `action={...}` serialisiert das Formular selbst, ein
 * nachtraeglich gesetzter Wert kaeme zu spaet.
 *
 * Mit `preset` bearbeitet dasselbe Formular einen bestehenden Eintrag. Ohne
 * diesen Zweig blieb einem Admin nach einer WLAN-Passwortrotation nur Loeschen
 * und Neuanlegen — dabei vergibt `createPreset` ein neues `sortOrder`, die
 * Kachel rutscht im Schnellzugriff ans Ende, und `created_at`/`created_by`
 * gehen verloren. `updatePreset` laesst genau diese Felder stehen.
 */
export function PresetForm({ preset }: { preset?: Preset } = {}) {
  const plain = preset && preset.kind !== "wifi" && preset.kind !== "vcard" ? preset.value : "";
  const wifi = preset?.kind === "wifi" ? preset.value : undefined;
  const card = preset?.kind === "vcard" ? preset.value : undefined;

  const [label, setLabel] = useState(preset?.label ?? "");
  const [icon, setIcon] = useState(preset?.icon ?? "");
  const [kind, setKind] = useState<QrKind>(preset?.kind ?? "url");
  const [value, setValue] = useState(plain);
  // Die Meldung „keine Web-Adresse" erst nach dem Verlassen des Felds, nicht bei jedem Buchstaben.
  const [adresseGeprueft, setAdresseGeprueft] = useState(false);
  // Was der Server abgelehnt hat; ein geändertes Feld verliert seine Markierung.
  const [fehler, setFehler] = useState<{ fehler: string; feldFehler?: FeldFehler } | null>(null);
  const geaendert = (feld: string) =>
    setFehler((alt) => (alt && (!alt.feldFehler || "_" in alt.feldFehler || feld in alt.feldFehler) ? null : alt));
  const marke = (feld: string) =>
    fehler?.feldFehler?.[feld]
      ? ({ status: "error", "aria-invalid": true, "aria-describedby": `preset-fehler-${feld}` } as const)
      : {};
  const satz = (feld: string) =>
    fehler?.feldFehler?.[feld] ? (
      <Typography.Text type="danger" id={`preset-fehler-${feld}`}>{fehler.feldFehler[feld]}</Typography.Text>
    ) : null;

  const [ssid, setSsid] = useState(wifi?.ssid ?? "");
  const [password, setPassword] = useState(wifi?.password ?? "");
  const [encryption, setEncryption] = useState<string>(wifi?.encryption ?? "WPA");
  const [hidden, setHidden] = useState(wifi?.hidden ?? false);

  const [name, setName] = useState(card?.name ?? "");
  const [tel, setTel] = useState(card?.tel ?? "");
  const [email, setEmail] = useState(card?.email ?? "");
  const [org, setOrg] = useState(card?.org ?? "");

  /*
   * IDA-358: die Eingaben liegen je Preset auf dem Geraet, bis die Action durchgelaufen ist (sie
   * wirft bei jedem Fehler). Nach dem Anlegen leert `verwerfen` das Formular; nach dem Bearbeiten
   * wird nur der Entwurf geloescht — `verwerfen` setzte die Felder auf den Stand vor dem Speichern.
   *
   * OHNE `password` (IDA-509): das WLAN-Passwort laege sonst im Klartext im `localStorage`. Nach dem
   * Wiederherstellen ist es neu einzutippen; `required` am Feld verhindert einen Code ohne Passwort.
   */
  // Beim Bearbeiten der Serverstand beim Aufbau (`fingerabdruck`): ein Entwurf gegen einen aelteren
  // Stand ueberschreibt keine neueren Werte.
  const [basis] = useState(() => (preset ? `${preset.id}:${fingerabdruck(preset)}` : "neu"));
  const schluessel = `qr:preset:${basis}`;
  const [gesichert, setGesichert] = useState(false);
  const entwurf = useEntwurf({
    schluessel,
    stand: { label, icon, kind, value, ssid, encryption, hidden, name, tel, email, org },
    wiederherstellen: (w) => {
      setLabel(w.label); setIcon(w.icon); setKind(w.kind); setValue(w.value);
      setSsid(w.ssid); setEncryption(w.encryption); setHidden(w.hidden);
      setName(w.name); setTel(w.tel); setEmail(w.email); setOrg(w.org);
    },
  });
  async function absenden(daten: FormData): Promise<void> {
    setGesichert(false);
    setFehler(null);
    if (keineAdresse) {
      setAdresseGeprueft(true);
      return;
    }
    // Dieselbe Ergänzung wie beim Verlassen des Felds — wer mit Enter absendet, verlässt es nie.
    if (kind === "url") daten.set("value", ergaenzeSchema(String(daten.get("value") ?? "")));
    const antwort = await (preset ? updatePresetAction : createPresetAction)(daten);
    if (!antwort.ok) {
      setFehler(antwort);
      return;
    }
    if (preset) {
      loescheEntwurf(schluessel);
      setGesichert(true);
    } else {
      entwurf.verwerfen();
    }
  }

  // Leere Optionalfelder werden weggelassen statt als "" gespeichert — sonst
  // stuenden Geisterfelder in der Datenbank, die niemand eingegeben hat.
  function payload(): QrPayload {
    if (kind === "wifi") {
      return {
        kind,
        value: { ssid, password, encryption: encryption as "WPA" | "WEP" | "nopass", hidden },
      };
    }
    if (kind === "vcard") {
      return {
        kind,
        value: {
          name,
          tel: tel.trim() || undefined,
          email: email.trim() || undefined,
          org: org.trim() || undefined,
        },
      };
    }
    return { kind, value };
  }

  const isJsonKind = kind === "wifi" || kind === "vcard";
  // Dieselbe Grenze, die der Validator serverseitig durchsetzt — sonst meldet
  // das Formular Erfolg fuer ein Preset, das die Ansicht nie rendern kann.
  // Gemessen am fertigen QR-Text und in Bytes, nicht in Zeichen: Umlaute
  // zaehlen doppelt, Emoji vierfach.
  const tooLong = exceedsQrCapacity(payloadToQrString(payload()));
  // Dieselbe Prüfung wie im Validator (`_lib/url.ts`): ohne sie meldete erst der Server den Fehler.
  const keineAdresse = kind === "url" && value.trim() !== "" && !istWebAdresse(ergaenzeSchema(value));

  return (
    <form
      action={absenden}
      style={{ display: "flex", flexDirection: "column", gap: SPACE.lg, maxWidth: 448 }}
      data-testid="preset-form"
    >
      {/* Adressiert die Zeile. `parse` verwirft die mitvalidierte id aus der
          Nutzlast, damit ein Aktualisieren die Identitaet nie verschiebt. */}
      {preset && <input type="hidden" name="id" value={preset.id} />}
      {gesichert ? null : <EntwurfHinweis entwurf={entwurf} />}

      <label style={{ display: "flex", flexDirection: "column", gap: SPACE.xs }}>
        <span style={{ fontWeight: 600 }}>Bezeichnung</span>
        <Input name="label" size="large" required maxLength={80} value={label} {...marke("label")} onChange={(e) => { geaendert("label"); setLabel(e.target.value); }} />
        {satz("label")}
      </label>

      <div style={{ display: "flex", flexDirection: "column", gap: SPACE.xs }}>
        <label style={{ display: "flex", flexDirection: "column", gap: SPACE.xs }}>
          <span style={{ fontWeight: 600 }}>Symbol</span>
          <Input name="icon" size="large" value={icon} onChange={(e) => setIcon(e.target.value)} />
        </label>
        {/* `flexWrap`: acht Knöpfe zu 56px passen nicht in 320px. Kein `size` (Falle 4). */}
        <div role="group" aria-label="Symbol wählen" style={{ display: "flex", flexWrap: "wrap", gap: SPACE.xs }}>
          {SYMBOLE.map((s) => (
            <Button
              key={s.zeichen}
              type={icon === s.zeichen ? "primary" : "default"}
              aria-label={s.name}
              aria-pressed={icon === s.zeichen}
              data-testid="symbol-vorschlag"
              onClick={() => setIcon(s.zeichen)}
              style={{ minWidth: TAP, fontSize: 20 }}
            >
              <span aria-hidden="true">{s.zeichen}</span>
            </Button>
          ))}
        </div>
      </div>

      <label style={{ display: "flex", flexDirection: "column", gap: SPACE.xs }}>
        <span style={{ fontWeight: 600 }}>Art</span>
        {/* Beim Bearbeiten gesperrt — wie in easy-qr: ein Wechsel machte den
            gespeicherten `value` bedeutungslos (eine SSID ist keine URL). Ein
            deaktiviertes Feld schickt der Browser nicht mit, deshalb traegt das
            versteckte Feld den Wert. Es traegt den `name`, das Auswahlfeld
            nicht — zwei Felder namens `kind` liessen `formData.get("kind")`
            sonst auf das falsche zeigen. */}
        <select
          name={preset ? undefined : "kind"}
          value={kind}
          disabled={preset !== undefined}
          onChange={(e) => setKind(e.target.value as QrKind)}
          style={{ ...nativeSelectStyle, opacity: preset ? 0.5 : 1 }}
        >
          {KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </select>
        {preset && <input type="hidden" name="kind" value={kind} />}
      </label>

      {kind === "url" && (
        <label style={{ display: "flex", flexDirection: "column", gap: SPACE.xs }}>
          <span style={{ fontWeight: 600 }}>Web-Adresse</span>
          {/* Kein `type="url"`: der verlangt ein Schema und lehnte „drk.de" mit der Blase des
              Browsers ab (IDA-390). `inputMode` hält die URL-Tastatur am Telefon. */}
          <Input
            name="value"
            inputMode="url"
            autoComplete="off"
            size="large"
            required
            value={value}
            status={adresseGeprueft && keineAdresse ? "error" : undefined}
            aria-invalid={adresseGeprueft && keineAdresse}
            aria-describedby={adresseGeprueft && keineAdresse ? "preset-keine-adresse" : undefined}
            {...marke("value")}
            onChange={(e) => { geaendert("value"); setValue(e.target.value); }}
            onBlur={() => {
              setAdresseGeprueft(true);
              if (value.trim() !== "") setValue(ergaenzeSchema(value));
            }}
          />
          {adresseGeprueft && keineAdresse ? (
            <Typography.Text type="danger" id="preset-keine-adresse" data-testid="preset-keine-adresse">
              {KEINE_WEB_ADRESSE}
            </Typography.Text>
          ) : satz("value")}
        </label>
      )}

      {kind === "text" && (
        <label style={{ display: "flex", flexDirection: "column", gap: SPACE.xs }}>
          <span style={{ fontWeight: 600 }}>Text</span>
          <Input
            name="value"
            size="large"
            required
            value={value}
            {...marke("value")}
            onChange={(e) => { geaendert("value"); setValue(e.target.value); }}
          />
          {satz("value")}
        </label>
      )}

      {kind === "tel" && (
        <label style={{ display: "flex", flexDirection: "column", gap: SPACE.xs }}>
          <span style={{ fontWeight: 600 }}>Telefonnummer</span>
          <Input
            name="value"
            type="tel"
            size="large"
            required
            value={value}
            {...marke("value")}
            onChange={(e) => { geaendert("value"); setValue(e.target.value); }}
          />
          {satz("value")}
        </label>
      )}

      {kind === "wifi" && (
        /* Das <fieldset> bleibt: preset-form.test.tsx greift ueber
           `fieldset input` auf das erste Feld (die SSID) zu. */
        <fieldset
          style={{ display: "flex", flexDirection: "column", gap: SPACE.lg, border: 0, margin: 0, padding: 0 }}
        >
          <legend style={{ fontWeight: 600 }}>WLAN-Zugang</legend>
          <label style={{ display: "flex", flexDirection: "column", gap: SPACE.xs }}>
            <span>SSID (Netzwerkname)</span>
            <Input
              size="large"
              value={ssid}
              {...marke("ssid")}
              onChange={(e) => { geaendert("ssid"); setSsid(e.target.value); }}
              required
              autoComplete="off"
            />
            {satz("ssid")}
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: SPACE.xs }}>
            <span>Passwort</span>
            {/* Wie in den Nutzerformularen bewusst sichtbar: das Passwort steht
                ohnehin im erzeugten Code, und ein verdecktes Feld provoziert
                hier nur Tippfehler. */}
            <Input
              type="text"
              size="large"
              value={password}
              required={encryption !== "nopass"}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="off"
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: SPACE.xs }}>
            <span>Verschlüsselung</span>
            {/* Natives <select> wie das Art-Feld darueber — siehe der Kommentar
                an `nativeSelectStyle`. Beide gleich zu halten ist die
                verstaendlichere Oberflaeche als zwei verschiedene Auswahlfelder
                in einem Formular. */}
            <select
              value={encryption}
              onChange={(e) => setEncryption(e.target.value)}
              style={nativeSelectStyle}
            >
              {ENCRYPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <Checkbox checked={hidden} onChange={(e) => setHidden(e.target.checked)} style={TAP_ROW}>
            Verstecktes Netzwerk
          </Checkbox>
        </fieldset>
      )}

      {kind === "vcard" && (
        <fieldset
          style={{ display: "flex", flexDirection: "column", gap: SPACE.lg, border: 0, margin: 0, padding: 0 }}
        >
          <legend style={{ fontWeight: 600 }}>Kontakt</legend>
          <label style={{ display: "flex", flexDirection: "column", gap: SPACE.xs }}>
            <span>Name</span>
            <Input size="large" value={name} {...marke("name")} onChange={(e) => { geaendert("name"); setName(e.target.value); }} required />
            {satz("name")}
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: SPACE.xs }}>
            <span>Telefon</span>
            <Input type="tel" size="large" value={tel} onChange={(e) => setTel(e.target.value)} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: SPACE.xs }}>
            <span>E-Mail</span>
            <Input
              type="email"
              size="large"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: SPACE.xs }}>
            <span>Organisation</span>
            <Input size="large" value={org} onChange={(e) => setOrg(e.target.value)} />
          </label>
        </fieldset>
      )}

      {isJsonKind && <input type="hidden" name="value" value={JSON.stringify(payload().value)} />}

      {tooLong ? (
        <Typography.Text type="danger" data-testid="preset-too-long">
          {ZU_LANG}
        </Typography.Text>
      ) : null}

      {fehler ? <Alert type="error" showIcon title={fehler.fehler} /> : null}
      <Button htmlType="submit" type="primary" size="large" block disabled={tooLong}>
        {preset ? "Speichern" : "Anlegen"}
      </Button>
    </form>
  );
}

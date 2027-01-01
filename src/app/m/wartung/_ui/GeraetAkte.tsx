"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Card, DatePicker, Descriptions, Form, Input, InputNumber, Modal, Popconfirm, Tag } from "antd";
import dayjs from "dayjs";
import { loescheEntwurf } from "@/core/entwurf/ablage";
import { fingerabdruck } from "@/core/entwurf/ablage";
import { EntwurfHinweis } from "@/core/entwurf/EntwurfHinweis";
import { useEntwurf } from "@/core/entwurf/useEntwurf";
import { Icons8Ikone } from "@/core/ikonen/Icons8Ikone";
import { WAEHLER_IM_BILD } from "@/core/theme/waehlerImBild";
import { Seitenkopf } from "@/core/shell/Seitenkopf";
import { anlassVermerkenAction } from "../_actions/telefon";
import { erledigtEintragenAction, geraetAendernAction, geraetAktivAction, geraetLoeschenAction, mangelBehebenAction } from "../_actions/verwaltung";
import { NAME_MAX, NOTIZ_MAX } from "../_lib/eingabe";
import { ERGEBNIS_TEXT, standName, type FristStand } from "../_lib/fristen";
import type { FahrzeugWahl } from "../_lib/fahrzeugsuche";
import type { PruefartZeile } from "../_lib/pruefplan";
import { fremdeStaende } from "../_lib/pruefplan";
import { mitAnlassKnopf, seitText } from "../_lib/unterwegsText";
import type { BekannteOrte, EintragDTO, EntnahmeDTO, GeraetZeile, InhaltDTO, MangelDTO, UnterlageDTO } from "../_lib/typen";
import { GeraetFormular } from "./GeraetFormular";
import type { ArtAuswahl } from "./auswahl";
import { startHref, startText } from "./bausteine";
import { GeraetPlan } from "./GeraetPlan";
import { FremdePruefungen } from "./FremdePruefungen";
import { MangelEintrag } from "./MangelEintrag";
import { UnterlagenKarte } from "./UnterlagenKarte";
import { Chip, datum, OrtText, STUFE_FARBE, stundenText, ZUSTAND_FARBE, ZustandChip } from "./teile";
import { useAktion } from "./useAktion";
import { useRueckgaengig } from "@/core/rueckgaengig/Rueckgaengig";
import p from "./pult.module.css";
import s from "./wartung.module.css";

type Erledigt = { am: string; stunden: number | null; wer: string; notiz: string };

export function GeraetAkte({
  g, inhalt, maengel, verlauf, unterlagen, entnahmen, unterwegsText, darfLoeschen, qr, adresse, heute, arten, gruppen, orte, fahrzeuge, katalog,
}: {
  g: GeraetZeile;
  /** Nur bei einer Materialkiste (IDA-335). */
  inhalt: InhaltDTO[];
  maengel: MangelDTO[];
  unterlagen: UnterlageDTO[];
  verlauf: EintragDTO[];
  /** Die letzten Entnahmen, auch geschlossene (IDA-372). */
  entnahmen: EntnahmeDTO[];
  /** Eine Zeile „Unterwegs: …“ (Kiste) bzw. „Im Einsatz seit …“ (Gerät) mit Namen, null wenn nichts unterwegs ist. */
  unterwegsText: string | null;
  /** Ausgemustert und ohne Verlauf: die Akte lässt sich endgültig löschen. */
  darfLoeschen: boolean;
  qr: string;
  /** Host der Kurzadresse (IDA-520). */
  adresse: string;
  heute: string;
  arten: ArtAuswahl[];
  gruppen: { id: string; name: string }[];
  orte: BekannteOrte;
  fahrzeuge: FahrzeugWahl[];
  /** Alle Prüfungen, die jemand anderes macht (IDA-368): was sich am Gerät dazunehmen lässt. */
  katalog: PruefartZeile[];
}) {
  const router = useRouter();
  const { laeuft, feldFehler, setFeldFehler, geaendert, fuehreAus } = useAktion();
  const [eintragen, setEintragen] = useState<FristStand | null>(null);
  const [erledigt, setErledigt] = useState<Erledigt>({ am: heute, stunden: g.stunden, wer: "", notiz: "" });
  const [aendern, setAendern] = useState(false);
  const { melde } = useRueckgaengig();
  const selbst = g.staende.filter((f) => f.vorlage.wer === "intern");
  // „Wird eingesetzt“ / „Zurück“ nur, wo ein Schritt darauf wartet (IDA-369), und nie an einer Kiste.
  const mitAnlass = g.aktiv && mitAnlassKnopf(g);
  // Der Fingerabdruck nur über die Felder des Formulars; derselbe Schlüssel fürs Formular und fürs Löschen.
  const aendernStart = { gruppeId: g.gruppeId, artId: g.artId, name: g.name, hersteller: g.hersteller, typ: g.typ, seriennr: g.seriennr, hiorgId: g.hiorgId, ortArt: g.ortArt, ort: g.ort, fahrzeugId: g.fahrzeugId, fach: g.fach, stunden: g.stunden, hinweise: g.hinweise, pruefanleitung: g.pruefanleitung, ...(g.kurz ? { kurz: g.kurz } : {}) };
  const aendernSchluessel = `wartung:geraet:${g.id}:${fingerabdruck(aendernStart)}`;
  // IDA-358: die Angaben zu „… eintragen" liegen je Gerät und Prüfart auf dem Gerät, bis das Eintragen bestätigt ist.
  const erledigtEntwurf = useEntwurf<Erledigt>({
    schluessel: eintragen ? `wartung:erledigt:${g.id}:${eintragen.vorlage.id}` : null,
    stand: erledigt,
    wiederherstellen: setErledigt,
  });

  const oeffneErledigt = (f: FristStand) => {
    setFeldFehler({});
    setErledigt({ am: heute, stunden: g.stunden, wer: "", notiz: "" });
    setEintragen(f);
  };
  const aktiv = (an: boolean) => fuehreAus(() => geraetAktivAction(g.id, an), null, () => melde(an ? `${g.name} zurückgeholt` : `${g.name} ausgemustert`, () => aktiv(!an)));
  const setzeErledigt = (t: Partial<Erledigt>) => { setErledigt({ ...erledigt, ...t }); geaendert(Object.keys(t)); };
  const fehler = (feld: string) => (feldFehler[feld] ? { validateStatus: "error" as const, help: feldFehler[feld] } : {});

  return (
    <div className={p.pult}>
      <Seitenkopf
        zurueck={{ href: "/geraete", titel: "Geräte" }}
        titel={g.name}
        beschreibung={
          <span className={s.reihe}>
            {g.aktiv ? <ZustandChip z={g.zustand} /> : <Chip farbe="grau">Ausgemustert</Chip>}
            <span className={s.neben}>{[g.artEinzahl, g.ort, g.gruppeName].join(", ")}</span>
          </span>
        }
        aktionen={
          <span className={s.reihe}>
            {mitAnlass && (
              <Button
                disabled={laeuft}
                icon={<Icons8Ikone name={g.imEinsatz ? "undo" : "truck"} groesse={16} />}
                onClick={() => fuehreAus(() => anlassVermerkenAction(g.id, g.imEinsatz ? "rueckkehr" : "einsatz"), g.imEinsatz ? "Als zurück vermerkt." : "Als eingesetzt vermerkt.")}
              >
                {g.imEinsatz ? "Zurück" : "Wird eingesetzt"}
              </Button>
            )}
            {g.aktiv && <Button icon={<Icons8Ikone name="pencil" groesse={16} />} onClick={() => { setFeldFehler({}); setAendern(true); }}>Bearbeiten</Button>}
            <Button type="text" disabled={laeuft} onClick={() => aktiv(!g.aktiv)}>{g.aktiv ? "Ausmustern" : "Zurückholen"}</Button>
            {darfLoeschen && (
              <Popconfirm
                title="Akte endgültig löschen?"
                description="Die Akte und ihre Unterlagen sind danach weg."
                okText="Löschen"
                okButtonProps={{ danger: true }}
                cancelText="Abbrechen"
                onConfirm={() => fuehreAus(() => geraetLoeschenAction(g.id), "Akte gelöscht.", () => router.push("/geraete"))}
              >
                <Button danger disabled={laeuft}>Akte endgültig löschen</Button>
              </Popconfirm>
            )}
          </span>
        }
      />
      {selbst.length > 0 && (
        <div className={p.gitter} role="group" aria-label="Wartung">
          {selbst.map((f) => (
            <div key={f.vorlage.id} className={`${p.kachel} ${p.kleinKachel}`} data-stand={f.vorlage.id}>
              <span><Chip farbe={f.stufe === "ok" ? "grau" : STUFE_FARBE[f.stufe]}>{f.text}</Chip></span>
              <strong>{standName(f)}</strong>
              <span className={p.leise}>{f.letzte ? `Zuletzt ${datum(f.letzte.am)}${f.letzte.stunden != null ? ` bei ${stundenText(f.letzte.stunden)}` : ""}` : "Noch nie erledigt"}</span>
              {g.aktiv && (!g.kiste || inhalt.length > 0) && <Link href={startHref(g.id, f, "akte")} prefetch={false} className={`${p.los} ${f.stufe === "ok" ? p.ruhig : ""}`}>{startText(g, f)}</Link>}
            </div>
          ))}
        </div>
      )}
      {!g.kiste && <GeraetPlan g={g} heute={heute} />}
      <div className={s.akte}>
        <div className={s.spalte}>
          {maengel.length > 0 && (
            <Card title={`Offene Mängel (${maengel.length})`}>
              {maengel.map((m) => (
                <MangelEintrag key={m.id} m={m} laeuft={laeuft} onBehoben={(id) => fuehreAus(() => mangelBehebenAction(id), "Als behoben eingetragen.")} />
              ))}
            </Card>
          )}
          {entnahmen.length > 0 && (
            <Card title="Entnahmen">
              <ul className={s.zeilen} aria-label="Entnahmen">
                {entnahmen.map((e) => (
                  <li key={e.id} className={s.verlauf}>
                    <span className={`${s.neben} ${s.ziffern}`}>{seitText(e.seit)}</span>
                    <div>
                      <span className={s.reihe}>
                        <strong>{e.wer || "—"}</strong>
                        {e.zurueckAm === null ? <Tag>unterwegs</Tag> : <span className={s.neben}>zurück am {seitText(e.zurueckAm)}{e.zurueckWer ? ` (${e.zurueckWer})` : ""}</span>}
                      </span>
                      <div className={s.neben}>{[e.zweck, e.ganz ? (g.kiste ? "ganze Kiste" : "ganzes Gerät") : e.positionen.join(", ")].filter(Boolean).join(", ")}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <Card title="Verlauf">
            {verlauf.length === 0 ? <p className={s.neben} style={{ margin: 0 }}>Noch nichts eingetragen.</p> : (
              <ul className={s.zeilen} aria-label="Verlauf">
                {verlauf.map((v) => (
                  <li key={v.id} className={s.verlauf}>
                    <span className={`${s.neben} ${s.ziffern}`}>{datum(v.am)}</span>
                    <div>
                      <span className={s.reihe}>
                        <strong>{v.titel}</strong>
                        {v.ergebnis && <Chip farbe={ZUSTAND_FARBE[v.ergebnis]}>{ERGEBNIS_TEXT[v.ergebnis]}</Chip>}
                      </span>
                      <div className={s.neben}>
                        {[v.wer, v.stunden != null ? stundenText(v.stunden) : null, v.maengel ? `${v.maengel} ${v.maengel === 1 ? "Mangel" : "Mängel"}` : null].filter(Boolean).join(", ")}
                      </div>
                      {v.notiz && <div>{v.notiz}</div>}
                      {v.antworten && v.antworten.some((a) => !a.ok) && (
                        <div className={s.neben}>{g.kiste ? "Unvollständig (Soll)" : "Mangel bei"}: {v.antworten.filter((a) => !a.ok).map((a) => a.text).join(", ")}</div>
                      )}
                      {v.antworten?.some((a) => a.spaeter) && <div className={s.neben}>Offen geblieben: {v.antworten.filter((a) => a.spaeter).map((a) => a.text).join(", ")}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <div className={s.spalte}>
          <FremdePruefungen g={g} staende={fremdeStaende(g.staende)} katalog={katalog} onEintragen={oeffneErledigt} laeuft={laeuft} />
          {g.kurz && g.aktiv && (
            <Card title="Ohne QR-Code öffnen" extra={<Button href={`/${g.kurz}`} type="text">Öffnen</Button>}>
              <p className={p.adresse} data-rolle="kurzadresse">{adresse}/<wbr /><strong>{g.kurz}</strong></p>
            </Card>
          )}
          <Card title="Stammdaten">
            <Descriptions
              column={1}
              items={[
                { key: "g", label: "Gruppe", children: g.gruppeName },
                { key: "a", label: "Wartungsplan", children: <Link href={`/plaene/${g.artId}`}>{arten.find((a) => a.id === g.artId)?.name ?? g.artEinzahl}</Link> },
                { key: "h", label: "Hersteller und Typ", children: [g.hersteller, g.typ].filter(Boolean).join(" ") || "—" },
                { key: "s", label: "Seriennummer", children: <span className={s.mono}>{g.seriennr || "—"}</span> },
                { key: "hi", label: "HiOrg-ID", children: <span className={s.mono}>{g.hiorgId || "—"}</span> },
                { key: "o", label: g.ortArt === "fahrzeug" ? "Fahrzeug" : "Standort", children: <OrtText ortArt={g.ortArt} ort={g.ort} /> },
                { key: "f", label: "Fach", children: g.fach || "—" },
                { key: "l", label: "Geführt im", children: "Lagerbuch" },
                { key: "b", label: "Betriebsstunden", children: <span className={s.ziffern}>{g.stunden !== null ? stundenText(g.stunden) : "nicht erfasst"}</span> },
                { key: "i", label: "Hinweise", children: g.hinweise ? <p className={s.hinweise}>{g.hinweise}</p> : "—" },
              ].filter((z) => !g.kiste || (z.key === "h" ? Boolean(g.hersteller || g.typ) : z.key === "s" ? Boolean(g.seriennr) : z.key === "hi" ? Boolean(g.hiorgId) : z.key === "b" ? g.stunden !== null : z.key === "i" ? Boolean(g.hinweise) : true))
                .filter((z) => (z.key === "f" ? g.ortArt === "fahrzeug" : z.key === "l" ? g.ausLagerbuch : true))}
            />
          </Card>
          {unterwegsText && <Card title={g.kiste ? "Unterwegs" : "Im Einsatz"}><p style={{ margin: 0 }}>{unterwegsText}</p></Card>}
          {g.pruefanleitung && <Card title="Anleitung zur Wartung"><p className={s.hinweise}>{g.pruefanleitung}</p></Card>}
          {g.kiste && (
            <Card
              title={`Inhalt (${inhalt.length})`}
              extra={g.aktiv && <Button href={`/g/${g.id}/inhalt`} icon={<Icons8Ikone name="pencil" groesse={16} />}>Bearbeiten</Button>}
            >
              {inhalt.length === 0 ? <p className={s.neben} style={{ margin: 0 }}>Noch keine Inhaltsliste.</p> : (
                <ul className={s.inhaltListe} aria-label="Inhalt">
                  {inhalt.map((x) => (
                    <li key={x.id} className={s.inhaltPosten}>
                      <span className={s.soll}>{x.soll} ×</span>
                      <span>{x.text}{x.bemerkung && <span className={s.neben}> ({x.bemerkung})</span>}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
          <UnterlagenKarte geraetId={g.id} unterlagen={unterlagen} aktiv={g.aktiv} />
          <Card title="QR-Etikett">
            <div className={s.qrRahmen}>
              <div className={s.qr} dangerouslySetInnerHTML={{ __html: qr }} />
              <Link href={g.kiste ? `/etiketten/kisten?geraet=${g.id}` : `/etiketten?geraet=${g.id}`}>Etikett drucken</Link>
            </div>
          </Card>
        </div>
      </div>

      <Modal
        open={eintragen !== null}
        title={eintragen ? `${eintragen.vorlage.name} eintragen` : ""}
        okText="Eintragen"
        cancelText="Abbrechen"
        confirmLoading={laeuft}
        onCancel={() => setEintragen(null)}
        onOk={() => {
          if (!eintragen) return;
          fuehreAus(() => erledigtEintragenAction(g.id, { pruefartId: eintragen.vorlage.id, ...erledigt }), `${eintragen.vorlage.name} eingetragen.`, () => { erledigtEntwurf.verwerfen(); setEintragen(null); });
        }}
        destroyOnHidden
      >
        <Form layout="vertical" component="div">
          <EntwurfHinweis entwurf={erledigtEntwurf} />
          <Form.Item label="Erledigt am" htmlFor="gw-am" {...fehler("am")}>
            <DatePicker
              id="gw-am"
              format="DD.MM.YYYY"
              style={{ width: "100%" }}
              allowClear={false}
              value={dayjs(erledigt.am)}
              maxDate={dayjs(heute)}
              popupAlign={WAEHLER_IM_BILD}
              onChange={(d) => d && setzeErledigt({ am: d.format("YYYY-MM-DD") })}
            />
          </Form.Item>
          {(eintragen?.vorlage.stunden || g.stundenPflicht || g.stunden !== null) && (
            <Form.Item label="Betriebsstunden" htmlFor="gw-erl-stunden" {...fehler("stunden")}>
              <InputNumber id="gw-erl-stunden" min={0} precision={0} suffix="h" style={{ width: "100%" }} value={erledigt.stunden ?? undefined} onChange={(v) => setzeErledigt({ stunden: v ?? null })} />
            </Form.Item>
          )}
          <Form.Item label={eintragen?.vorlage.wer === "fachfirma" ? "Fachfirma" : "Prüfer"} htmlFor="gw-wer" {...fehler("wer")}>
            <Input id="gw-wer" maxLength={NAME_MAX} value={erledigt.wer} onChange={(e) => setzeErledigt({ wer: e.target.value })} />
          </Form.Item>
          <Form.Item label="Bemerkung" htmlFor="gw-notiz" {...fehler("notiz")}>
            <Input.TextArea id="gw-notiz" rows={3} maxLength={NOTIZ_MAX} value={erledigt.notiz} onChange={(e) => setzeErledigt({ notiz: e.target.value })} />
          </Form.Item>
        </Form>
      </Modal>

      {aendern && <GeraetFormular
        entwurfSchluessel={aendernSchluessel}
        offen
        titel="Gerät bearbeiten"
        start={aendernStart}
        gruppen={gruppen}
        arten={arten}
        orte={orte}
        fahrzeuge={fahrzeuge}
        laeuft={laeuft}
        feldFehler={feldFehler}
        onFeld={geaendert}
        ausLagerbuch={g.ausLagerbuch}
        adresse={adresse}
        onAbbrechen={() => setAendern(false)}
        onSpeichern={(w) => fuehreAus(() => geraetAendernAction(g.id, w), "Gespeichert.", () => { loescheEntwurf(aendernSchluessel); setAendern(false); })}
      />}
    </div>
  );
}

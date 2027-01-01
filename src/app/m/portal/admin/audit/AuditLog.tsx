"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Alert, Button, Card, Checkbox, Input, Modal, Select, Space, Tag } from "antd";
import { Kartentabelle } from "@/core/tabelle";
import type { AuditCursor, AuditEvent } from "@/core/audit/types";
import { SPACE } from "@/core/theme/tokens";
import { SCHRIFT } from "@/core/theme/schrift";
import { zeitzone } from "@/core/zeit";
import { ACTION_LABELS, MODULE_LABELS, RESULT_LABELS, actorLabel, auditTime, objectLabel, shortActorId, type AuditNames } from "./labels";
import { FILTER_KEYS, parseAuditFilters, type AuditSearch, AuditFilterError } from "./filters";
import type { AuditView } from "./read";
import css from "./audit.module.css";

/** `bdi`: Ein Name mit Schreibrichtungszeichen darf die Kennung daneben nicht umordnen. */
function Actor({ event, names }: { event: AuditEvent; names?: AuditNames }) {
  const { label, kindLabel, id } = actorLabel(event, names);
  return <span className={css.break}><bdi>{label}</bdi>{id && <><br/><span style={SCHRIFT.neben}>{kindLabel} <span style={SCHRIFT.mono}>{shortActorId(id)}</span></span></>}</span>;
}

export function AuditLog({ view, search }: { view: AuditView; search: AuditSearch }) {
  const router = useRouter(); const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [details, setDetails] = useState<AuditEvent | null>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const [error, setError] = useState<AuditFilterError | null>(null);
  const [fields,setFields] = useState<Record<string,string>>(() => Object.fromEntries(FILTER_KEYS.map(k => [k, typeof search[k] === "string" ? search[k] : ""])));
  useEffect(() => {
    if (error?.field) document.getElementById(`audit-${error.field}`)?.focus();
    else if (error) errorRef.current?.focus();
  }, [error]);
  function navigate(values: Record<string,string>, cursor?: AuditCursor) {
    const query = new URLSearchParams();
    for (const key of FILTER_KEYS) if (values[key]) query.set(key,values[key]);
    if(cursor) { query.set("cursorTime",String(cursor.occurredAt));query.set("cursorId",cursor.id); }
    setDetails(null);
    startTransition(() => router.push(pathname + (query.size ? "?" + query.toString() : "")));
  }
  function apply() {
    if (pending) return;
    try { parseAuditFilters(fields); setError(null); navigate(fields); }
    catch(error) { setError(error instanceof AuditFilterError ? error : new AuditFilterError(error instanceof Error ? error.message : "Prüfe die Filter.")); }
  }
  function field(key: string, value: string) { if (error && (!error.field || error.field === key)) setError(null); setFields(previous=>({...previous,...(key === "module" && previous.objectRefHash ? {objectRefHash:"",objectType:""} : {}),[key]:value})); }
  const options = (labels: Record<string,string>) => [{value:"",label:"Alle"},...Object.entries(labels).map(([value,label])=>({value,label}))];
  const ready = view.state === "ready" ? view : null;
  const committed = Object.fromEntries(FILTER_KEYS.map(k=>[k,typeof search[k] === "string" ? search[k] : ""]));
  return <div className={css.root} style={{display:"grid",gap:SPACE.lg}} aria-busy={pending}>
    <Card title="Ereignisse eingrenzen">
      <form noValidate aria-describedby={error ? "audit-filter-error" : undefined} onSubmit={event=>{event.preventDefault();apply();}}>
        <div className={css.filters} style={{gap:SPACE.lg}}>
          <label>Von<Input id="audit-from" status={error?.field === "from" ? "error" : undefined} aria-invalid={error?.field === "from" || undefined} aria-describedby={error?.field === "from" ? "audit-filter-error" : undefined} value={fields.from} placeholder="JJJJ-MM-TT" maxLength={10} allowClear onChange={e=>field("from",e.target.value)} aria-label="Von" /></label>
          <label>Bis einschließlich<Input id="audit-to" status={error?.field === "to" ? "error" : undefined} aria-invalid={error?.field === "to" || undefined} aria-describedby={error?.field === "to" ? "audit-filter-error" : undefined} value={fields.to} placeholder="JJJJ-MM-TT" maxLength={10} allowClear onChange={e=>field("to",e.target.value)} aria-label="Bis einschließlich" /></label>
          <label>Modul<Select aria-label="Modul" value={fields.module} options={options(MODULE_LABELS)} onChange={v=>field("module",v)} /></label>
          <label>Person / Zugang<Input id="audit-actorId" status={error?.field === "actorId" ? "error" : undefined} aria-invalid={error?.field === "actorId" || undefined} aria-describedby={error?.field === "actorId" ? "audit-filter-error" : undefined} aria-label="Personenkennung" value={fields.actorId} placeholder="Genaue Kennung aus Details" maxLength={512} allowClear onChange={e=>field("actorId",e.target.value)} /></label>
          <label>Aktion<Select aria-label="Aktion" value={fields.action} options={options(ACTION_LABELS)} onChange={v=>field("action",v)} /></label>
          <label>Ergebnis<Select aria-label="Ergebnis" value={fields.result} options={options(RESULT_LABELS)} onChange={v=>field("result",v)} /></label>
        </div>
        <Checkbox style={{minHeight:44,alignItems:"center",marginBlockStart:SPACE.md}} checked={fields.includeSystem === "1"} onChange={event=>field("includeSystem",event.target.checked ? "1" : "")}>Systemeinträge anzeigen</Checkbox>
        {fields.objectRefHash && <p>Auf dieses Objekt im Modul {MODULE_LABELS[fields.module]} und Objekttyp „{objectLabel(fields.objectType)}“ eingegrenzt. <Button onClick={()=>setFields(previous=>({...previous,module:"",objectType:"",objectRefHash:""}))}>Objektfilter entfernen</Button></p>}
        {error && <p ref={errorRef} tabIndex={-1} role="alert" id="audit-filter-error">{error.message}</p>}
        <Space className={css.actions} wrap style={{marginBlockStart:SPACE.lg}}>
          <Button type="primary" htmlType="submit" loading={pending}>Filter anwenden</Button>
          <Button disabled={pending} onClick={()=>{setFields(Object.fromEntries(FILTER_KEYS.map(key=>[key,""])));setError(null);navigate({});}}>Filter zurücksetzen</Button>
          <Button disabled={pending} onClick={()=>startTransition(()=>router.refresh())}>Neu laden</Button>
        </Space>
        <p style={{...SCHRIFT.neben,marginBlockEnd:0}}>Zeitzone {zeitzone()}</p>
      </form>
    </Card>
    <div role="status" aria-live="polite">{pending ? "Einträge werden geladen …" : ready ? `${ready.page.events.length} Einträge auf dieser Seite · Neueste zuerst` : ""}</div>
    {view.state !== "ready" && <Alert type="warning" showIcon title={view.state === "invalid" ? "Filter prüfen" : "Audit-Log nicht verfügbar"} description={view.message} />}
    {ready?.transferFailed && <Alert type="warning" showIcon title="Ereignisübernahme gestört" description="Einige Ereignisse konnten noch nicht übernommen werden. Die angezeigte Liste kann unvollständig sein. Lade die Ansicht erneut; bleibt die Meldung bestehen, prüfe die Ereignisübernahme." />}
    {ready && ready.pending > 0 && <Alert type="info" showIcon title="Ereignisse werden noch übernommen" description={`${ready.pending} Ereignisse warten noch auf die Übernahme. Lade die Ansicht erneut.`} />}
    {ready && (ready.page.events.length ? <>
      {/*
        * EINE LISTE, ZWEI DARSTELLUNGEN — über `Kartentabelle` (DRK-452). Die
        * Karte ist aus den Spalten abgeleitet, statt daneben von Hand
        * nachgebaut: Titel ist „Aktion / Objekt" (die erste Spalte trägt hier
        * die ZEIT, wie in jedem Protokoll), das Ergebnis steht als Kennzeichen
        * daneben, „Details" unten über die volle Breite.
        *
        * Die Filter- und Sortierleiste der Karten bleibt hier leer, und das ist
        * dieselbe Festlegung wie unten an der Tabelle: keine Spalte trägt
        * `filters` oder `sorter`. Die Leertexte des Bauteils erreicht die Liste
        * nie — eine leere Seite steht als eigene Karte weiter unten, weil sie
        * drei Fälle unterscheidet, die ein Satz nicht trägt.
        */}
      <div className={css.liste}>
        {/*
          * SORTIERT WIRD ÜBER `occurredAt`, NIE ÜBER `auditTime(...)`: der
          * Anzeigetext ist ein formatierter Zeitpunkt und sortierte als
          * Zeichenkette falsch. `descend` als Vorgabe, weil das Log neueste
          * Einträge zuerst liefert und die Statuszeile darüber genau das sagt —
          * eine andere Startordnung wären zwei Aussagen über dieselbe Liste.
          *
          * KEINE SPALTENFILTER HIER, und das ist eine Festlegung: Modul, Aktion,
          * Person und Ergebnis haben ÜBER der Tabelle bereits einen Filter, und
          * der grenzt die ABFRAGE ein — über alle Seiten hinweg. Ein
          * Spaltenfilter träfe nur die geladene Seite; zwei gleichnamige Filter
          * mit verschiedener Reichweite nebeneinander sind zwei Wahrheiten. Die
          * Sortierung teilt diese Grenze (sie ordnet nur die Seite), ordnet aber
          * bloß um, statt Zeilen zu verbergen.
          */}
        {/**
          * ⚠️ KEIN SORTIERER IN DIESER TABELLE, und das ist eine
          * Korrektheitsfrage, keine Geschmacksfrage. Das Protokoll ist
          * SERVERSEITIG GEBLAETTERT (`nextCursor`, „Aeltere Eintraege"): ein
          * Vergleicher im Spaltenkopf sieht nur die GELADENE SEITE. „Zeit
          * aufsteigend" zeigte dann nicht den aeltesten Eintrag, sondern den
          * aeltesten unter den geladenen fuenfzig — eine Aussage ueber den
          * ganzen Bestand, die nur ueber einen Ausschnitt gilt.
          *
          * Geordnet wird ueber die ABFRAGE: der Cursor liefert neueste zuerst.
          * Eingegrenzt wird ueber die Filterleiste darueber, die in die URL
          * schreibt und damit das GANZE Protokoll trifft — was ein
          * Spaltenfilter nie koennte. Dieselbe Regel gilt im Journal des
          * Lagerbuchs (DRK-331); dort stand sie erst nach einem Review.
          */}
        <Kartentabelle<AuditEvent> aria-label="Audit-Ereignisse" rowKey="id" dataSource={ready.page.events} scroll={{x:960}}
          leer={{nichts:"Keine Einträge auf dieser Seite."}}
          karte={{titel:"action",kennzeichen:["result"],aktionen:"details"}} columns={[
          {title:"Zeit",key:"time",width:190,render:(_,event)=><time dateTime={new Date(event.occurredAt).toISOString()} style={SCHRIFT.mono}>{auditTime(event.occurredAt)}</time>},
          {title:"Modul",width:130,dataIndex:"module",render:(module:string)=>MODULE_LABELS[module] ?? module},
          {title:"Aktion / Objekt",width:200,key:"action",render:(_,event)=><>{ACTION_LABELS[event.action]}<br/><span style={SCHRIFT.neben}>{objectLabel(event.objectType)}</span>{event.origin==="browser"&&<div><Tag>Vom Browser gemeldet</Tag></div>}</>},
          {title:"Person / Zugang",width:200,key:"actor",render:(_,event)=><Actor event={event} names={ready.names}/>},
          {title:"Ergebnis",width:120,dataIndex:"result",render:(result:AuditEvent["result"])=><Tag>{RESULT_LABELS[result]}</Tag>},
          {title:"Details",width:120,key:"details",render:(_,event)=><Button onClick={()=>setDetails(event)} aria-label={`Details: ${objectLabel(event.objectType)}`}>Details</Button>},
        ]} />
      </div>
    </> : <Card><h2 style={SCHRIFT.unterTitel}>{ready.filtered ? "Keine passenden Einträge" : ready.transferFailed || ready.pending ? "Noch keine übernommenen Einträge" : "Noch keine Ereignisse"}</h2></Card>)}
    {ready && <Space className={css.actions} wrap>
      {(search.cursorId || ready.filtered) && <Button disabled={pending} onClick={()=>navigate(committed)}>Neueste Einträge</Button>}
      <Button disabled={pending||!ready.page.nextCursor} onClick={()=>navigate(committed,ready.page.nextCursor)}>Ältere Einträge</Button>
    </Space>}
    <Modal styles={{ close: { width: 44, height: 44 } }} title="Ereignisdetails" open={!!details} onCancel={()=>setDetails(null)} footer={<Button onClick={()=>setDetails(null)}>Schließen</Button>} destroyOnHidden>
      {details && <>
        <dl className={css.details}>
          <dt>Zeit</dt><dd>{auditTime(details.occurredAt)}</dd>
          <dt>Modul</dt><dd>{MODULE_LABELS[details.module] ?? details.module}</dd>
          <dt>Aktion</dt><dd>{ACTION_LABELS[details.action]}</dd>
          <dt>Objekt</dt><dd>{objectLabel(details.objectType)}</dd>
          <dt>Person / Zugang</dt><dd><Actor event={details} names={ready?.names}/></dd>
          {details.actor.kind==="user" && details.actor.name && details.actor.name.trim()!==actorLabel(details,ready?.names).label && <><dt>Name beim Eintrag</dt><dd><bdi>{details.actor.name}</bdi></dd></>}
          {"id" in details.actor && <><dt>{details.actor.kind==="user" ? "Konto-Kennung" : "Zugangskennung"}</dt><dd style={SCHRIFT.mono}>{details.actor.id}</dd></>}
          <dt>Ergebnis</dt><dd>{RESULT_LABELS[details.result]}</dd>
          <dt>Herkunft</dt><dd>{details.origin==="browser" ? "Vom Browser gemeldet" : details.origin==="database" ? "Gespeicherte Änderung" : "Vom Server erfasst"}</dd>
          <dt>Ereignis-ID</dt><dd style={SCHRIFT.mono}>{details.id}</dd>
          {details.objectRef && <><dt>Objektkennung (geschützt)</dt><dd style={SCHRIFT.mono}>{details.objectRef}</dd></>}
          {details.correlationId&&<><dt>Zusammengehörige Anfrage</dt><dd style={SCHRIFT.mono}>{details.correlationId}</dd></>}
        </dl>
        {details.origin==="browser"&&<p>Der Browser meldet, dass er den Export ausgelöst hat. Das bestätigt weder den Empfang noch das Speichern der Datei.</p>}
        {(details.action==="download"||details.action==="export")&&details.origin==="server"&&<p>{details.result==="success" ? "Der Server hat die Datei zur Auslieferung bereitgestellt. Der Empfang auf dem Gerät ist damit nicht bestätigt." : details.result==="denied" ? "Der Server hat die Auslieferung verweigert." : "Bei der Auslieferung ist ein Fehler aufgetreten. Eine erfolgreiche Bereitstellung ist nicht bestätigt."}</p>}
        <Space className={css.actions} wrap>
          {"id" in details.actor && <Button onClick={()=>navigate({...committed,actorId:"id" in details.actor ? details.actor.id : ""})}>Nur diese Person / diesen Zugang</Button>}
          {details.objectRef?.startsWith("sha256:")&&<Button onClick={()=>navigate({...committed,module:details.module,objectType:details.objectType,objectRefHash:details.objectRef!.slice(7)})}>Nur dieses Objekt</Button>}
        </Space>
      </>}
    </Modal>
  </div>;
}

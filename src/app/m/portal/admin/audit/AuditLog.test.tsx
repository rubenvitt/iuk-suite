// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clickElement, fill, mount, submitForm, unmount } from "@/app/m/qr/_lib/test-dom";
const router = vi.hoisted(()=>({ push:vi.fn(), refresh:vi.fn() }));
vi.mock("next/navigation",()=>({useRouter:()=>router,usePathname:()=>"/admin/audit"}));
import { AuditLog } from "./AuditLog";
import type { AuditView } from "./read";
afterEach(unmount);
beforeEach(()=>vi.clearAllMocks());
const ready:AuditView={state:"ready",page:{events:[]},filtered:false,pending:0,transferFailed:false};
it.each([
 [ready,"Noch keine Ereignisse","Noch keine Ereignisse"],
 [{...ready,filtered:true},"Keine passenden Einträge","Keine passenden Einträge"],
 [{...ready,pending:12},"Ereignisse werden noch übernommen","12 Ereignisse"],
 [{...ready,transferFailed:true},"Ereignisübernahme gestört","unvollständig"],
 [{state:"unavailable",message:"Speicher prüfen"},"Audit-Log nicht verfügbar","Speicher prüfen"],
])("shows honest empty, no-results, pending and failure states %#",async(view,title,detail)=>{
 await mount(<AuditLog view={view as AuditView} search={{}}/>);
 expect(document.body.textContent).toContain(title);expect(document.body.textContent).toContain(detail);
 if((view as AuditView).state==="unavailable") expect(document.body.textContent).not.toContain("Noch keine Ereignisse");
});
it("invalid date preserves typed values, focuses the associated invalid field and never navigates",async()=>{
 await mount(<AuditLog view={ready} search={{}}/>);
 await fill('[aria-label="Von"]',"2026-02-30");await submitForm("form");
 expect(router.push).not.toHaveBeenCalled();expect(document.activeElement?.getAttribute("aria-label")).toBe("Von");
 expect(document.activeElement?.getAttribute("aria-invalid")).toBe("true");
 expect(document.activeElement?.getAttribute("aria-describedby")).toBe("audit-filter-error");
 expect(document.getElementById("audit-filter-error")?.textContent).toContain("Von");
 expect((document.querySelector('[aria-label="Von"]') as HTMLInputElement).value).toBe("2026-02-30");
});
it("changing a filter drops the old page cursor",async()=>{
 await mount(<AuditLog view={ready} search={{cursorTime:"12",cursorId:"00000000-0000-0000-0000-000000000000"}}/>);
 await fill('[aria-label="Personenkennung"]',"known-user");await submitForm("form");
 expect(router.push).toHaveBeenCalledWith("/admin/audit?actorId=known-user");
});

it("offers system entries as an opt-in and reset clears the selection",async()=>{
 await mount(<AuditLog view={ready} search={{cursorTime:"12",cursorId:"00000000-0000-0000-0000-000000000000"}}/>);
 const checkbox=document.querySelector<HTMLInputElement>('input[type="checkbox"]');
 expect(checkbox).not.toBeNull();
 expect(checkbox!.checked).toBe(false);
 await clickElement(checkbox!);
 await submitForm("form");
 expect(router.push).toHaveBeenLastCalledWith("/admin/audit?includeSystem=1");
 await clickElement(Array.from(document.querySelectorAll("button")).find(button=>button.textContent==="Filter zurücksetzen")!);
 expect(checkbox!.checked).toBe(false);
 expect(router.push).toHaveBeenLastCalledWith("/admin/audit");
});

it("preserves the committed system selection when paging despite unsaved changes",async()=>{
 const nextCursor={occurredAt:12,id:"00000000-0000-0000-0000-000000000000"};
 await mount(<AuditLog view={{...ready,page:{events:[],nextCursor}}} search={{includeSystem:"1"}}/>);
 const checkbox=document.querySelector<HTMLInputElement>('input[type="checkbox"]');
 expect(checkbox?.checked).toBe(true);
 await clickElement(checkbox!);
 await clickElement(Array.from(document.querySelectorAll("button")).find(button=>button.textContent==="Ältere Einträge")!);
 expect(router.push).toHaveBeenLastCalledWith("/admin/audit?includeSystem=1&cursorTime=12&cursorId=00000000-0000-0000-0000-000000000000");
});

it("reset clears dirty inputs and validation errors even when the committed URL is already empty",async()=>{
 await mount(<AuditLog view={ready} search={{}}/>);
 await fill('[aria-label="Personenkennung"]',"uncommitted-person");
 await fill('[aria-label="Von"]',"2026-02-30");await submitForm("form");
 expect(document.getElementById("audit-filter-error")).not.toBeNull();
 const reset=Array.from(document.querySelectorAll("button")).find(button=>button.textContent==="Filter zurücksetzen")!;
 await clickElement(reset);
 expect((document.querySelector('[aria-label="Personenkennung"]') as HTMLInputElement).value).toBe("");
 expect((document.querySelector('[aria-label="Von"]') as HTMLInputElement).value).toBe("");
 expect(document.getElementById("audit-filter-error")).toBeNull();
 expect(router.push).toHaveBeenCalledWith("/admin/audit");
});

import type { AuditEvent } from "@/core/audit/types";
const event:AuditEvent={id:"00000000-0000-0000-0000-000000000001",occurredAt:Date.now(),module:"feedback",action:"download",objectType:"groups",objectRef:"sha256:"+"a".repeat(64),actor:{kind:"user",id:"reader"},result:"success",origin:"server"};
async function openDetails(value:AuditEvent) {
 await mount(<AuditLog view={{state:"ready",page:{events:[value]},filtered:true,pending:0,transferFailed:false}} search={{module:"qr",cursorTime:"1",cursorId:event.id}}/>);
 await clickElement(document.querySelector('button[aria-label^="Details:"]')!);
 return document.querySelector('[role="dialog"]')!;
}
it.each(["download","export"] as const)("server %s explains only successful prepared responses",async action=>{
 for(const result of ["success","denied","failure"] as const) {
  const dialog=await openDetails({...event,action,result});
  const text=dialog.textContent!;
  expect(text.includes("Der Server hat die Datei zur Auslieferung bereitgestellt.")).toBe(result==="success");
  expect(text).toContain(result==="success"?"Empfang auf dem Gerät":result==="denied"?"Der Server hat die Auslieferung verweigert.":"Bei der Auslieferung ist ein Fehler aufgetreten.");
  expect(text).not.toContain("Der Browser meldet");
  await unmount();
 }
});
it("browser provenance remains separate",async()=>{
 const dialog=await openDetails({...event,action:"export",origin:"browser"});
 expect(dialog.textContent).toContain("Der Browser meldet");
 expect(dialog.textContent).not.toContain("Der Server hat die Datei");
});
it("detail filter replaces conflicting module and clears cursor with exact object scope",async()=>{
 const dialog=await openDetails(event);
 await clickElement(Array.from(dialog.querySelectorAll("button")).find(b=>b.textContent==="Nur dieses Objekt")!);
 const query=new URL(router.push.mock.calls.at(-1)![0],"http://example.org").searchParams;
 expect(Object.fromEntries(query)).toEqual({module:"feedback",objectType:"groups",objectRefHash:"a".repeat(64)});
});
it("removing an object scope drops module, type and hash together and clears cursor",async()=>{
 await mount(<AuditLog view={ready} search={{module:"feedback",objectType:"groups",objectRefHash:"a".repeat(64),actorId:"reader",cursorTime:"1",cursorId:event.id}}/>);
 expect(document.body.textContent).toContain("Objekttyp");
 await clickElement(Array.from(document.querySelectorAll("button")).find(b=>b.textContent==="Objektfilter entfernen")!);
 await submitForm("form");
 expect(router.push).toHaveBeenLastCalledWith("/admin/audit?actorId=reader");
});
it.each([["to","Bis einschließlich","2026-02-30"],["to","Bis einschließlich","2026-01-01"]])("associates %s date and range errors",async(key,label,value)=>{
 await mount(<AuditLog view={ready} search={{from:"2026-09-01"}}/>);
 await fill(`[aria-label="${label}"]`,value);await submitForm("form");
 expect(document.activeElement?.getAttribute("aria-label")).toBe(label);
 expect(document.activeElement?.getAttribute("aria-invalid")).toBe("true");
 expect(document.activeElement?.getAttribute("aria-describedby")).toBe("audit-filter-error");
 expect(document.getElementById("audit-filter-error")?.textContent).toContain(label);
});

/**
 * ⚠️ DIE TABELLE ORDNET NICHT — SIE ZEIGT DIE ORDNUNG DER ABFRAGE.
 *
 * Bis DRK-331 (dritte Reviewrunde) trug die Zeitspalte einen clientseitigen
 * Vergleicher mit `defaultSortOrder: "descend"`. Der war falsch, und zwar
 * still: das Protokoll ist CURSOR-GEBLAETTERT („Aeltere Eintraege"), ein
 * Vergleicher im Spaltenkopf sieht also nur die GELADENE SEITE. „Zeit
 * aufsteigend" zeigte damit nicht den aeltesten Eintrag, sondern den aeltesten
 * unter den geladenen fuenfzig — eine Aussage ueber den ganzen Bestand, die nur
 * ueber einen Ausschnitt galt. Dieselbe Klasse wie im Journal des Lagerbuchs.
 *
 * Die Zusicherung „Neueste zuerst" aus der Statuszeile liegt deshalb in der
 * ABFRAGE (`core/audit/storage.ts`: `ORDER BY occurred_at DESC, id DESC`, dort
 * geprueft). Hier wird das Gegenstueck festgehalten: die Tabelle reicht
 * durch, was sie bekommt, UNVERAENDERT. Die drei Zeitpunkte sind so gewaehlt,
 * dass jede versehentlich wieder eingebaute Ordnung — ueber den Rohwert wie
 * ueber den Anzeigetext — eine ANDERE Reihenfolge ergaebe als die Eingabe.
 */
it("reicht die Reihenfolge der Abfrage unveraendert durch und ordnet nicht selbst",async()=>{
 const zeit=(iso:string)=>Date.parse(iso);
 const events:AuditEvent[]=[
  {...event,id:"00000000-0000-0000-0000-00000000000a",occurredAt:zeit("2026-07-25T12:00:00Z")},
  {...event,id:"00000000-0000-0000-0000-00000000000b",occurredAt:zeit("2026-10-01T08:00:00Z")},
  {...event,id:"00000000-0000-0000-0000-00000000000c",occurredAt:zeit("2026-09-14T23:00:00Z")},
 ];
 await mount(<AuditLog view={{...ready,page:{events}}} search={{}}/>);
 const reihen=Array.from(document.querySelectorAll("tbody tr[data-row-key]")).map(tr=>tr.getAttribute("data-row-key"));
 expect(reihen).toEqual(events.map(e=>e.id));

 // Und kein Spaltenkopf bietet ueberhaupt an, daran zu drehen.
 expect(document.querySelectorAll(".ant-table-column-sorter")).toHaveLength(0);
});

/**
 * DIE KARTE IST AUS DEN SPALTEN ABGELEITET (DRK-452), nicht daneben von Hand
 * gebaut. Festgehalten wird, was ohne Wunsch an `Kartentabelle` falsch stünde:
 * die erste Spalte ist hier die ZEIT, also muss die Überschrift ausdrücklich
 * „Aktion / Objekt" sein, und „Details" ist keine „Aktion(en)"-Spalte, die das
 * Bauteil von selbst erkennt.
 */
it("baut die Karte aus den Spalten: Aktion als Titel, Ergebnis daneben, Details unten",async()=>{
 await mount(<AuditLog view={{...ready,page:{events:[{...event,origin:"browser"}]}}} search={{}}/>);
 const karte=document.querySelector('[data-rolle="schmalkarten"] [data-karte-key]')!;
 expect(karte).not.toBeNull();
 const titel=karte.querySelector("article > div:first-child")!;
 expect(titel.textContent).toContain("Vom Browser gemeldet");
 expect(titel.textContent).toContain("Erfolgreich");
 const beschriftungen=Array.from(karte.querySelectorAll("dt")).map(dt=>dt.textContent);
 expect(beschriftungen).toEqual(["Zeit","Modul","Person / Zugang"]);
 const knopf=karte.querySelector<HTMLButtonElement>('button[aria-label^="Details:"]')!;
 expect(knopf).not.toBeNull();
 await clickElement(knopf);
 expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Ereignisdetails");
 // Und die Tabelle daneben bleibt eine Zeile — kein zweites Protokoll.
 expect(document.querySelectorAll('[data-rolle="breitansicht"] tbody tr[data-row-key]')).toHaveLength(1);
});

/** IDA-519: Den Anzeigenamen kann jedes Konto selbst wählen. Die Liste muss ohne Details zeigen, wer es war. */
const ID_A="1a2b3c4d-0000-4000-8000-00000000000a", ID_B="5e6f7a8b-0000-4000-8000-00000000000b";
async function actorCells(actors:AuditEvent["actor"][],names?:Record<string,string>) {
 const events=actors.map((actor,i)=>({...event,id:`00000000-0000-0000-0000-0000000000${10+i}`,actor}));
 await mount(<AuditLog view={{state:"ready",page:{events},names,filtered:false,pending:0,transferFailed:false}} search={{}}/>);
 return Array.from(document.querySelectorAll('[data-rolle="breitansicht"] tbody tr[data-row-key]')).map(tr=>tr.querySelectorAll("td")[3].textContent);
}
it("tells two accounts with the same name apart",async()=>{
 expect(await actorCells([{kind:"user",id:ID_A,name:"Gleicher Name"},{kind:"user",id:ID_B,name:"Gleicher Name"}])).toEqual(["Gleicher NamePerson 1a2b3c4d","Gleicher NamePerson 5e6f7a8b"]);
});
it.each(["System","Anonym","Gemeinsamer Zugang"])("marks an account calling itself %s as a person",async name=>{
 expect(await actorCells([{kind:"user",id:ID_A,name}])).toEqual([`${name}Person 1a2b3c4d`]);
});
it("shows the real non-persons without a person mark",async()=>{
 expect(await actorCells([{kind:"system"},{kind:"anonymous"},{kind:"access",id:"radio:code:7",name:"Gemeinsamer Zugangscode"}])).toEqual(["System","Anonym","Gemeinsamer ZugangZugang radio:code:7"]);
});
it("keeps deleted or unresolved accounts readable, with or without a stored name",async()=>{
 expect(await actorCells([{kind:"user",id:ID_A,name:"Gespeichert"},{kind:"user",id:ID_B},{kind:"user",id:`uav:participant:${ID_A}`}],{})).toEqual(["GespeichertPerson 1a2b3c4d","Ohne NamenPerson 5e6f7a8b","Ohne NamenPerson uav:participant:1a2b3c4d"]);
});
it("prefers the current directory name and keeps the stored one in the details",async()=>{
 expect(await actorCells([{kind:"user",id:ID_A,name:"System"}],{[ID_A]:"Heutiger Name"})).toEqual(["Heutiger NamePerson 1a2b3c4d"]);
 await clickElement(document.querySelector('button[aria-label^="Details:"]')!);
 const text=document.querySelector('[role="dialog"]')!.textContent!;
 expect(text).toContain("Name beim EintragSystem");
 expect(text).toContain(`Konto-Kennung${ID_A}`);
});

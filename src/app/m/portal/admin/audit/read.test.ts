import { beforeEach, expect, it, vi } from "vitest";
vi.mock("@/core/auth",()=>({auth:vi.fn()}));
vi.mock("@/core/audit/storage",()=>({queryAuditEvents:vi.fn(),recordAuditEvent:vi.fn()}));
vi.mock("@/core/audit/transfer",()=>({transferAuditEvents:vi.fn()}));
const directory=vi.hoisted(()=>({list:vi.fn()}));
vi.mock("@/core/directory",()=>({getDirectory:()=>directory}));
import { auth } from "@/core/auth";
import { queryAuditEvents } from "@/core/audit/storage";
import { transferAuditEvents } from "@/core/audit/transfer";
import { readAuditView } from "./read";
import { GET } from "./data/route";
beforeEach(()=>{
 directory.list.mockReset().mockResolvedValue({status:"ok",people:[]});
 vi.stubEnv("ADMIN_GROUP","admin");vi.stubEnv("SUITE_ADMIN_GROUP_PORTAL","portal-only");
 vi.mocked(auth).mockResolvedValue({user:{id:"suite",groups:["admin"]}} as never);
 vi.mocked(queryAuditEvents).mockReset().mockReturnValue({events:[]});
 vi.mocked(transferAuditEvents).mockReset().mockReturnValue({transferred:0,pending:0,expired:0,failures:[]});
});
it.each([null,[],["regular"],["qr-admin"],["portal-only"]])("never reaches storage or transfer for %j through helper or direct GET",async groups=>{
 vi.mocked(auth).mockResolvedValue((groups ? {user:{id:"user",groups,isAdmin:true}} : null) as never);
 await expect(readAuditView({})).rejects.toThrow("Forbidden");
 expect((await GET(new Request("http://portal.localtest.me/admin/audit/data"))).status).toBe(403);
 expect(queryAuditEvents).not.toHaveBeenCalled();expect(transferAuditEvents).not.toHaveBeenCalled();
});
it("bounds server reads and distinguishes empty from no matches",async()=>{
 expect(await readAuditView({})).toMatchObject({state:"ready",filtered:true});
 expect(await readAuditView({includeSystem:"1"})).toMatchObject({state:"ready",filtered:false});
 expect(await readAuditView({module:"qr"})).toMatchObject({state:"ready",filtered:true});
 expect(queryAuditEvents).toHaveBeenLastCalledWith({module:"qr",limit:50,excludeSystem:true});
});
it("preserves pending and transfer failure even with zero central entries",async()=>{
 vi.mocked(transferAuditEvents).mockReturnValue({transferred:0,pending:3,expired:0,failures:["qr"]});
 expect(await readAuditView({})).toMatchObject({state:"ready",pending:3,transferFailed:true});
});
it("never represents storage failure as an empty success",async()=>{
 const log=vi.spyOn(console,"error").mockImplementation(()=>{});
 vi.mocked(queryAuditEvents).mockImplementation(()=>{throw Error("secret");});
 expect(await readAuditView({})).toMatchObject({state:"unavailable"});
 expect((await GET(new Request("http://portal.localtest.me/admin/audit/data"))).status).toBe(503);
 expect(log.mock.calls.flat().join()).not.toContain("secret");log.mockRestore();
});
it("invalid and duplicate filters do not run queries",async()=>{
 expect((await GET(new Request("http://portal.localtest.me/admin/audit/data?module=qr&module=files"))).status).toBe(400);
 expect(queryAuditEvents).not.toHaveBeenCalled();
});

it("direct handler validates the complete exact object scope before querying",async()=>{
 const hash="a".repeat(64);
 for(const suffix of [`objectRefHash=${hash}`,`module=feedback&objectRefHash=${hash}`,`module=feedback&objectType=groups`,`module=feedback&objectType=bad!&objectRefHash=${hash}`])
  expect((await GET(new Request("http://portal.localtest.me/admin/audit/data?"+suffix))).status).toBe(400);
 expect(queryAuditEvents).not.toHaveBeenCalled();
 expect((await GET(new Request(`http://portal.localtest.me/admin/audit/data?module=feedback&objectType=groups&objectRefHash=${hash}`))).status).toBe(200);
 expect(queryAuditEvents).toHaveBeenLastCalledWith({module:"feedback",objectType:"groups",objectRefHash:hash,limit:50,excludeSystem:true});
});

const eventOf=(actor:object)=>({id:"e",occurredAt:1,module:"qr",action:"create",objectType:"presets",actor,result:"success",origin:"server"});
const person=(userId:string,name:string|null)=>({userId,name,email:`${userId}@example.org`});
it("resolves current names by sub, only for the people on this page",async()=>{
 vi.mocked(queryAuditEvents).mockReturnValue({events:[eventOf({kind:"user",id:"sub-a",name:"Alter Name"}),eventOf({kind:"access",id:"sub-b"}),eventOf({kind:"user",id:"sub-c"})]} as never);
 directory.list.mockResolvedValue({status:"ok",people:[person("sub-a","Heutiger Name"),person("sub-b","Zugang ist keine Person"),person("sub-c",null),person("sub-d","Nicht auf der Seite")]});
 expect(await readAuditView({})).toMatchObject({state:"ready",names:{"sub-a":"Heutiger Name"}});
 expect(Object.keys((await readAuditView({}) as {names:object}).names)).toEqual(["sub-a"]);
});
it("stays readable without the directory and does not ask it without people",async()=>{
 vi.mocked(queryAuditEvents).mockReturnValue({events:[eventOf({kind:"system"})]} as never);
 await readAuditView({});
 expect(directory.list).not.toHaveBeenCalled();
 vi.mocked(queryAuditEvents).mockReturnValue({events:[eventOf({kind:"user",id:"sub-a",name:"Alter Name"})]} as never);
 directory.list.mockResolvedValue({status:"error",people:[]});
 expect(await readAuditView({})).toMatchObject({state:"ready",names:{},page:{events:[{actor:{id:"sub-a",name:"Alter Name"}}]}});
});

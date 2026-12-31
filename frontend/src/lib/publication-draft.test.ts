import {describe,it,expect} from "vitest";
import {initialPublicationDraft,savePublicationDraft,loadPublicationDraft} from "./publication-draft";
import {publicationReview} from "./publish-review";
import type {PublicCouncil} from "../../../customer/src/catalog-contract";

const base:PublicCouncil={slug:"syn-000002",title:"Council",question:"Question?",category:"Sport",language:"English",publishedAt:"2026-12-30T00:00:00Z",participantCount:2,roundCount:3,summary:"",positions:[{alias:"Alpha",perspective:""},{alias:"Blaze",perspective:""}],assessment:"",caveats:"",artwork:"sport",featured:false,media:{}};
function memory(){
 const values=new Map<string,string>();
 return {values,getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value);}};
}
describe("local publication drafts",()=>{
 it("restores a partially completed draft, selected stage and participant after reopening",()=>{
  const storage=memory();
  const state=initialPublicationDraft(base);
  state.draft={...base,summary:"Reviewed summary",positions:[{alias:"Alpha",perspective:"Draft A"},{alias:"Blaze",perspective:""}],assessment:"Draft conclusion"};
  state.stage="perspectives";state.participant=1;
  savePublicationDraft(storage,"c1",state,"2026-12-30T12:00:00Z");
  expect(loadPublicationDraft(storage,"c1",base)).toEqual({state,savedAt:"2026-12-30T12:00:00Z"});
  expect(publicationReview(state.draft,state.youtube,state.selection,[],state.textOnly,true).ready).toBe(false);
 });
 it("retains previous stage content, media selection and intentional text-only decision",()=>{
  const storage=memory();
  const state=initialPublicationDraft({...base,summary:"Summary"});
  savePublicationDraft(storage,"c1",state);
  const loaded=loadPublicationDraft(storage,"c1",base).state;
  loaded.draft={...loaded.draft,assessment:"Conclusion",caveats:"Limits"};
  loaded.selection=["cover"];loaded.textOnly=true;loaded.stage="review";
  savePublicationDraft(storage,"c1",loaded);
  expect(loadPublicationDraft(storage,"c1",base).state).toEqual(loaded);
  const raw=[...storage.values.values()][0];
  expect(raw).not.toContain('"approved"');
  expect(raw).not.toContain('"publishedAt"');
 });
 it("isolates councils and excludes private or published asset metadata",()=>{
  const storage=memory();
  const state=initialPublicationDraft({...base,coverUrl:"https://example.com/cover",media:{debate:"https://example.com/video"}});
  savePublicationDraft(storage,"c1",state);
  expect(loadPublicationDraft(storage,"c2",base).state).toEqual(initialPublicationDraft(base));
  expect(loadPublicationDraft(storage,"c1",base).state.draft.media).toEqual({});
  expect(loadPublicationDraft(storage,"c1",base).state.draft.coverUrl).toBeUndefined();
  expect(()=>loadPublicationDraft(storage,"c1",{...base,slug:"syn-000003"})).toThrow();
  expect(()=>loadPublicationDraft(storage,"c1",{...base,positions:[{alias:"New",perspective:""},base.positions[1]]})).toThrow();
 });
 it("reports storage failures and rejects invalid draft data without clearing it",()=>{
  const storage=memory();
  storage.setItem("synexa-publication-draft-v1:c1","broken");
  expect(()=>loadPublicationDraft(storage,"c1",base)).toThrow();
  expect(storage.getItem("synexa-publication-draft-v1:c1")).toBe("broken");
  expect(()=>savePublicationDraft({getItem:()=>null,setItem:()=>{throw new Error("Quota exceeded");}},"c1",initialPublicationDraft(base))).toThrow("Quota exceeded");
 });
});

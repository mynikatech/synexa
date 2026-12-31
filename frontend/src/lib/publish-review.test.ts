import {describe,it,expect} from "vitest";
import {publicationReview} from "./publish-review";
import type {PublicCouncil} from "../../../customer/src/catalog-contract";
const draft:PublicCouncil={
 slug:"syn-000002",title:"Can money buy Olympic glory?",question:"What is the role of prosperity?",category:"Sport",language:"English",publishedAt:"2026-12-30T00:00:00.000Z",participantCount:2,roundCount:3,summary:"A reviewed summary.",positions:[{alias:"Alpha",perspective:"Wealth can enable improvement."},{alias:"Blaze",perspective:"Institutions matter."}],assessment:"Partially supported.",caveats:"The causal claim is uncertain.",artwork:"sport",featured:false,media:{}
};
describe("publication requirements",()=>{
 it("allows a complete reviewed document with a selected available video",()=>{expect(publicationReview(draft,"",["debate"],["full-debate.mp4"],false,true).ready).toBe(true);});
 it("blocks missing text, missing participants, invalid URL and unavailable assets",()=>{
  expect(publicationReview({...draft,summary:" "},"",["debate"],["full-debate.mp4"],false,true).ready).toBe(false);
  expect(publicationReview({...draft,positions:[draft.positions[0]]},"",["debate"],["full-debate.mp4"],false,true).ready).toBe(false);
  expect(publicationReview(draft,"http://example.com",[],[],false,true).ready).toBe(false);
  expect(publicationReview(draft,"",["debate"],[],true,true).ready).toBe(false);
 });
 it("requires explicit text-only decision or a valid published video",()=>{
  expect(publicationReview(draft,"",[],[],false,true).ready).toBe(false);
  expect(publicationReview(draft,"",["cover"],["thumbnail.webp"],false,true).ready).toBe(false);
  expect(publicationReview(draft,"",[],[],true,true).ready).toBe(true);
  expect(publicationReview(draft,"https://youtu.be/demo",[],[],false,true).ready).toBe(false);
  expect(publicationReview(draft,"",["teaser"],["social-reel.mp4"],false,true).ready).toBe(false);
  expect(publicationReview(draft,"https://youtu.be/demo",[],[],true,true).ready).toBe(true);
  expect(publicationReview(draft,"",[],[],true,false).ready).toBe(false);
 });
});

import {test} from "node:test";
import assert from "node:assert/strict";
import {matchesCouncil,latestCouncils} from "../../customer/src/discovery.ts";
import {demoCatalog} from "../../customer/src/demo.ts";
test("search handles words, plurals, several keywords and participant arguments",()=>{
 const olympics={...demoCatalog.councils[0],summary:"India and Olympic medals."};
 for(const query of ["Olympic","OLYMPICS","medals","India","sports","India Olympic","Alpha","  olympics! "])assert.equal(matchesCouncil(olympics,query),true,query);
 assert.equal(matchesCouncil(olympics,"Olympics elections"),false);
 assert.equal(matchesCouncil(olympics,"medicine"),false);
 assert.equal(matchesCouncil(olympics,""),true);
 assert.equal(matchesCouncil(demoCatalog.councils[1],"schools"),true);
});
test("latest council ordering does not change the source list",()=>{
 const original=[...demoCatalog.councils].reverse();
 assert.equal(latestCouncils(original)[0].slug,demoCatalog.councils[0].slug);
 assert.equal(original[0].slug,demoCatalog.councils[2].slug);
});

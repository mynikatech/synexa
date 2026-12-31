import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {createApp} from "../src/http.ts";
import {byteRange,containedFile,localMediaOrigin} from "../src/local-media.ts";
import type {Database} from "../src/repository.ts";

test("public media supports byte ranges, HEAD and only currently published assets",async()=>{
  const root=await mkdtemp(path.join(tmpdir(),"synexa-media-"));
  const slug="syn-000002",version="v-00000000-0000-4000-8000-000000000000";
  const relative="councils/"+slug+"/"+version+"/full-debate.mp4";
  const mediaURL=localMediaOrigin+"/media/"+relative;
  const sample=JSON.parse(await readFile(new URL("../examples/demo-council.json",import.meta.url),"utf8"));
  const doc={...sample,slug,media:{debate:mediaURL,condensed:mediaURL.replace("full-debate","condensed-debate"),teaser:mediaURL.replace("full-debate","social-reel"),youtube:"https://youtu.be/example"}};
  let visible=true;
  const db:Database={schema:"synexadev",query:async()=>({rows:visible?[{document:doc}]:[]})};
  await mkdir(path.dirname(path.join(root,relative)),{recursive:true});
  await writeFile(path.join(root,relative),"0123456789");
  await writeFile(path.join(root,relative.replace("full-debate","condensed-debate")),"private");
  await writeFile(path.join(root,relative.replace("full-debate","social-reel")),"private");
  const server=createApp(db,["https://synexa.local"],root);
  await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  try{
    const addr=server.address();assert(addr&&typeof addr!=="string");
    const endpoint="http://127.0.0.1:"+addr.port+"/media/"+relative;
    const response=await fetch(endpoint,{headers:{Origin:"https://synexa.local",Range:"bytes=2-5"}});
    assert.equal(response.status,206);assert.equal(response.headers.get("content-range"),"bytes 2-5/10");
    assert.equal(response.headers.get("access-control-allow-origin"),"https://synexa.local");
    assert.equal(await response.text(),"2345");
    const head=await fetch(endpoint,{method:"HEAD"});assert.equal(head.status,200);assert.equal(head.headers.get("content-length"),"10");assert.equal(await head.text(),"");
    assert.equal(await (await fetch(endpoint)).text(),"0123456789");
    assert.equal((await fetch(endpoint,{headers:{Range:"bytes=20-"}})).status,416);
    for(const name of ["social-reel","condensed-debate"]){
      const privateURL=endpoint.replace("full-debate",name);
      assert.equal((await fetch(privateURL)).status,404);
      assert.equal((await fetch(privateURL,{method:"HEAD"})).status,404);
      assert.equal((await fetch(privateURL,{headers:{Range:"bytes=0-2"}})).status,404);
    }
    assert.equal((await fetch(endpoint.replace("full-debate.mp4","%2e%2e%2fsecret.txt"))).status,404);
    visible=false;assert.equal((await fetch(endpoint)).status,404);
    await assert.rejects(()=>containedFile(root,"../secret.txt"));
  }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));await rm(root,{recursive:true,force:true});}
});
test("range parser handles suffix, open-ended and invalid ranges",()=>{
  assert.deepEqual(byteRange("bytes=-3",10),{start:7,end:9});
  assert.deepEqual(byteRange("bytes=7-",10),{start:7,end:9});
  assert.deepEqual(byteRange("bytes=0-99",10),{start:0,end:9});
  assert.equal(byteRange(undefined,10),null);
  for(const range of ["bytes=5-2","bytes=-0","bytes=0-1,3-4","bytes=10-","foo"])assert.throws(()=>byteRange(range,10));
});

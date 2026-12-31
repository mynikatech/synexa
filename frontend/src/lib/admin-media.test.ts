import {describe,it,expect,vi,afterEach} from "vitest";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {GET,HEAD} from "../app/api/publish/media/route";
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();});
describe("local admin inbox media",()=>{
 it("allows only local Studio access, supports ranges, and rejects arbitrary filenames",async()=>{
  const root=await mkdtemp(path.join(tmpdir(),"synexa-admin-preview-"));
  const app=path.join(root,"frontend"),inbox=path.join(root,"data","publish-inbox","syn-000002");
  await mkdir(app,{recursive:true});await mkdir(inbox,{recursive:true});
  await writeFile(path.join(inbox,"social-reel.mp4"),"0123456789");
  vi.spyOn(process,"cwd").mockReturnValue(app);
  const request=(headers:Record<string,string>={},asset="social-reel.mp4")=>new Request("http://127.0.0.1:3000/api/publish/media?slug=syn-000002&asset="+encodeURIComponent(asset),{headers:{host:"127.0.0.1:3000",...headers}});
  try{
   vi.stubEnv("SYNEXA_LOCAL_RENDER","0");expect((await GET(request())).status).toBe(403);
   vi.stubEnv("SYNEXA_LOCAL_RENDER","1");
   expect((await GET(request({host:"synexa.local"}))).status).toBe(403);
   expect((await GET(request({"sec-fetch-site":"cross-site"}))).status).toBe(403);
   expect((await GET(request({},"../secret.txt"))).status).toBe(400);
   const full=await GET(request());expect(full.status).toBe(200);expect(await full.text()).toBe("0123456789");
   const partial=await GET(request({range:"bytes=2-5"}));expect(partial.status).toBe(206);expect(await partial.text()).toBe("2345");
   const head=await HEAD(request());expect(head.headers.get("content-length")).toBe("10");expect(await head.text()).toBe("");
   expect((await GET(request({range:"bytes=99-"}))).status).toBe(416);
  }finally{vi.restoreAllMocks();await rm(root,{recursive:true,force:true});}
 });
});

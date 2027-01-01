import type {IncomingMessage,ServerResponse} from "node:http";
import type {Database} from "./repository.ts";
import {listPublic,getPublic} from "./repository.ts";
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
export type SeoConfig={origin:string;template:string};
export function validateSeo(config:SeoConfig){
 const origin=new URL(config.origin);
 if(origin.protocol!=="https:"||origin.origin!==config.origin)throw new Error("Invalid SEO origin.");
 if(!/<\/head>/i.test(config.template)||!/<div id="root"><\/div>/i.test(config.template))throw new Error("Expected the Expo single-page index.html export.");
}
export function createSeo(db:Database,config?:SeoConfig){
 if(config)validateSeo(config);
 return async(req:IncomingMessage,res:ServerResponse,path:string)=>{
  if(!config||!(req.method==="GET"||req.method==="HEAD"))return false;
  const match=/^\/council\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(path);
  if(path!=="/"&&path!=="/robots.txt"&&path!=="/sitemap.xml"&&!match&&!["/about","/topics","/privacy","/account","/moderation","/notifications"].includes(path))return false;
  const send=(status:number,type:string,body:string)=>{res.writeHead(status,{"Content-Type":type+"; charset=utf-8"});res.end(req.method==="HEAD"?undefined:body);};
  const origin=config.origin;
  if(path==="/robots.txt"){send(200,"text/plain","User-agent: *\nDisallow: /account\nDisallow: /moderation\nDisallow: /notifications\nDisallow: /api/\nSitemap: "+origin+"/sitemap.xml\n");return true;}
  if(path==="/sitemap.xml"){
   const {councils}=await listPublic(db);
   const urls=["/","/about","/topics","/privacy",...councils.map(c=>"/council/"+c.slug)].map(p=>"<url><loc>"+escape(origin+p)+"</loc></url>").join("");
   send(200,"application/xml",'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls+"</urlset>");return true;
  }
  const council=match&&match[1].length<=100?await getPublic(db,match[1]):null;
  const missing=!!match&&!council;
  const privatePage=["/account","/moderation","/notifications"].includes(path);
  const title=council?council.title+" | Synexa":missing?"Council not found | Synexa":({"about":"How Synexa works","topics":"Upcoming councils","privacy":"Privacy & community guidelines","account":"My account","moderation":"Moderation","notifications":"Notifications"}[path.slice(1)]??"Synexa – Explore AI councils");
  const description=council?council.summary.slice(0,300):"Explore different AI perspectives, read council debates, vote and join the discussion on Synexa by Mynika Tech.";
  const canonical=origin+path;
  const meta=(name:string,value:string,property=false)=>'<meta '+(property?"property":"name")+'="'+name+'" content="'+escape(value)+'">';
  const tags='<title>'+escape(title)+'</title>'+meta("description",description)
   +meta("robots",privatePage||missing?"noindex, nofollow":"index, follow")
   +'<link rel="canonical" href="'+escape(canonical)+'">'+meta("og:title",title,true)+meta("og:description",description,true)
   +meta("og:url",canonical,true)+meta("og:type",council?"article":"website",true)+meta("og:site_name","Synexa",true)
   +meta("twitter:card",council?.coverUrl?"summary_large_image":"summary")+meta("twitter:title",title)+meta("twitter:description",description)
   +(council?.coverUrl?meta("og:image",council.coverUrl,true)+meta("twitter:image",council.coverUrl):"");
  // Same HTML for users and crawlers, sourced exclusively from published data.
  // The Expo SPA replaces the static fallback on mount.
  const content=council?'<main style="padding:24px;overflow:auto;max-height:100vh;background:#091219;color:#eef7f6"><h1>'+escape(council.title)+'</h1><p>'+escape(council.question)+'</p><p>'+escape(council.summary)+'</p><h2>Perspectives</h2>'+council.positions.map(p=>'<h3>'+escape(p.alias)+'</h3><p>'+escape(p.perspective)+'</p>').join("")+'<h2>Moderator assessment</h2><p>'+escape(council.assessment)+'</p><p>'+escape(council.caveats)+'</p><a style="color:#a8e4d7" href="/">Explore councils</a></main>':missing?'<main><h1>Council not found</h1><a href="/">Explore councils</a></main>':path==="/"?'<main style="padding:24px;overflow:auto;max-height:100vh;background:#091219;color:#eef7f6"><h1>Synexa AI councils</h1><p>'+escape(description)+'</p>'+ (await listPublic(db)).councils.map(c=>'<p><a style="color:#a8e4d7" href="/council/'+escape(c.slug)+'">'+escape(c.title)+'</a></p>').join("")+'</main>':"";
  const html=config.template.replace(/<title>[\s\S]*?<\/title>/i,"").replace(/<\/head>/i,()=>tags+"\n</head>").replace('<div id="root"></div>',()=>'<div id="root">'+content+'</div>');
  send(missing?404:200,"text/html",html);return true;
 };
}

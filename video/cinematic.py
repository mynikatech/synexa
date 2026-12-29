"""Photographed fictional roundtable camera package, version 1.

Every shot is keyed to the same physical avatar, never to a provider or a
mutable participant label. Geometry and character poses are still photographs.
"""
from functools import lru_cache
import json
import re
from PIL import Image, ImageDraw, ImageOps, ImageFilter
from debate_avatar import ROOT
from evidence_chart import draw_chart

CAST=json.loads((ROOT/"frontend/src/lib/cinematic-cast.json").read_text(encoding="utf-8"))
ASSETS=ROOT/"frontend/public/production/cinematic"

def validate_cinematic(script):
    speakers=script["speakers"]
    allowed=CAST.get(str(len(speakers)),[])
    moderator=next(s for s in speakers if s["id"]=="moderator")
    if (not allowed or script.get("presentation") not in ("debate","condensed","reel") or
        script.get("avatarLook","human")!="human" or moderator.get("avatarId")!="adrian" or
        set(s["avatarId"] for s in speakers)!=set(allowed)):
        raise ValueError("Cinematic roundtable requires its fixed photographed cast of three to nine speakers, including Adrian as moderator.")
    required=[*allowed,"overhead","wide","reverse"]+(["reaction"] if len(speakers)==4 else [])
    if any(not (ASSETS/str(len(speakers))/(s+".jpg")).is_file() for s in required):
        raise ValueError("Cinematic camera assets missing. Reinstall the current cinematic asset pack or choose another studio.")

def cinematic_camera(script,index,elapsed,length):
    """Establish the room once, then favor the actual speaking identity.
    Cut away at natural intervals, not on every caption page."""
    scene=script["scenes"][index]
    speaker=next(s for s in script["speakers"] if s["id"]==scene["speakerId"])
    active=speaker["avatarId"]
    if script.get("presentation")=="reel":
        if scene.get("chart") and length*.20<=elapsed<length*.83:return "chart"
        # A cold open on the host, then brisk direct speaker cuts.
        if index==0 and elapsed<.45:return "wide"
        if index==len(script["scenes"])-1 and elapsed>=max(length-.75,length*.7):return "wide"
        return active
    if index==0:
        if elapsed<min(1.4,length*.30):return "overhead"
        if elapsed<min(2.8,length*.55):return "wide"
    if scene.get("chart") and length*.23<=elapsed<length*.82:return "chart"
    if index==len(script["scenes"])-1 and elapsed>=max(length-.9,length*.65):
        return "wide" if len(script["speakers"]) not in (4,5) else "reverse"
    if length>=9:
        cycle=elapsed%12
        if 6.3<=cycle<7.8:
            return "reaction" if len(script["speakers"])==4 and active not in ("adrian","atlas") else ("overhead" if len(script["speakers"]) not in (4,5) else "reverse")
        if 10<=cycle<11.4:return "wide"
    return active

@lru_cache(maxsize=22)
def shot_image(count,shot):
    with Image.open(ASSETS/str(count)/(shot+".jpg")) as f:return f.convert("RGB")

def cinematic_frame(script,scene,speaker,index,total,caption,size,fonts,preview,shot):
    count=len(script["speakers"]);w,h=size;vertical=h>w
    bw,bh=(720,1280) if vertical else (1280,720)
    scale=w/bw;r=lambda a:round(a*scale)
    src=shot_image(count,"wide" if shot=="chart" else shot)
    # Frame the whole table for overhead/wide in any ratio; only close-ups crop.
    group=shot in ("wide","overhead","reaction","reverse","chart")
    if not vertical:
        im=ImageOps.fit(src,size,method=Image.Resampling.LANCZOS)
    else:
        im=ImageOps.fit(src,size,method=Image.Resampling.LANCZOS).filter(ImageFilter.GaussianBlur(r(32)))
        im=Image.blend(im,Image.new("RGB",size,"#081521"),.74)
        if group:
            camera=ImageOps.contain(src,(w,r(690)),Image.Resampling.LANCZOS)
            im.paste(camera,((w-camera.width)//2,r(275)))
        else:
            camera=ImageOps.fit(src,(w,r(790)),Image.Resampling.LANCZOS,centering=(.51,.39))
            im.paste(camera,(0,r(135)))
    if shot=="chart":draw_chart(im,scene["chart"],fonts)
    # Dark, small overlays keep the cinematic photography as the focus.
    ov=Image.new("RGBA",size);d=ImageDraw.Draw(ov)
    def text(x,y,val,sz,fill="#ffffff",bold=False,anchor="la",stroke=0):
        d.text((r(x),r(y)),val,font=fonts.get(sz*scale,bold),fill=fill,anchor=anchor,stroke_width=r(stroke),stroke_fill="#081521")
    def rect(x0,y0,x1,y1,color):
        d.rounded_rectangle(tuple(r(v) for v in (x0,y0,x1,y1)),radius=r(4),fill=color)
    hi=script["language"].strip().lower() in ("hi","hi-in","hindi","हिंदी","हिन्दी")
    text(34,25,"S Y N E X A",24,"#a5edf0",True,stroke=1)
    disclosure=("मूक पूर्वावलोकन" if preview else "एआई द्वारा वाचित संपादित प्रस्तुति") if hi else ("SILENT PREVIEW" if preview else "AI-NARRATED EDITED RECONSTRUCTION")
    text(bw-34,29,disclosure,13,anchor="ra",stroke=1)
    label="संचालक" if hi and speaker["id"]=="moderator" else speaker["label"]
    label_font=fonts.get(20*scale,True)
    while len(label)>1 and label_font.getlength(label)>r(bw-95):label=label[:-1]
    name=label.upper()
    rect(34,65,54+label_font.getlength(name)/scale,96,(8,21,33,220))
    text(44,70,name,20,"#a5edf0",True)
    # Title in portrait and at the opening overhead; never hide a face.
    promotional=script.get("presentation")=="reel"
    if (vertical and (not promotional or index==0)) or (index==0 and shot=="overhead"):
        title=script["title"]
        font=fonts.get((29 if vertical else 33)*scale,True)
        max_width=r(bw-90);lines=[];line=""
        for word in title.split():
            trial=(line+" "+word).strip()
            if font.getlength(trial)>max_width and line:lines.append(line);line=word
            else:line=trial
        if line:lines.append(line)
        lines=lines[:2]
        for j,line in enumerate(lines):
            while len(line)>1 and font.getlength(line)>max_width:line=line[:-1]
            y=(112+j*35 if vertical else 415+j*39)
            rect(bw/2-font.getlength(line)/scale/2-12,y-3,bw/2+font.getlength(line)/scale/2+12,y+39,(8,21,33,216))
            text(bw/2,y,line,29 if vertical else 33,bold=True,anchor="ma")
    if promotional and vertical and index>0 and shot!="chart":
        # Give the portrait close-up room to breathe above the caption.
        text(34,112,"DEBATE HIGHLIGHT",16,"#a5edf0",True,stroke=1)
    lines=caption.splitlines();spacing=39;f=fonts.get(31*scale)
    numeric=bool(re.search(r"\d+(?:\.\d+)?\s*(?:%|percent|million|billion|medals|years|प्रतिशत|लाख|करोड़|पदक|वर्ष)",caption,re.I))
    bottom=bh-(80 if vertical else 43)
    cap_height=len(lines)*spacing+20+(24 if numeric else 0)
    top=bottom-cap_height
    width=min(bw-64,max((f.getlength(line)/scale for line in lines),default=0)+36)
    if numeric:width=max(width,min(bw-64,465))
    rect((bw-width)/2,top,(bw+width)/2,bottom,(8,21,33,226))
    if numeric:
        text(bw/2,top+7,"चर्चा का आँकड़ा · स्वतंत्र पुष्टि नहीं" if hi else "DISCUSSION FIGURE · NOT INDEPENDENTLY VERIFIED",12,"#a5edf0",True,"ma")
    for j,line in enumerate(lines):
        text(bw/2,top+12+(24 if numeric else 0)+j*spacing,line,31,anchor="ma")
    return Image.alpha_composite(im.convert("RGBA"),ov).convert("RGB")

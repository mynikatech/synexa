"""Topic-aware promotional montage; illustrative local assets, no web fetching."""
from pathlib import Path
from functools import lru_cache
import base64
import io
import json
import math
import re
from PIL import Image, ImageDraw, ImageOps, ImageFilter, UnidentifiedImageError
from host_trailer import photo
from evidence_chart import draw_chart

ROOT=Path(__file__).resolve().parents[1]
PACKS={p["id"]:p for p in json.loads((ROOT/"frontend/src/lib/promo-catalog.json").read_text(encoding="utf-8"))}
ASSETS=ROOT/"frontend/public/production/promo"
BED=Path(__file__).resolve().parent/"assets/synexa-promo-bed.mp3"

def validate_promo(promo):
    if not isinstance(promo,dict) or not isinstance(promo.get("pack"),str) or promo["pack"] not in PACKS:
        raise ValueError("Unknown promotional visual pack.")
    images=promo.get("images",[])
    if not isinstance(images,list) or len(images)>4:raise ValueError("Choose up to four custom promotional images.")
    for value in images:
        try:
            if not isinstance(value,str) or len(value)>110000 or not re.fullmatch(r"data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}",value):raise ValueError()
            raw=base64.b64decode(value.split(",",1)[1],validate=True)
            with Image.open(io.BytesIO(raw)) as im:
                if im.format!="JPEG" or min(im.size)<1 or max(im.size)>720:raise ValueError()
                im.verify()
        except (ValueError,OSError,UnidentifiedImageError,Image.DecompressionBombError) as exc:
            raise ValueError("Invalid compressed JPEG promotional image.") from exc
    for name in PACKS[promo["pack"]]["images"]:
        if not (ASSETS/(name+".jpg")).is_file():raise ValueError("Missing promotional image assets. Reapply production update.")

@lru_cache(maxsize=20)
def topic_image(name):
    with Image.open(ASSETS/(name+".jpg")) as im:return im.convert("RGB")

def topic_photo(promo,i):
    custom=promo.get("images",[]); names=PACKS[promo["pack"]]["images"]
    # Use supplied topic imagery first, then curated illustrative B-roll.
    count=len(custom)+len(names)
    i=i%count
    if i<len(custom):
        with Image.open(io.BytesIO(base64.b64decode(custom[i].split(",",1)[1]))) as im:return im.convert("RGB")
    return topic_image(names[i-len(custom)])

def promo_shots(script,index):
    panel=[s for s in script["speakers"] if s["id"]!="moderator"]
    custom=bool(script["promo"].get("images"))
    # A world-affairs trailer without actual topic pictures should not imply
    # that unrelated stock street/city shots depict the event.
    abstract=script["promo"]["pack"] in ("world","general") and not custom
    if index==0:return [("host",None),("question",None)] if abstract else [("host",None),("topic",0),("topic",1)]
    if index==1:return [("host",None),("question",None)]
    if index==2:
        # Show all guests, two per frame on larger panels. Fill the upper
        # portrait canvas rather than laying out small horizontal tiles.
        n=1 if len(panel)<=4 else 2
        return [("cast",panel[i:i+n]) for i in range(0,len(panel),n)]
    if index==3:
        result=[("question",None),("host",None)] if abstract else [("topic",3),("host",None),("topic",4)]
        if script["scenes"][3].get("chart"):result[0]=("chart",3)
        return result
    return [("host",None)]

def promo_frame(script,scene,index,caption,size,fonts,shot,preview=False):
    w,h=size;scale=w/720;R=lambda n:round(n*scale)
    kind,data=shot
    host=next(s for s in script["speakers"] if s["id"]=="moderator")
    cinematic=script.get("studioId")=="cinematic"
    hi=script["language"].strip().lower() in ("hi","hi-in","hindi","हिंदी","हिन्दी")
    color="#FFD080" if kind in ("topic","chart") else "#9AEDE9"
    white="#F6F8F5"
    wide=kind in ("wide","overhead")
    def fit(src,rect,center=(.5,.4)):
        x,y,ww,hh=rect
        return ImageOps.fit(src,(R(ww),R(hh)),Image.Resampling.LANCZOS,centering=center)
    def speaker_photo(speaker):
        # The reusable individual portraits are framed for vertical video and
        # avoid the out-of-focus neighbor visible in some landscape shots.
        from host_trailer import human_image
        if script.get("avatarLook","human")=="human":return human_image(speaker["avatarId"])
        return photo(script,speaker)
    bg=Image.new("RGB",size,"#071626")
    if kind in ("topic","chart"):
        bg=fit(topic_photo(script["promo"],data),(0,0,720,1280))
    elif kind=="host":
        bg=fit(speaker_photo(host),(0,0,720,1280),(.5,.15))
    elif kind=="cast":
        if len(data)==1:
            bg=fit(speaker_photo(data[0]),(0,0,720,1280),(.5,.16))
        else:
            for j,speaker in enumerate(data):
                x=j*360
                bg.paste(fit(speaker_photo(speaker),(x,0,360,1280),(.5,.17)),(R(x),0))
            ImageDraw.Draw(bg).rectangle((R(358),0,R(362),h),fill="#8fe3e4")
    elif kind=="question":
        bg=Image.blend(fit(speaker_photo(host),(0,0,720,1280),(.5,.15)).filter(ImageFilter.GaussianBlur(R(38))),bg,.78)
        # Distinct topic words based strictly on the administrator's topic.
        # This is a typography graphic, not a map or an event photograph.
        d=ImageDraw.Draw(bg)
        d.rectangle((R(36),R(200),R(44),R(690)),fill="#9AEDE9")
        names=[n.upper() for n in ("Cuba","Ukraine","Taiwan") if re.search(r"\b"+n+r"\b",script["topic"],re.I)]
        if len(names)==3:
            for j,n in enumerate(names):
                d.text((R(72),R(232+j*125)),n,font=fonts.get(R(72),True),fill="#F6F8F5")
                d.rectangle((R(72),R(325+j*125),R(625),R(328+j*125)),fill="#355968")
        else:
            text=script["title"];f=fonts.get(R(60),True);words=text.split();lines=[];line=""
            for word in words:
                trial=(line+" "+word).strip()
                if line and f.getlength(trial)>R(570):lines.append(line);line=word
                else:line=trial
            if line:lines.append(line)
            for j,line in enumerate(lines[:5]):d.text((R(72),R(240+j*77)),line,font=f,fill="#F6F8F5")
    elif wide:
        # Legacy shot compatibility. No tiny grid of portraits.
        bg=fit(photo(script,host,kind) if cinematic else speaker_photo(host),(0,0,720,1280))
    # Darken only top and lower thirds; preserve the photograph faces.
    overlay=Image.new("RGBA",(1,h))
    pixels=[]
    for y in range(h):
        t=y/h;a=int(255*max(.58*math.exp(-t*12),.96*max(0,(t-.42)/.58)**1.35))
        pixels.append((3,13,25,a))
    overlay.putdata(pixels)
    bg=Image.alpha_composite(bg.convert("RGBA"),overlay.resize(size)).convert("RGB")
    d=ImageDraw.Draw(bg)
    def label(x,y,text,s,fill=white,bold=True,anchor="la"):
        d.text((R(x),R(y)),text,font=fonts.get(s*scale,bold),fill=fill,anchor=anchor)
    def headline(text,y,max_size=66,max_height=170):
        for s in range(max_size,18,-1):
            f=fonts.get(s*scale,True);lines=[];line=""
            for word in text.split():
                nxt=(line+" "+word).strip()
                if line and f.getlength(nxt)>R(628):lines.append(line);line=word
                else:line=nxt
            if line:lines.append(line)
            if len(lines)*s*1.10<=max_height and all(f.getlength(l)<=R(628) for l in lines):
                for j,l in enumerate(lines):label(44,y+j*s*1.10,l,s)
                return
        raise ValueError("Shorten the promotional headline.")
    label(44,56,"SYNEXA",28,"#9AEDE9");label(674,57,"AI COUNCIL",20,white,True,"ra")
    d.rectangle((R(44),R(99),R(158),R(102)),fill="#9AEDE9")
    if kind=="chart":
        chart=scene["chart"]
        if len(chart["values"])==1:
            # Single reported figure deserves a large type treatment, not a
            # mostly empty bar-chart panel. Keep the source and qualification.
            value=chart["values"][0];fig=f'{value["value"]:g} {chart["unit"]}'
            d.rounded_rectangle((R(42),R(315),R(678),R(795)),radius=R(10),fill="#091925",outline="#416374",width=R(2))
            def compact(txt,y,sz,fill=white,bold=True,max_width=584):
                f=fonts.get(sz*scale,bold)
                while f.getlength(txt)>R(max_width) and sz>13:
                    sz-=1;f=fonts.get(sz*scale,bold)
                d.text((R(64),R(y)),txt,font=f,fill=fill)
            compact(chart["title"],343,32)
            compact("DISCUSSION FIGURE • NOT INDEPENDENTLY VERIFIED",393,17,"#9AEDE9")
            compact(fig,468,105,color)
            compact(value["label"],607,34)
            if chart["unit"]=="%":
                d.rounded_rectangle((R(64),R(665),R(656),R(681)),radius=R(6),fill="#304451")
                if value["value"]>0:d.rounded_rectangle((R(64),R(665),R(64+592*value["value"]/100),R(681)),radius=R(6),fill=color)
            compact(chart["source"],726,22,"#B8CDD4",False)
        else:draw_chart(bg,chart,fonts)
    else:
        y=182 if wide else 790
        d.polygon([(R(44),R(y-25)),(R(117),R(y-25)),(R(105),R(y-16)),(R(44),R(y-16))],fill=color)
        text=scene["headline"]
        if kind=="cast":
            # Real aliases, not model/provider identities. Same count as source.
            if len(data)==1:
                label(44,718,data[0]["label"],32,color)
            elif len(data)>1:
                label(36,718,data[0]["label"],26,color)
                label(684,718,data[1]["label"],26,color,True,"ra")
        headline(text,y,max_size=60 if wide else 68)
    if caption:
        lines=caption.splitlines();sz=30;f=fonts.get(sz*scale)
        while sz>14 and (any(f.getlength(l)>R(600) for l in lines) or len(lines)*sz*1.14>148):
            sz-=1;f=fonts.get(sz*scale)
        height=len(lines)*sz*1.14+24;y0=1090-height
        d.rounded_rectangle((R(38),R(y0),R(682),R(1090)),radius=R(7),fill="#071725")
        for j,line in enumerate(lines):d.text((R(360),R(y0+12+(j+.5)*sz*1.14)),line,font=f,fill=white,anchor="mm")
    if preview:disclosure="SILENT PREVIEW"
    elif kind in ("topic","chart"):disclosure="ILLUSTRATIVE TOPIC IMAGERY"
    elif kind=="question":disclosure="COUNCIL QUESTION · NOT A VERIFIED EVENT REPORT"
    else:disclosure="AI-NARRATED EDITED RECONSTRUCTION"
    label(44,1132,disclosure,16,"#B9C8CF",False)
    return bg

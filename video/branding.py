"""Original Mynika Tech broadcast identity; offline, no user or provider names."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageOps
from cinematic import shot_image

INTRO_SECONDS = 6.5
REEL_OUTRO_SECONDS = 2.4
MUSIC = Path(__file__).resolve().parent / "assets" / "synexa-opening.mp3"

def brand_frame(script, size, fonts, stage, preview=False):
    w,h=size
    scale=w/(720 if h>w else 1280)
    portrait=h>w
    background=Image.new("RGB",size,"#071320")
    if portrait and stage=="outro" and script.get("reelStyle")=="cinematic-promo":
        d=ImageDraw.Draw(background)
        for r,color in ((190,"#1b5d64"),(252,"#16414c"),(312,"#17303b")):
            d.ellipse((w/2-r*scale,h*.42-r*scale,w/2+r*scale,h*.42+r*scale),outline=color,width=max(2,int(2*scale)))
        def center(y,text,sz,col="#F6F8F5",bold=True):
            f=fonts.get(sz*scale,bold)
            while f.getlength(text)>w*.85 and f.size>12:f=fonts.get(f.size*.91,bold)
            d.text((w/2,h*y),text,font=f,fill=col,anchor="mm")
        center(.32,"SYNEXA",100,"#9AEDE9")
        d.line((w*.25,h*.393,w*.75,h*.393),fill="#60b7ba",width=max(2,int(3*scale)))
        center(.44,"ONE QUESTION.",43);center(.49,"MANY MINDS.",43)
        d.rounded_rectangle((w*.12,h*.62,w*.88,h*.69),radius=6*scale,fill="#9AEDE9")
        hi=script["language"].strip().lower() in ("hi","hi-in","hindi","हिंदी","हिन्दी")
        center(.655,"सिनेक्सा पर पूरी चर्चा देखें" if hi else "WATCH THE FULL DEBATE",29,"#071320")
        center(.77,"A MYNIKA TECH PRODUCT",25,"#B9D8DF")
        center(.855,"SILENT PREVIEW" if preview else "AI-NARRATED PROMOTIONAL VIDEO",16,"#A4BBC8",False)
        return background

    if script.get("studioId")=="cinematic":
        shot={"question":"overhead","minds":"wide","title":"reverse","outro":"wide"}[stage]
        photo=shot_image(len(script["speakers"]),shot)
        if portrait:
            image=ImageOps.contain(photo,(w,int(h*.44)),Image.Resampling.LANCZOS)
            background.paste(image,((w-image.width)//2,int(h*.10)))
        else:
            background=ImageOps.fit(photo,size,Image.Resampling.LANCZOS)
    background=Image.blend(background,Image.new("RGB",size,"#071320"),.52 if stage in ("question","minds") else .65)
    d=ImageDraw.Draw(background)
    def line(y,text,sz,color="#f4f9ff",bold=True):
        font=fonts.get(sz*scale,bold)
        while font.getlength(text)>w*.86 and font.size>12:font=fonts.get(font.size*0.9,bold)
        d.text((w/2,h*y),text,font=font,fill=color,anchor="mm")
    d.line((w*.10,h*.10,w*.90,h*.10),fill="#85e9e9",width=max(2,round(3*scale)))
    line(.15,"M Y N I K A  T E C H",22,"#b9d8df")
    if stage in ("question","minds"):
        line(.51,"ONE QUESTION." if stage=="question" else "MANY MINDS.",66 if portrait else 80)
    else:
        line(.50,"SYNEXA",94 if portrait else 116,"#b4f5f2")
        line(.61,"One Question. Many Minds.",33 if portrait else 39)
        if stage=="outro":
            hi=script["language"].strip().lower() in ("hi","hi-in","hindi","हिंदी","हिन्दी")
            line(.72,("सिनेक्सा पर देखें" if hi else "VISIT SYNEXA • WATCH THE FULL DEBATE") if script.get("reelStyle") in ("host-trailer","cinematic-promo") else ("पूरी चर्चा देखें • अपनी राय दें" if hi else "Watch the full debate • Cast your vote"),27)
        line(.82,"A PRODUCT OF MYNIKA TECH",21,"#b9d8df")
    line(.94,"SILENT PREVIEW" if preview else "AI-NARRATED EDITED RECONSTRUCTION",15,"#a4bbc8",False)
    return background

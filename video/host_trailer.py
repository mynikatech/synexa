"""Portrait-first promotional trailer, with one host voice over four visual beats."""
from functools import lru_cache
import math
from PIL import Image,ImageDraw,ImageOps
from cinematic import shot_image
from debate_avatar import ROOT, avatar_id, portrait

@lru_cache(maxsize=24)
def human_image(avatar):
    with Image.open(ROOT/"frontend/public/production/humans"/(avatar+".png")) as f:
        src=f.convert("RGBA")
    background=Image.new("RGBA",src.size,"#203445")
    background.alpha_composite(src)
    return background.convert("RGB")

def photo(script,speaker,shot=None):
    if script.get("studioId")=="cinematic":
        return shot_image(len(script["speakers"]),shot or speaker["avatarId"])
    if script.get("avatarLook","human")=="human":
        try:return human_image(avatar_id(speaker))
        except OSError:pass
    return portrait(speaker,480,True)

def host_trailer_frame(script,scene,index,caption,size,fonts,preview=False,variant=0):
    w,h=size;scale=w/720;R=lambda v:round(v*scale)
    if h<=w:raise ValueError("The host trailer requires portrait orientation.")
    bg=Image.new("RGB",size,"#081522");d=ImageDraw.Draw(bg)
    cyan="#a4eeeb";white="#f0f8fb";muted="#a8bfcc"
    def label(x,y,text,sz,color=white,bold=True,anchor="la"):
        d.text((R(x),R(y)),text,font=fonts.get(sz*scale,bold),fill=color,anchor=anchor)
    def title(text,top=104,limit=126,max_size=49):
        for sz in range(max_size,15,-1):
            f=fonts.get(sz*scale,True);lines=[];line=""
            for word in text.split():
                nxt=(line+" "+word).strip()
                if line and f.getlength(nxt)>R(620):lines.append(line);line=word
                else:line=nxt
            if line:lines.append(line)
            if len(lines)*sz*1.15<=limit and all(f.getlength(l)<=R(620) for l in lines):
                for j,line in enumerate(lines):d.text((R(48),R(top+j*sz*1.15)),line,font=f,fill=white,anchor="la")
                return
        raise ValueError("Shorten the trailer headline to fit the portrait frame.")
    def image(src,rect,center=(.5,.4),contain=False):
        x,y,ww,hh=rect
        if contain:
            im=ImageOps.contain(src,(R(ww),R(hh)),Image.Resampling.LANCZOS)
            bg.paste(im,(R(x)+(R(ww)-im.width)//2,R(y)+(R(hh)-im.height)//2))
        else:
            bg.paste(ImageOps.fit(src,(R(ww),R(hh)),Image.Resampling.LANCZOS,centering=center),(R(x),R(y)))
    host=next(s for s in script["speakers"] if s["id"]=="moderator")
    panel=[s for s in script["speakers"] if s["id"]!="moderator"]
    hi=script["language"].strip().lower() in ("hi","hi-in","hindi","हिंदी","हिन्दी")
    label(48,47,"S Y N E X A",24,cyan)
    d.line((R(48),R(89),R(672),R(89)),fill="#41626f",width=R(2))
    title(scene["headline"],max_size=50 if index==0 else 46)
    if index==1:
        # Reveal all participants at once while ONLY the moderator narrates.
        cols=2 if len(panel)<=4 else 3;rows=math.ceil(len(panel)/cols)
        gap=12;tilew=(624-gap*(cols-1))/cols;tileh=(610-gap*(rows-1))/rows
        for n,guest in enumerate(panel):
            x=48+(n%cols)*(tilew+gap);y=238+(n//cols)*(tileh+gap)
            image(photo(script,guest),(x,y,tilew,tileh-37),(.5,.32))
            d.rectangle((R(x),R(y+tileh-37),R(x+tilew),R(y+tileh)),fill="#1c3444")
            name=guest["label"];f=fonts.get(23*scale,True)
            while f.getlength(name)>R(tilew-20) and f.size>R(12):f=fonts.get(f.size-1,True)
            while len(name)>1 and f.getlength(name)>R(tilew-20):name=name[:-1]
            d.text((R(x+10),R(y+tileh-31)),name,font=f,fill=white,anchor="la")
    elif index==2 and script.get("studioId")=="cinematic":
        image(photo(script,host,"overhead" if variant==0 else "wide"),(0,272,720,530),contain=True)
        label(48,820,"ONE QUESTION. MANY MINDS.",25,cyan)
    else:
        # Host close-up. The invitation remains a voiceover, not an implied recording.
        image(photo(script,host),(48,238,624,610),(.5,.30))
    if index==3:
        label(48,865,"SYNEXA",36,cyan)
    # Place captions well above the social-app controls. Keep text in a
    # dedicated region instead of overlaying faces or the CTA.
    d.rounded_rectangle((R(48),R(928),R(672),R(1101)),radius=R(12),fill="#142a39")
    lines=caption.splitlines();sz=31;f=fonts.get(sz*scale)
    while any(f.getlength(l)>R(588) for l in lines) or len(lines)*sz*1.20>149:
        sz-=1;f=fonts.get(sz*scale)
    for j,line in enumerate(lines):
        d.text((R(360),R(1014+(j-(len(lines)-1)/2)*sz*1.20)),line,font=f,fill=white,anchor="mm")
    label(48,1134,"SILENT PREVIEW" if preview else ("एआई वाचित संपादित प्रस्तुति" if hi else "AI-NARRATED PROMOTIONAL TRAILER"),15,muted)
    return bg

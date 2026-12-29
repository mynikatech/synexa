"""Synexa's offline debate set, active-speaker closeups and portrait reel layout."""
from PIL import Image, ImageDraw, ImageColor
import re
from debate_avatar import portrait, identity, PALETTE, STUDIOS

def studio_frame(script,scene,speaker,index,total,caption,size,fonts,preview,phase=0):
    hi=script["language"].strip().lower() in ("hi","hi-in","hindi","हिंदी","हिन्दी")
    w,h=size
    vertical=h>w
    bw,bh=(720,1280) if vertical else (1280,720)
    scale=w/bw
    r=lambda v:round(v*scale)
    studio=STUDIOS[script.get("studioId","arena")]
    bg=ImageColor.getrgb(studio["background"])
    accent=PALETTE[identity(speaker)]
    image=Image.new("RGB",size);d=ImageDraw.Draw(image)
    for y in range(h):
        f=y/h
        d.line((0,y,w,y),fill=tuple(min(255,int(c+f*17)) for c in bg))
    def coords(rect):return tuple(r(v) for v in rect)
    def rr(rect,fill,outline=None,rad=16,width=1):
        d.rounded_rectangle(coords(rect),radius=r(rad),fill=fill,outline=outline,width=max(1,r(width)))
    def text(x,y,value,sz,color="#f3f6fa",bold=False,anchor="la"):
        d.text((r(x),r(y)),value,font=fonts.get(sz*scale,bold),fill=color,anchor=anchor)
    def wrap(value,sz,maxwidth,maxlines,bold=False):
        f=fonts.get(sz*scale,bold);out=[];line=""
        for word in value.split():
            trial=(line+" "+word).strip()
            if f.getlength(trial)<=r(maxwidth):line=trial
            else:
                if line:out.append(line)
                line=word
                while f.getlength(line)>r(maxwidth) and len(line)>1:
                    k=len(line)-1
                    while k>1 and f.getlength(line[:k])>r(maxwidth):k-=1
                    out.append(line[:k]);line=line[k:]
        if line:out.append(line)
        if len(out)>maxlines:
            out=out[:maxlines];line=out[-1]
            while line and f.getlength(line+"…")>r(maxwidth):line=line[:-1]
            out[-1]=line+"…"
        return out
    def wrapped(x,y,value,sz,maxwidth,maxlines,color,bold=False,anchor="la"):
        for j,line in enumerate(wrap(value,sz,maxwidth,maxlines,bold)):text(x,y+j*sz*1.20,line,sz,color,bold,anchor)
    def img(s,x,y,side,active=False):
        image.paste(portrait(s,r(side),active),(r(x),r(y)))
    def waveform(x,y,width):
        # Stylized active-speaker pulse (not a claim of phoneme/lip sync).
        pattern=[.36,.72,.53,.92,.4,.79,.48,.95,.62,.34,.81,.52]
        for i,v in enumerate(pattern):
            v=pattern[(i+phase*3)%len(pattern)]
            hh=5+v*19;xx=x+i*width/len(pattern)
            rr((xx,y-hh/2,xx+width/len(pattern)*.44,y+hh/2),accent,rad=2)
    def participants(rect,others):
        x0,y0,x1,y1=rect
        if not others:return
        columns=min((4 if vertical else (4 if len(others)>4 else 2)),len(others))
        rows=(len(others)+columns-1)//columns
        gap=9
        cw=(x1-x0-(columns-1)*gap)/columns
        ch=(y1-y0-(rows-1)*gap)/rows
        for j,s in enumerate(others):
            x=x0+(j%columns)*(cw+gap);y=y0+(j//columns)*(ch+gap)
            rr((x,y,x+cw,y+ch),studio["panel"],"#344b60",rad=10)
            side=min(cw-14,ch-29,115)
            img(s,x+(cw-side)/2,y+5,side)
            wrapped(x+cw/2,y+ch-22,(("संचालक" if hi and s["id"]=="moderator" else s["label"])),12 if columns>=4 else 16,cw-10,1,"#c7d6e6",True,"ma")
    # Header
    rr((0,0,bw,5),accent,rad=0)
    text(28,23,"SYNEXA",26,"#a5edf0",True)
    text(bw-28,31,("प्रचार वीडियो" if hi else "SOCIAL REEL") if script.get("presentation")=="reel" else ("परिषद  •  " if hi else "COUNCIL  •  ")+str(scene["round"] or ("संचालक" if hi else "HOST")),16,"#9cb3c9",True,"ra")
    wrapped(28,65,script["title"],31 if vertical else 30,bw-56,2,"#f4f7ff",True)
    d.line(coords((28,137 if vertical else 139,bw-28,137 if vertical else 139)),fill="#31475c",width=max(1,r(1)))
    others=[s for s in script["speakers"] if s["id"]!=speaker["id"]]
    promo=script.get("presentation")=="reel"
    if vertical and promo and index==total-1:
        # Purpose-built branded end card rather than another panel cut.
        rr((28,151,692,920),studio["panel"],accent,rad=24,width=2)
        text(360,190,"SYNEXA",62,"#a5edf0",True,"ma")
        wrapped(360,275,("एक सवाल।" if hi else "ONE QUESTION."),45,620,1,"#edf6fd",True,"ma")
        wrapped(360,335,("अनेक विचार।" if hi else "MANY MINDS."),45,620,1,accent,True,"ma")
        participants((44,426,676,682),script["speakers"])
        wrapped(360,722,("आपकी क्या राय है?" if hi else "WHAT'S YOUR VERDICT?"),40,620,2,"#f6fbff",True,"ma")
        wrapped(360,827,("सिनेक्सा पर पूरी चर्चा देखें" if hi else "Watch the full council on Synexa"),24,615,2,"#b5d9e3",True,"ma")
        capbox=(28,936,692,1191)
        disclosure_y=1215
    elif vertical and promo and index==0:
        # Hook: large moderator close-up and actual council question.
        rr((28,151,692,920),studio["panel"],accent,rad=24,width=2)
        text(360,184,("आज का सवाल" if hi else "THE QUESTION"),19,accent,True,"ma")
        wrapped(360,226,script["title"],42,620,3,"#f4f7ff",True,"ma")
        img(speaker,151,397,418,True)
        text(360,830,("संचालक" if hi else "Moderator"),30,"#f4f7ff",True,"ma")
        if not preview:waveform(272,885,176)
        capbox=(28,936,692,1191)
        disclosure_y=1215
    elif vertical:
        # Reel/portrait: larger close-up with other members in the panel below.
        card=(28,151,692,648)
        rr(card,studio["panel"],accent,rad=20,width=2)
        img(speaker,160,167,400,True)
        wrapped(360,578,("संचालक" if hi and speaker["id"]=="moderator" else speaker["label"]),32,620,1,"#f6fbff",True,"ma")
        if not preview:waveform(274,635 if hi else 626,172)
        else:text(360,620,("पूर्वावलोकन" if hi else "PREVIEW"),16,accent,True,"ma")
        participants((28,663,692,822),others)
        wrapped(360,839,scene["headline"],32,650,2,accent,True,"ma")
        capbox=(28,936,692,1191)
        disclosure_y=1215
    else:
        # Main set: active guest on the left, remaining panel on the right.
        rr((28,150,500,532),studio["panel"],accent,rad=18,width=2)
        img(speaker,121,158,286,True)
        wrapped(264,451,("संचालक" if hi and speaker["id"]=="moderator" else speaker["label"]),32,432,1,"#f6fbff",True,"ma")
        if not preview:waveform(174,513 if hi else 502,180)
        else:text(264,496,("पूर्वावलोकन" if hi else "PREVIEW"),15,accent,True,"ma")
        text(525,158,("परिषद की चर्चा" if hi else "COUNCIL DISCUSSION"),15,"#9eb7cc",True)
        wrapped(525,186,scene["headline"],31,724,2,"#f4f7ff",True)
        participants((525,267,1252,532),others)
        capbox=(28,545,1252,663)
        disclosure_y=680
    # Exact textual figures from the visible subtitle are accented, not fabricated charts.
    numeric=re.search(r"\b\d+(?:\.\d+)?\s*(?:percent|%|million|billion|medals|years)\b",caption,re.I)
    rr(capbox,"#101c2c","#36536d",rad=15)
    if numeric:
        text(capbox[0]+14,capbox[1]+6,("चर्चा का आँकड़ा · स्वतंत्र पुष्टि नहीं" if hi else "DISCUSSION FIGURE · NOT INDEPENDENTLY VERIFIED"),12,accent,True)
    cap_font=fonts.get(31*scale)
    lines=caption.splitlines();spacing=37
    available=capbox[3]-capbox[1]-(24 if numeric else 0)
    y=capbox[1]+(24 if numeric else 0)+(available-len(lines)*spacing)/2
    for line in lines:
        d.text((r(bw/2),r(y)),line,font=cap_font,fill="#f0f6ff",anchor="ma");y+=spacing
    text(28,disclosure_y,("मूक पूर्वावलोकन" if hi else "SILENT PREVIEW") if preview else ("एआई द्वारा वाचित संपादित प्रस्तुति" if hi else "AI-NARRATED EDITED RECONSTRUCTION"),14,"#a7bbce",True)
    text(bw-28,disclosure_y,f"{index+1}/{total}",14,"#a7bbce",True,"ra")
    rr((28,bh-13,bw-28,bh-9),"#35475a",rad=2)
    rr((28,bh-13,28+(bw-56)*(index+1)/total,bh-9),accent,rad=2)
    return image

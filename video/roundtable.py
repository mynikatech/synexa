"""Continuous physical set and camera coverage for the Synexa debate.
The same cast and seating geometry are used for every turn. No lip-sync claims.
"""
from functools import lru_cache
import re
from PIL import Image, ImageDraw, ImageColor, ImageFilter
from debate_avatar import ROOT, avatar_id, identity, PALETTE, STUDIOS, portrait, mix

WORLD=(1280,720)

def seating(speakers):
    """Moderator in the middle; guests alternate left/right, never move seats."""
    host=next(s for s in speakers if s["id"]=="moderator")
    guests=[s for s in speakers if s["id"]!="moderator"]
    ordered=list(reversed(guests[::2]))+[host]+guests[1::2]
    n=len(ordered)
    step=min(235,1080/max(1,n-1))
    width=min(248,step+17)
    return {s["id"]:(640+(i-(n-1)/2)*step, 337+33*abs(i-(n-1)/2)/max(1,(n-1)/2), width) for i,s in enumerate(ordered)}

def camera_for_turn(script,index,elapsed,length):
    """Wide at start/end, deliberate cuts, not a flickering thumbnail slideshow."""
    if index==0 or index==len(script["scenes"])-1 or length<5 or elapsed<2.2 or elapsed>=length-1.1:
        return "wide"
    if int((elapsed-2.2)//8)%2: return "wide"
    scene=script["scenes"][index]
    prev=script["scenes"][index-1]
    seats=seating(script["speakers"])
    if scene.get("round",0) and scene["round"]>=2 and prev["speakerId"]!=scene["speakerId"] and abs(seats[prev["speakerId"]][0]-seats[scene["speakerId"]][0])<410:
        return "pair"
    return "medium"

@lru_cache(maxsize=32)
def _cached_sprite(name,look):
    avatar={"id":name,"avatarId":name}
    path=ROOT/"frontend/public/production/humans"/(name+".png")
    if look=="human":
        if not path.is_file(): raise ValueError("Human cast assets missing; reinstall the production patch or choose Android cast.")
        with Image.open(path) as f: return f.convert("RGBA")
    im=portrait(avatar,480,True).convert("RGBA")
    index=identity(avatar);m=Image.new("L",(480,480));d=ImageDraw.Draw(m)
    shoulder=43+(index%3)*12;wide=10*(index%4);top=72+8*(index%3);x0=122-wide;x1=358+wide
    d.polygon([(shoulder,480),(70,419),(151,371),(192,352),(194,314),(x0+10,269),(x0-14,246),(x0-14,173),(x0,top+38),(x0+35,top),(x1-35,top),(x1,top+38),(x1+14,173),(x1+14,246),(x1-10,269),(286,314),(288,352),(329,371),(410,419),(480-shoulder,480)],fill=255)
    if index%4==1:d.rectangle((235,top-27,245,top),fill=255);d.ellipse((230,top-30,250,top-13),fill=255)
    im.putalpha(m);return im.crop((0,25,480,480))

@lru_cache(maxsize=8)
def backdrop(studio_id):
    studio=STUDIOS[studio_id];base=ImageColor.getrgb(studio["background"]);panel=studio["panel"]
    im=Image.new("RGB",WORLD);d=ImageDraw.Draw(im)
    for y in range(720):
        d.line((0,y,1280,y),fill=mix(base,"#2c4a59",.48*(1-y/720)))
    glow=Image.new("RGB",WORLD);g=ImageDraw.Draw(glow)
    g.ellipse((290,-160,990,580),fill="#286477")
    im=Image.blend(im,glow.filter(ImageFilter.GaussianBlur(100)),.3);d=ImageDraw.Draw(im)
    # Lit architectural recess, side acoustic panels and stage floor.
    d.rounded_rectangle((245,38,1035,387),radius=65,fill=panel,outline="#406071",width=2)
    d.rounded_rectangle((264,56,1016,370),radius=56,outline="#4b8b95",width=3)
    for x in list(range(25,225,25))+list(range(1060,1260,25)):
        d.rounded_rectangle((x,44,x+10,390),radius=5,fill=mix(base,"#6c8492",.29))
    d.rectangle((0,395,1280,720),fill="#101a24")
    for x in range(-800,2100,155):d.line((640+(x-640)*.19,395,x,720),fill="#1c303a",width=1)
    for y in (450,515,600,705):d.line((0,y,1280,y),fill="#1e303c",width=1)
    return im

def stage(script,speaker,fonts,preview,phase):
    im=backdrop(script.get("studioId","arena")).copy();d=ImageDraw.Draw(im)
    seats=seating(script["speakers"]);look=script.get("avatarLook","human")
    hi=script["language"].strip().lower() in ("hi","hi-in","hindi","हिंदी","हिन्दी")
    def label(s):return "संचालक" if hi and s["id"]=="moderator" else s["label"]
    # Chairs are fixed with modest foreshortening; visible behind the seated people.
    order=sorted(script["speakers"],key=lambda s:seats[s["id"]][1])
    for s in order:
        x,y,sw=seats[s["id"]];active=s["id"]==speaker["id"];accent=PALETTE[identity(s)]
        d.rounded_rectangle((x-sw*.49,y-133,x+sw*.49,y+124),radius=28,fill="#17232e",outline="#44535d",width=3)
        d.rounded_rectangle((x-sw*.43,y-121,x+sw*.43,y+108),radius=25,fill="#263340")
    d=ImageDraw.Draw(im)
    # Elliptical table surface ties the entire cast together.
    d.ellipse((54,384,1226,676),fill="#080e15")
    d.ellipse((48,350,1232,641),fill="#293b47",outline="#506f7c",width=3)
    d.ellipse((48,345,1232,599),fill="#172a36",outline="#5b7883",width=3)
    d.ellipse((75,359,1205,577),outline="#385564",width=2)
    d.arc((50,346,1230,599),8,172,fill="#81b8c0",width=3)
    # Render seated sprites after the table so their forearms rest on it.
    for s in order:
        x,y,sw=seats[s["id"]];active=s["id"]==speaker["id"];accent=PALETTE[identity(s)]
        person=_cached_sprite(avatar_id(s),look)
        # Each person is waist-up behind the common table, scaled to the seat.
        target_w=round(sw*1.06);target_h=round(target_w*person.height/person.width)
        person=person.resize((target_w,target_h),Image.Resampling.LANCZOS)
        top=round(y+110-target_h)
        im.paste(person,(round(x-target_w/2),top),person)
    # One microphone and nameplate per physical seat.
    for s in order:
        x,y,sw=seats[s["id"]];active=s["id"]==speaker["id"];accent=PALETTE[identity(s)]
        desk_y=round(y+122)
        d.ellipse((x-16,desk_y+7,x+16,desk_y+18),fill="#0b1219",outline="#526d78")
        d.line((x,desk_y+8,x+7,desk_y-24),fill="#84939e",width=3)
        d.rounded_rectangle((x+1,desk_y-32,x+15,desk_y-18),radius=5,fill="#273440",outline="#5a717c")
        lamp=accent if active and not preview else "#435460"
        d.ellipse((x+5,desk_y-29,x+11,desk_y-23),fill=lamp)
        # Pulse is a visible microphone meter, not a simulated mouth.
        if active and not preview:
            for k in range(5):
                hh=[5,10,16,11,6][(k+phase)%5]
                d.rounded_rectangle((x-15+k*7,desk_y+25-hh,x-11+k*7,desk_y+25),radius=2,fill=accent)
        name=label(s);font=fonts.get(17 if len(order)>6 else 22,True)
        while len(name)>1 and font.getlength(name)>sw-15:name=name[:-1]
        d.text((x,desk_y+27),name,font=font,fill=accent if active else "#d5e4e9",anchor="ma")
    return im

def crop_camera(im,script,speaker,shot,index):
    if shot=="wide":return im
    seats=seating(script["speakers"]);x,y,sw=seats[speaker["id"]]
    if shot=="pair":
        prior=script["scenes"][max(0,index-1)]["speakerId"]
        px=seats[prior][0];x=(x+px)/2;width=max(730,abs(px-seats[speaker["id"]][0])+sw*2.1)
    else:width=max(690,sw*2.9)
    width=min(1280,width);left=max(0,min(1280-width,x-width/2))
    height=width*720/1280
    top=max(0,min(720-height,55))
    return im.crop((round(left),round(top),round(left+width),round(top+height))).resize(WORLD,Image.Resampling.LANCZOS)

def roundtable_frame(script,scene,speaker,index,total,caption,size,fonts,preview,phase=0,shot="wide"):
    """Broadcast overlay after camera crop: readable branding and captions."""
    w,h=size;vertical=h>w;bw,bh=(720,1280) if vertical else WORLD
    scale=w/bw;r=lambda a:round(a*scale)
    accent=PALETTE[identity(speaker)];hi=script["language"].strip().lower() in ("hi","hi-in","hindi","हिंदी","हिन्दी")
    wide=stage(script,speaker,fonts,preview,phase)
    cam=crop_camera(wide,script,speaker,shot,index)
    im=Image.new("RGB",size,"#0b1520");d=ImageDraw.Draw(im)
    def rect(box,fill,outline=None,rad=0):
        d.rounded_rectangle(tuple(r(a) for a in box),radius=r(rad),fill=fill,outline=outline,width=max(1,r(1)))
    def text(x,y,val,sz,fill="#e7eff4",bold=False,anchor="la"):
        d.text((r(x),r(y)),val,font=fonts.get(sz*scale,bold),fill=fill,anchor=anchor)
    def title_lines(val,sz,width,max_lines):
        font=fonts.get(sz*scale,True);lines=[];line=""
        for word in val.split():
            attempt=(line+" "+word).strip()
            if font.getlength(attempt)>r(width) and line:lines.append(line);line=word
            else:line=attempt
        if line:lines.append(line)
        lines=lines[:max_lines]
        for j,ln in enumerate(lines):
            while len(ln)>1 and font.getlength(ln)>r(width):ln=ln[:-1]
            text(24,57+j*sz*1.15,ln,sz,bold=True)
    # Keep subtitles outside the moving image. Portrait uses an active camera
    # plus a wide cut of the identical set, never rearranging participants.
    if vertical:
        upper=crop_camera(wide,script,speaker,"medium" if shot=="wide" else shot,index)
        im.paste(upper.resize((w,r(405)),Image.Resampling.LANCZOS),(0,r(148)))
        im.paste(wide.resize((w,r(405)),Image.Resampling.LANCZOS),(0,r(563)))
        caption_box=(22,990,698,1210);bottom=1230
    else:
        im.paste(cam.resize((w,r(720)),Image.Resampling.LANCZOS),(0,r(0)))
        caption_box=(24,548,1256,662);bottom=680
    d=ImageDraw.Draw(im)
    rect((0,0,bw,132 if vertical else 124),"#0a1520")
    text(24,18,"SYNEXA",26,"#a5edf0",True)

    title_lines(script["title"],30 if vertical else 27,bw-48,2)
    # Name of the current voice, not a fabricated lower-third claim.
    name="संचालक" if hi and speaker["id"]=="moderator" else speaker["label"]
    label_font=fonts.get(15*scale,True)
    while len(name)>1 and label_font.getlength(name)>r(bw-275):name=name[:-1]
    text(bw-24,23,name+(" · बोल रहे हैं" if hi else " · SPEAKING"),15,accent,True,"ra")
    rect(caption_box,"#12212b","#344d5d",12)
    # Preserve the prior renderer's explicit caution for numerical claims.
    numeric=bool(re.search(r"\d+(?:\.\d+)?\s*(?:%|percent|million|billion|medals|years|प्रतिशत|लाख|करोड़|पदक|वर्ष)",caption,re.I))
    inset=22 if numeric else 0
    if numeric:text(caption_box[0]+12,caption_box[1]+5,"चर्चा का आँकड़ा · स्वतंत्र पुष्टि नहीं" if hi else "DISCUSSION FIGURE · NOT INDEPENDENTLY VERIFIED",12,accent,True)
    lines=caption.splitlines();spacing=38
    for j,line in enumerate(lines):
        text(bw/2,caption_box[1]+inset+(caption_box[3]-caption_box[1]-inset-len(lines)*spacing)/2+j*spacing,line,31,anchor="ma")
    text(22,bottom,"मूक पूर्वावलोकन" if preview and hi else "SILENT PREVIEW" if preview else "एआई द्वारा वाचित संपादित प्रस्तुति" if hi else "AI-NARRATED EDITED RECONSTRUCTION",14,"#b5c6ce",True)
    text(bw-22,bottom,f"{index+1}/{total}",14,"#b5c6ce",True,"ra")
    rect((22,bh-12,bw-22,bh-8),"#30404a",rad=2);rect((22,bh-12,22+(bw-44)*(index+1)/total,bh-8),accent,rad=2)
    return im

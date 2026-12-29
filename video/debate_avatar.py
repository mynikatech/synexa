"""Original, versioned starter portraits. No network or third-party artwork."""
import json
from functools import lru_cache
from pathlib import Path
from PIL import Image, ImageDraw, ImageColor, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
CATALOG = json.loads((ROOT / "frontend/src/lib/production-catalog.json").read_text(encoding="utf-8"))
AVATARS = {a["id"]: a for a in CATALOG["avatars"]}
VOICES = {v["id"]: v for v in CATALOG["voices"]}
STUDIOS = {s["id"]: s for s in CATALOG["studios"]}
PALETTE = [a["color"] for a in CATALOG["avatars"]]

def identity(speaker):
    selected = speaker.get("avatarId")
    if selected in AVATARS:
        return list(AVATARS).index(selected)
    key = speaker["id"]
    if key == "moderator":
        return 0
    if key.startswith("participant-") and key[12:].isdigit():
        return int(key[12:]) % len(PALETTE)
    return sum(map(ord, key)) % (len(PALETTE)-1)+1

def avatar_id(speaker):
    return list(AVATARS)[identity(speaker)]

def mix(a, b, t):
    a=ImageColor.getrgb(a) if isinstance(a,str) else a
    b=ImageColor.getrgb(b) if isinstance(b,str) else b
    return tuple(round(x*(1-t)+y*t) for x,y in zip(a,b))

@lru_cache(maxsize=16)
def create_portrait(index):
    """Render separate original android busts with individual silhouettes and hardware."""
    accent=PALETTE[index]; im=Image.new("RGB",(480,480)); d=ImageDraw.Draw(im)
    for y in range(480):
        color=mix("#09101e",mix("#263846",accent,.20),y/479)
        d.line((0,y,480,y),fill=color)
    glow=Image.new("RGB",im.size); gd=ImageDraw.Draw(glow)
    gd.ellipse((87,50,393,402), fill=mix("#000000",accent,.42))
    im=Image.blend(im,glow.filter(ImageFilter.GaussianBlur(53)),.34); d=ImageDraw.Draw(im)
    d.ellipse((63,42,417,396),outline=mix("#13253a",accent,.40),width=2)
    d.arc((45,22,435,412),-75,80,fill=accent,width=3)
    d.arc((45,22,435,412),105,250,fill=mix(accent,"#172b3d",.55),width=2)
    # Angular torso and collar, layered metallic face plates, distinct head silhouette.
    shoulder=43+(index%3)*12
    d.polygon([(shoulder,480),(70,419),(151,371),(192,352),(288,352),(329,371),(410,419),(480-shoulder,480)],fill="#172333",outline=accent,width=3)
    d.polygon([(84,480),(99,420),(175,395),(240,449),(305,395),(381,420),(396,480)],fill="#33465c")
    d.polygon([(175,395),(192,352),(288,352),(305,395),(240,432)],fill="#111d2b",outline=mix(accent,"#162837",.45),width=3)
    d.rounded_rectangle((194,314,286,386),radius=17,fill="#526575",outline="#7891a3",width=2)
    for y in range(327,373,10):d.line((207,y,273,y),fill="#1c2937",width=3)
    wide=10*(index%4); top=72+8*(index%3)
    x0=122-wide;x1=358+wide
    shell=mix("#68798a",accent,.22); highlight=mix("#c3d7e3",accent,.18)
    if index%3==0:
        outline=[(x0,top+38),(x0+35,top),(x1-35,top),(x1,top+38),(x1-10,269),(302,330),(178,330),(x0+10,269)]
    elif index%3==1:
        outline=[(x0,top+65),(x0+20,top+15),(175,top),(305,top),(x1-20,top+15),(x1,top+65),(x1-19,273),(294,336),(186,336),(x0+19,273)]
    else:
        outline=[(x0,top+35),(181,top),(299,top),(x1,top+35),(x1,250),(317,292),(282,338),(198,338),(163,292),(x0,250)]
    d.polygon(outline,fill=shell,outline=accent,width=4)
    d.polygon([(x0+9,top+40),(179,top+10),(301,top+10),(x1-9,top+40),(315,top+82),(165,top+82)],fill=highlight)
    d.polygon([(165,top+82),(315,top+82),(330,169),(150,169)],fill=mix(shell,"#1d2f42",.26))
    d.rounded_rectangle((x0-14,173,x0+15,246),radius=12,fill="#1a293a",outline=accent,width=3)
    d.rounded_rectangle((x1-15,173,x1+14,246),radius=12,fill="#1a293a",outline=accent,width=3)
    visor=(x0+20,166,x1-20,229)
    d.rounded_rectangle(visor,radius=16 if index%2==0 else 8,fill="#081523",outline=mix(accent,"#233346",.5),width=3)
    if index in (2,7,10):
        d.rounded_rectangle((x0+37,188,x1-37,204),radius=6,fill=accent)
    else:
        for x in (184,296):
            if index%3==1:
                d.ellipse((x-17,177,x+17,211),fill=mix(accent,"#172b3d",.4),outline=accent,width=3)
                d.ellipse((x-7,187,x+7,201),fill="#e2f9ff")
            else:
                d.rounded_rectangle((x-19,184,x+19,204),radius=6,fill=accent)
                d.line((x-13,188,x+13,188),fill="#e8fcff",width=2)
    d.polygon([(x0+18,234),(179,238),(202,307),(178,314),(x0+24,266)],fill=mix(shell,"#111a29",.23))
    d.polygon([(x1-18,234),(301,238),(278,307),(302,314),(x1-24,266)],fill=mix(shell,"#111a29",.23))
    d.polygon([(224,225),(256,225),(268,260),(240,272),(212,260)],fill=highlight)
    d.rounded_rectangle((192,276,288,306),radius=9,fill="#152233",outline=mix(accent,"#263746",.48),width=2)
    for x in range(204,281,12):d.line((x,286,x,297),fill=accent,width=3)
    if index%4==0:
        d.polygon([(229,top+4),(251,top+4),(245,top+52),(235,top+52)],fill=accent)
    elif index%4==1:
        d.line((240,top,240,top-23),fill=accent,width=4);d.ellipse((233,top-30,247,top-16),fill=accent)
    elif index%4==2:
        for x in (165,315):d.polygon([(x-13,top+4),(x,top-15),(x+13,top+4)],fill=accent)
    else:
        d.ellipse((226,top+19,254,top+47),outline=accent,width=4)
    d.ellipse((219,430,261,472),fill="#122436",outline=accent,width=3)
    d.line((229,451,251,451),fill=accent,width=5)
    return im

def portrait(speaker, size, active=False):
    index=identity(speaker)
    # Read bundled asset, with deterministic generator as a recovery path.
    filename=ROOT/"frontend/public/production/avatars"/(avatar_id(speaker)+".png")
    if filename.is_file():
        with Image.open(filename) as file: im=file.convert("RGB")
    else: im=create_portrait(index).copy()
    im=im.resize((size,size),Image.Resampling.LANCZOS)
    if not active:im=Image.blend(im,Image.new("RGB",im.size,"#101928"),.16)
    return im

if __name__=="__main__":
    folder=ROOT/"frontend/public/production/avatars"
    folder.mkdir(parents=True,exist_ok=True)
    for i,a in enumerate(AVATARS):
        create_portrait(i).save(folder/(a+".png"),optimize=True)

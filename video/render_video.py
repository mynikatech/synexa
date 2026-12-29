#!/usr/bin/env python3
"""Render a public Synexa video script to H.264/AAC MP4 (offline).
No council backups, network calls, or API keys are required.
"""
from __future__ import annotations

import argparse
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass

from PIL import Image, ImageDraw, ImageFont, features
from debate_avatar import portrait as portrait_avatar, identity, PALETTE, AVATARS, VOICES, STUDIOS, CATALOG, avatar_id
from neural_voice import kokoro_narration
from debate_studio import studio_frame
from roundtable import roundtable_frame, camera_for_turn
from evidence_chart import validate_chart
from cinematic import cinematic_camera, cinematic_frame, validate_cinematic
from branding import INTRO_SECONDS, REEL_OUTRO_SECONDS, MUSIC, brand_frame
from host_trailer import host_trailer_frame
from cinematic_promo import promo_frame,promo_shots,validate_promo,BED

ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
FPS = 30
COLORS = ["#8de8ea", "#a7b9ff", "#e1b5f9", "#ffce8e", "#a9e1bb", "#f5a4aa", "#9ad8fd", "#d4db94", "#e7b8a2"]


def require_text(obj, key, max_len):
    value = obj.get(key)
    if not isinstance(value, str) or not value.strip() or len(value) > max_len:
        raise ValueError(f"Invalid {key} (maximum {max_len} characters).")
    return value


def valid_id(value):
    return isinstance(value, str) and ID.fullmatch(value)


def read_script(path: Path):
    with path.open(encoding="utf-8-sig") as f:
        script = json.load(f)
    if not isinstance(script, dict) or script.get("format") != "synexa-video-script" or type(script.get("schema")) is not int or script["schema"] != 1:
        raise ValueError("Export a Synexa video script (not the private council backup).")
    for field, limit in [("councilReference",100),("title",200),("topic",5000),("language",100)]:
        require_text(script, field, limit)
    if script.get("layout") not in ("landscape", "portrait"):
        raise ValueError("Choose landscape or portrait.")
    presentation=script.get("presentation","recap")
    if presentation not in ("debate","condensed","recap","reel") or (presentation=="reel" and script["layout"]!="portrait") or (presentation=="condensed" and script["layout"]!="landscape"):
        raise ValueError("Invalid presentation or reel layout.")
    if script.get("avatarLook","human" if presentation in ("debate","condensed","reel") else "android") not in ("human","android"):
        raise ValueError("Unknown cast appearance.")
    if script.get("studioId","arena") not in STUDIOS or script.get("catalogVersion",1)!=CATALOG["version"]:
        raise ValueError("Unknown production assets.")
    if not isinstance(script.get("speakers"), list) or not 2 <= len(script["speakers"]) <= 9:
        raise ValueError("Expected 2–9 speakers.")
    speakers = {}
    for index,speaker in enumerate(script["speakers"]):
        if not isinstance(speaker, dict) or not valid_id(speaker.get("id")) or speaker["id"] in speakers or type(speaker.get("voice")) is not int or not 0 <= speaker["voice"] <= 8:
            raise ValueError("Invalid or duplicate speaker.")
        require_text(speaker,"label",100)
        # Legacy JSON receives the versioned starter defaults without changing council data.
        speaker.setdefault("avatarId", CATALOG["avatars"][index]["id"])
        speaker.setdefault("voiceId", CATALOG["voices"][index]["id"])
        speaker.setdefault("speed", VOICES.get(speaker["voiceId"],{}).get("speed",1.0))
        if speaker["avatarId"] not in AVATARS or speaker["voiceId"] not in VOICES or type(speaker["speed"]) not in (int,float) or not .85<=speaker["speed"]<=1.15:
            raise ValueError("Invalid avatar, voice or speech pace.")
        speakers[speaker["id"]] = speaker
    if len({s["avatarId"] for s in speakers.values()})!=len(speakers) or len({VOICES[s["voiceId"]]["model"] for s in speakers.values()})!=len(speakers):
        raise ValueError("Choose distinct avatars and actual neural voices for every speaker.")
    if "moderator" not in speakers:
        raise ValueError("Moderator is required.")
    if not isinstance(script.get("scenes"), list) or not 1 <= len(script["scenes"]) <= 60:
        raise ValueError("Expected 1–60 video scenes.")
    ids = set()
    for scene in script["scenes"]:
        if not isinstance(scene, dict) or not valid_id(scene.get("id")) or scene["id"] in ids or scene.get("speakerId") not in speakers:
            raise ValueError("Invalid scene ID or speaker.")
        ids.add(scene["id"])
        require_text(scene,"headline",180)
        narration=require_text(scene,"narration",2000)
        if re.search(r"\[Review required:|SYNEXA\s+Council\s*[-—–:]?\s*SYN-\d+|independently determine your position|begin administrator-supplied evidence|target length:\s*\d|(?:^|[.!?।॥]\s+|\n\s*)\d+[.)]\s*$",narration,re.I):
            raise ValueError("Remove council metadata, incomplete headings or review placeholders from narration.")
        if scene.get("delivery","auto") not in ("auto","measured","challenging","reflective","energetic"):raise ValueError("Unknown scene delivery style.")
        if "chart" in scene:
            if script.get("studioId")!="cinematic" and script.get("reelStyle")!="cinematic-promo":raise ValueError("Evidence chart requires cinematic roundtable.")
            validate_chart(scene["chart"])
        round_no = scene.get("round")
        if round_no is not None and (type(round_no) is not int or not 1 <= round_no <= 5):
            raise ValueError("Invalid scene round.")
        if round_no is None and scene["speakerId"] != "moderator":
            raise ValueError("Participant scenes require an original round.")
    style=script.get("reelStyle")
    if style is not None and (style not in ("host-trailer","cinematic-promo") or presentation!="reel" or len(script["scenes"])!=(4 if style=="host-trailer" else 5) or any(s["speakerId"]!="moderator" or s.get("round") is not None or ("chart" in s and (style!="cinematic-promo" or i!=3)) for i,s in enumerate(script["scenes"]))):
        raise ValueError("A cinematic promo requires five moderator-only scenes (legacy trailer: four), with optional chart in beat four.")
    if style=="cinematic-promo":validate_promo(script.get("promo"))
    elif "promo" in script:raise ValueError("Promotional visuals require a cinematic promo.")
    if script.get("studioId")=="cinematic": validate_cinematic(script)
    return script, speakers


def run(args, cwd=None):
    result = subprocess.run([str(a) for a in args], cwd=cwd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if result.returncode:
        raise RuntimeError(f"{Path(str(args[0])).name} failed: {result.stderr.strip()[-1400:]}")
    return result.stdout


def audio_duration(path):
    raw = run(["ffprobe","-v","error","-select_streams","a:0","-show_entries","stream=codec_type,duration:format=duration","-of","json",str(path)])
    data = json.loads(raw)
    streams = data.get("streams",[])
    if not streams or streams[0].get("codec_type") != "audio":
        raise ValueError(f"No audio track: {path.name}")
    duration = streams[0].get("duration") or data.get("format",{}).get("duration")
    if duration in (None,"N/A"):
        duration = data.get("format",{}).get("duration")
    seconds = float(duration)
    if not math.isfinite(seconds) or not 0.1 <= seconds <= 900:
        raise ValueError(f"Audio duration is invalid: {path.name}")
    return seconds


def windows_narration(scenes, speakers, temp: Path):
    if sys.platform != "win32":
        raise ValueError("Windows narration requires Windows System.Speech; supply audio files or use --preview on this platform.")
    powershell = shutil.which("powershell.exe")
    if not powershell:
        raise ValueError("Windows PowerShell is required for installed voices.")
    # The script reads JSON data; no narration, path or voice string is inserted as executable code.
    worker = temp / "narrate.ps1"
    worker.write_text(r'''
param([Parameter(Mandatory=$true)][string]$Manifest)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Speech
$jobs = Get-Content -LiteralPath $Manifest -Raw -Encoding UTF8 | ConvertFrom-Json
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $voices = @($synth.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo.Name })
  if ($voices.Count -lt 1) { throw "No enabled Windows speech voices found." }
  $slots = @($jobs | Group-Object Voice)
  if ($voices.Count -lt $slots.Count) { throw "Not enough distinct Windows voices. Use the Kokoro neural cast." }
  $mapped = @($slots | ForEach-Object { $voices[([int]$_.Name % $voices.Count)] } | Select-Object -Unique)
  if ($mapped.Count -ne $slots.Count) { throw "Windows voice assignments would repeat. Select Kokoro." }
  foreach ($job in $jobs) {
    $name = $voices[([int]$job.Voice % $voices.Count)]
    $synth.SelectVoice($name)
    $synth.Rate = 0
    $synth.SetOutputToWaveFile([string]$job.Path)
    $synth.Speak([string]$job.Text)
    $synth.SetOutputToNull()
    Write-Output ($job.Id + ": " + $name)
  }
} finally { $synth.Dispose() }
''', encoding="utf-8")
    jobs = []
    paths = {}
    for s in scenes:
        path = temp / (s["id"] + ".wav")
        paths[s["id"]] = path
        jobs.append({"Id":s["id"],"Voice":speakers[s["speakerId"]]["voice"],"Text":s["narration"],"Path":str(path)})
    manifest = temp / "narration-jobs.json"
    manifest.write_text(json.dumps(jobs,ensure_ascii=False),encoding="utf-8")
    print(run([powershell,"-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",str(worker),"-Manifest",str(manifest)]),end="")
    return paths



def flite_narration(script, speakers, temp: Path):
    """Optional offline English proof-of-concept voices in FFmpeg builds with libflite."""
    if not script["language"].lower().startswith(("english","en-")) and script["language"].lower() != "en":
        raise ValueError("Flite voices are English-only. Use Windows voices or supplied narration for other languages.")
    filters=run(["ffmpeg","-hide_banner","-filters"])
    if not re.search(r"\bflite\b",filters):
        raise ValueError("This FFmpeg build does not include libflite; use --tts-windows or --audio-dir.")
    voices=["slt","awb","rms","kal16","kal"]
    used={s["speakerId"] for s in script["scenes"]}
    if len({speakers[key]["voice"]%len(voices) for key in used})!=len(used):
        raise ValueError("Flite cannot provide distinct voices for this cast. Select Kokoro.")
    paths={}
    for i,s in enumerate(script["scenes"]):
        voice=voices[speakers[s["speakerId"]]["voice"] % len(voices)]
        text_name=f"speech-{i:03}.txt"
        path=temp/(s["id"]+".wav")
        (temp/text_name).write_text(s["narration"],encoding="utf-8")
        run(["ffmpeg","-hide_banner","-loglevel","error","-y","-f","lavfi","-i",f"flite=textfile={text_name}:voice={voice}","-ar","48000",str(path)],cwd=temp)
        paths[s["id"]]=path
    return paths

def supplied_audio(scenes, audio_dir: Path):
    if not audio_dir.is_dir():
        raise ValueError("The audio directory does not exist.")
    paths, missing = {}, []
    for scene in scenes:
        candidates = [audio_dir / (scene["id"]+ext) for ext in (".mp3",".wav")]
        found = [p.resolve() for p in candidates if p.is_file()]
        if len(found) > 1:
            raise ValueError(f"Provide either MP3 or WAV, not both, for {scene['id']}.")
        if found:
            paths[scene["id"]] = found[0]
        else:
            missing.append(scene["id"])
    if missing:
        raise ValueError("Missing narration files: " + ", ".join(missing))
    return paths


@dataclass
class Fonts:
    regular: Path
    bold: Path

    def get(self, size, bold=False):
        return ImageFont.truetype(str(self.bold if bold else self.regular), max(10,int(size)))


def hindi_language(language):
    return language.strip().lower() in ("hi","hi-in","hindi","हिंदी","हिन्दी")

def mixed_script_font(path):
    f=ImageFont.truetype(str(path),24)
    missing=bytes(f.getmask("\U0010ffff"))
    return all(bytes(f.getmask(ch))!=missing for ch in ("A","क","•"))

def find_fonts(custom: str | None, hindi=False):
    if hindi and not features.check("raqm"):
        raise ValueError("Hindi rendering requires Pillow with RAQM text shaping; install a compatible Pillow build.")
    windir = Path(os.environ.get("WINDIR",r"C:\Windows"))
    if hindi and not custom:
        options=[(windir/"Fonts"/"Nirmala.ttf",windir/"Fonts"/"NirmalaB.ttf"),
            (Path("/usr/share/fonts/truetype/artifacts/eczar/Eczar_400Regular.ttf"),Path("/usr/share/fonts/truetype/artifacts/eczar/Eczar_700Bold.ttf")),
            (Path("/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf"),Path("/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf"))]
        for regular,bold in options:
            if regular.is_file() and mixed_script_font(regular): return Fonts(regular,bold if bold.is_file() and mixed_script_font(bold) else regular)
        raise ValueError("Hindi rendering requires a font supporting both Devanagari and Latin (Windows Nirmala UI or pass a compatible --font).")
    if custom:
        f = Path(custom).resolve()
        if not f.is_file():
            raise ValueError("Font file does not exist.")
        if hindi and not mixed_script_font(f): raise ValueError("Hindi render font must support Devanagari and Latin.")
        return Fonts(f,f)
    windir = Path(os.environ.get("WINDIR",r"C:\Windows"))
    options = [(windir/"Fonts"/"segoeui.ttf",windir/"Fonts"/"segoeuib.ttf"),
        (Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")),
        (Path("/System/Library/Fonts/Supplemental/Arial.ttf"),Path("/System/Library/Fonts/Supplemental/Arial Bold.ttf"))]
    for regular,bold in options:
        if regular.is_file() and bold.is_file():
            return Fonts(regular,bold)
    raise ValueError("No supported system font found. Pass --font with a TrueType font path.")


def wrap(text, font, max_width):
    # Wrap long words too, ensuring no glyph runs beyond the frame.
    result = []
    for paragraph in str(text).splitlines() or [""]:
        line = ""
        for word in paragraph.split():
            candidate = (line+" "+word).strip()
            if font.getlength(candidate) <= max_width:
                line = candidate
                continue
            if line:
                result.append(line)
            line = ""
            for ch in word:
                if line and font.getlength(line+ch) > max_width:
                    result.append(line)
                    line = ""
                line += ch
        if line:
            result.append(line)
    return result or [""]


def fit(text, fonts, start, minimum, width, max_lines, bold=False):
    for size in range(int(start), int(minimum)-1,-2):
        font = fonts.get(size,bold)
        lines = wrap(text,font,width)
        if len(lines) <= max_lines:
            return font, lines
    raise ValueError("Title or speaker text is too long for the selected layout. Shorten it in Video Studio.")


def caption_pages(text, font, width, lines_per_page):
    lines = wrap(text, font, width)
    return ["\n".join(lines[i:i+lines_per_page]) for i in range(0,len(lines),lines_per_page)]


def draw_center(draw, lines, x, y, font, color, spacing):
    for line in lines:
        draw.text((x,y),line,font=font,fill=color,anchor="ma")
        y += spacing
    return y


def slide(script, scene, speaker, index, total, page, n_pages, caption, size, fonts, preview):
    hi=hindi_language(script["language"])
    w,h=size
    scale=w/1280 if w>h else w/720
    portrait=h>w
    img=Image.new("RGB",size,"#080e1b"); draw=ImageDraw.Draw(img)
    # Original graphic treatment: a subtle gradient, diagonal detail and speaker-specific accent.
    for y in range(h):
        t=y/h
        draw.line((0,y,w,y),fill=(int(8+8*t),int(14+12*t),int(27+18*t)))
    accent=PALETTE[identity(speaker)]
    m=int(w*.065); center=w/2
    draw.rectangle((0,0,w,int(5*scale)),fill=accent)
    tiny=fonts.get(16*scale,True); small=fonts.get(20*scale,True)
    draw.text((m,m*.65),"SYNEXA",font=fonts.get(26*scale,True),fill="#8de8ea",anchor="la")
    draw.text((w-m,m*.65),f"{index+1:02}/{total:02}",font=small,fill="#b0c1d5",anchor="ra")
    rule_y=int(m*.65+45*scale)
    draw.line((m,rule_y,w-m,rule_y),fill="#294053",width=max(1,int(scale)))
    title_font,title_lines=fit(script["title"],fonts,(27 if portrait else 22)*scale,14*scale,w-2*m,3 if portrait else 2,True)
    header_end=draw_center(draw,title_lines,center,rule_y+18*scale,title_font,"#d5e4f1",title_font.size*1.18)
    role=(("दौर " if hi else "ROUND ")+str(scene["round"])) if scene["round"] is not None else ("संचालक" if hi else "MODERATOR")
    role_y=max(int(h*(.205 if portrait else .235)),int(header_end+10*scale))
    draw.text((center,role_y),role,font=small,fill=accent,anchor="ma")
    headline_font,headline_lines=fit(scene["headline"],fonts,(43 if portrait else 42)*scale,18*scale,w-2*m,4 if portrait else 3,True)
    title_end=draw_center(draw,headline_lines,center,role_y+30*scale,headline_font,"#f0f5fb",headline_font.size*1.15)
    avatar_y=max(int(h*(.40 if portrait else .46)),int(title_end+48*scale))
    radius=int((43 if portrait else 38)*scale)
    avatar_size=int(radius*2.5)
    img.paste(portrait_avatar(speaker,avatar_size,True),(int(center-avatar_size/2),int(avatar_y-avatar_size/2)))
    label_font,label_lines=fit("संचालक" if hi and speaker["id"]=="moderator" else speaker["label"],fonts,25*scale,14*scale,w-2*m,2,True)
    label_end=draw_center(draw,label_lines,center,avatar_y+avatar_size/2+8*scale,label_font,"#ecf3f7",label_font.size*1.16)
    box_top=max(int(h*(.565 if portrait else .64)),int(label_end+16*scale))
    box_bottom=int(h*.895)
    if box_bottom-box_top < 95*scale:
        raise ValueError("Scene content is too tall; shorten the headline or speaker label.")
    draw.rounded_rectangle((m,box_top,w-m,box_bottom),radius=int(16*scale),fill="#142237",outline="#31485e",width=max(1,int(scale)))
    cap_font=fonts.get((31 if portrait else 31)*scale)
    cap_lines=caption.splitlines()
    spacing=cap_font.size*1.35
    height=len(cap_lines)*spacing
    if height>box_bottom-box_top-20*scale:
        raise ValueError("Caption is too tall; shorten headline or choose another layout.")
    draw_center(draw,cap_lines,center,box_top+(box_bottom-box_top-height)/2,cap_font,"#e5eef9",spacing)
    footer=int(h*.925)
    disclosure=("मूक पूर्वावलोकन" if preview else "एआई द्वारा वाचित संपादित प्रस्तुति") if hi else ("SILENT STORYBOARD PREVIEW" if preview else "AI-NARRATED EDITED RECONSTRUCTION")
    draw.text((m,footer),disclosure,font=tiny,fill="#a7b9cb",anchor="la")
    draw.text((w-m,footer),f"{page+1}/{n_pages}" if n_pages>1 else script["councilReference"][:30],font=tiny,fill="#a7b9cb",anchor="ra")
    bar_y=int(h*.970); draw.rounded_rectangle((m,bar_y,w-m,bar_y+max(3,int(4*scale))),radius=3,fill="#2b3b4e")
    progress=(index+(page+1)/n_pages)/total
    draw.rounded_rectangle((m,bar_y,m+max(1,(w-2*m)*progress),bar_y+max(3,int(4*scale))),radius=3,fill=accent)
    return img


def timestamp(seconds):
    millis=round(seconds*1000)
    hours,remainder=divmod(millis,3600000); minutes,remainder=divmod(remainder,60000); secs,ms=divmod(remainder,1000)
    return f"{hours:02}:{minutes:02}:{secs:02},{ms:03}"


def frame_durations(pages, length):
    weights=[max(1,len(p.split())) for p in pages]
    total=sum(weights)
    return [length*w/total for w in weights]


def brand_clip(script,size,fonts,args,temp,closing=False,closing_length=None):
    length=(closing_length if closing_length is not None else REEL_OUTRO_SECONDS) if closing else INTRO_SECONDS
    directory=temp/("brand-outro" if closing else "brand-intro")
    directory.mkdir()
    stages=[("outro",length)] if closing else [("question",1.65),("minds",1.65),("title",length-3.30)]
    lines=[]
    for i,(stage,duration) in enumerate(stages):
        name=f"brand-{i}.png"
        brand_frame(script,size,fonts,stage,args.preview).save(directory/name)
        lines.extend([f"file '{name}'",f"duration {duration:.6f}"])
    lines.append(f"file '{name}'")
    (directory/"frames.txt").write_text("\n".join(lines)+"\n",encoding="utf-8")
    clip="brand-outro.mp4" if closing else "brand-intro.mp4"
    cmd=["ffmpeg","-hide_banner","-loglevel","error","-y","-f","concat","-safe","1","-i","frames.txt"]
    if args.preview:
        cmd+=["-f","lavfi","-i","anullsrc=r=48000:cl=stereo"]
    else:
        if not MUSIC.is_file():raise ValueError("Synexa opening music asset missing. Reinstall the branding update.")
        cmd+=["-i",str(MUSIC),"-af",f"volume=0.8,afade=t=in:d=0.04,afade=t=out:st={length-.45}:d=0.45,apad"]
    cmd+=["-t",str(length),"-map","0:v:0","-map","1:a:0","-vf",f"fps={FPS},format=yuv420p","-c:v","libx264","-preset","veryfast","-crf","20","-threads","2","-c:a","aac","-b:a","128k","-ar","48000","-ac","2",str(temp/clip)]
    print("Rendering Synexa "+("closing signature" if closing else "opening sequence"),flush=True)
    run(cmd,cwd=directory)
    return clip


# Pitch-preserving fit for small Kokoro timing overruns only. Keep the closing
# card, complete narration, and editorial pauses. Never truncate speech.
MAX_REEL_TEMPO = 1.12
REEL_BUDGET_FRAMES = round((30-REEL_OUTRO_SECONDS)*FPS)

def reel_scene_frames(seconds):
    return math.ceil((seconds+.35)*FPS)

def fit_kokoro_reel_audio(audio,durations,temp):
    frames=sum(reel_scene_frames(d) for d in durations.values())
    if frames<=REEL_BUDGET_FRAMES:
        return audio,durations
    # Include the per-scene pause, worst-case frame rounding, and a little
    # encoder/atempo duration tolerance. Re-probe the actual output below.
    speech_target=REEL_BUDGET_FRAMES/FPS-len(durations)*(.35+1/FPS)-.15
    if speech_target<=0:
        raise ValueError("Too many scenes for a 30-second reel.")
    needed=sum(durations.values())/speech_target
    if needed>MAX_REEL_TEMPO:
        raise ValueError(f"Reel narration is {sum(durations.values()):.1f}s before scene pauses; it cannot fit naturally within 27.6s even with a 12% tempo adjustment. Shorten the script to about 32–38 words, or choose a faster moderator voice.")
    tempo=max(1.001,needed)
    adjusted={}; measured={}
    print(f"Fitting reel narration: pitch-preserving {tempo:.3f}× tempo (maximum {MAX_REEL_TEMPO:.2f}×).",flush=True)
    for i,(key,path) in enumerate(audio.items()):
        dest=temp/f"reel-fit-{i+1:03}.wav"
        run(["ffmpeg","-hide_banner","-loglevel","error","-y","-i",str(path),"-af",f"atempo={tempo:.6f}","-c:a","pcm_s16le",str(dest)])
        adjusted[key]=dest
        measured[key]=audio_duration(dest)
    if sum(reel_scene_frames(d) for d in measured.values())>REEL_BUDGET_FRAMES:
        raise ValueError(f"Reel speech still exceeds the 27.6-second dialogue budget after a {tempo:.2f}× tempo adjustment. Shorten the narration; no speech was cut.")
    return adjusted,measured


def render(script,speakers,args,temp: Path):
    size=(720,1280) if script["layout"]=="portrait" else (1280,720)
    if args.full_hd:
        size=(1080,1920) if script["layout"]=="portrait" else (1920,1080)
    fonts=find_fonts(args.font,hindi_language(script["language"]))
    if args.preview:
        audio={}
    elif args.audio_dir:
        audio=supplied_audio(script["scenes"],args.audio_dir)
    elif args.tts_kokoro:
        audio=kokoro_narration(script,speakers,temp)
    elif args.tts_flite:
        audio=flite_narration(script,speakers,temp)
    else:
        used={s["speakerId"] for s in script["scenes"]}
        if len({speakers[key]["voice"] for key in used})!=len(used):
            raise ValueError("Windows voice slots must be distinct. Choose Kokoro.")
        audio=windows_narration(script["scenes"],speakers,temp)
    # Resolve every audio input first; reject missing/invalid files before encoding.
    durations={key:audio_duration(path) for key,path in audio.items()}
    clip_names=[]; subtitles=[]; cursor=0.0; seq=0
    scale=size[0]/(1280 if size[0]>size[1] else 720)
    cap_font=fonts.get(31*scale)
    cap_width=size[0]*.81
    reel=script.get("presentation")=="reel"
    if reel and args.tts_kokoro and audio:
        audio,durations=fit_kokoro_reel_audio(audio,durations,temp)
    cinematic_promo=reel and script.get("reelStyle")=="cinematic-promo"
    host_trailer=reel and script.get("reelStyle") in ("host-trailer","cinematic-promo")
    outro_length=REEL_OUTRO_SECONDS
    branded_debate=script.get("presentation") in ("debate","condensed")
    if branded_debate:
        clip_names.append(brand_clip(script,size,fonts,args,temp))
        cursor=INTRO_SECONDS
    # Plan the entire reel before encoding. Never cut off a spoken sentence.
    narration_frames=[]
    for scene in script["scenes"]:
        spoken=durations.get(scene["id"],max(2,len(scene["narration"].split())/150*60))
        narration_frames.append(reel_scene_frames(spoken))
    if reel:
        remaining=REEL_BUDGET_FRAMES-sum(narration_frames)
        if remaining<0:
            raise ValueError(f"Reel speech and scene pauses require {sum(narration_frames)/FPS:.1f}s; 27.6s are available before branding. Shorten the script to about 32–38 words or choose a faster moderator voice, then render again.")
        # Keep the spoken exchange brisk. The final spoken turn gets any
        # remaining hold time before the separate branded closing card.
        if host_trailer:
            # Reserve a little breathing room after each voiceover. Unused
            # time extends the music-backed CTA, rather than dead air.
            for i in range(len(narration_frames)):
                extra=min(remaining,round(.55*FPS));narration_frames[i]+=extra;remaining-=extra
            extra=min(remaining,round((INTRO_SECONDS-REEL_OUTRO_SECONDS)*FPS))
            outro_length+=extra/FPS;remaining-=extra
        else:
            for i in range(len(narration_frames)-1):
                extra=min(remaining,round(.3*FPS));narration_frames[i]+=extra;remaining-=extra
        narration_frames[-1]+=remaining
    for i,scene in enumerate(script["scenes"]):
        scene_dir=temp / f"part-{i+1:03}"
        scene_dir.mkdir()
        speaker=speakers[scene["speakerId"]]
        # Two lines in landscape, four in portrait; keep reading blocks short.
        pages=caption_pages(scene["narration"],cap_font,cap_width,4 if size[1]>size[0] else 2)
        spoken=durations.get(scene["id"],max(3,len(scene["narration"].split())/150*60))
        frames=narration_frames[i] if reel else math.ceil(max(spoken+0.35,len(pages)/FPS)*FPS)
        length=frames/FPS
        times=frame_durations(pages,length)
        concat=[]
        last_name=""
        is_studio=script.get("presentation","recap") in ("debate","condensed","reel")
        cinematic=script.get("studioId")=="cinematic"
        elapsed=0.0
        shots=promo_shots(script,i) if cinematic_promo else []
        for j,(caption,seconds) in enumerate(zip(pages,times)):
            if cinematic_promo:
                # Intersect caption timing and evenly paced camera cuts. Every cast
                # member receives a shot even where one caption spans several cuts.
                boundaries=[elapsed]+[length*k/len(shots) for k in range(1,len(shots)) if elapsed+1e-5<length*k/len(shots)<elapsed+seconds-1e-5]+[elapsed+seconds]
                for k,(start,end) in enumerate(zip(boundaries,boundaries[1:])):
                    shot_idx=min(len(shots)-1,int((start+end)/2/length*len(shots)))
                    name=f"promo-{j:03}-{k:03}.png"
                    promo_frame(script,scene,i,caption,size,fonts,shots[shot_idx],args.preview).save(scene_dir/name)
                    last_name=name
                    concat.extend([f"file '{name}'",f"duration {end-start:.6f}"])
            elif host_trailer:
                # Cut among dedicated promotional layouts, not debate turns.
                steps=2 if i==2 and seconds>=2 else 1
                for variant in range(steps):
                    name=f"trailer-{j:03}-{variant}.png"
                    host_trailer_frame(script,scene,i,caption,size,fonts,args.preview,variant).save(scene_dir/name)
                    last_name=name
                    concat.extend([f"file '{name}'",f"duration {seconds/steps:.6f}"])
            elif is_studio:
                # Camera selection depends on elapsed turn time. Reuse frames
                # keyed by shot and pulse; the same physical set is never rearranged.
                cache={}
                segments=max(1,math.ceil(seconds/.45))
                for step in range(segments):
                    at=elapsed+step*seconds/segments
                    shot=cinematic_camera(script,i,at,length) if cinematic else camera_for_turn(script,i,at,length)
                    phase=0 if args.preview or cinematic else step%3
                    key=(shot,phase)
                    if key not in cache:
                        name=f"frame-{j:03}-{shot}-{phase}.png"
                        if cinematic:
                            cinematic_frame(script,scene,speaker,i,len(script["scenes"]),caption,size,fonts,args.preview,shot).save(scene_dir/name)
                        else:
                            roundtable_frame(script,scene,speaker,i,len(script["scenes"]),caption,size,fonts,args.preview,phase,shot).save(scene_dir/name)
                        cache[key]=name
                    last_name=cache[key]
                    concat.extend([f"file '{last_name}'",f"duration {seconds/segments:.6f}"])
            else:
                last_name=f"frame-{j:03}.png"
                slide(script,scene,speaker,i,len(script["scenes"]),j,len(pages),caption,size,fonts,args.preview).save(scene_dir/last_name)
                concat.extend([f"file '{last_name}'",f"duration {seconds:.6f}"])
            seq+=1
            subtitles.append(f"{seq}\n{timestamp(cursor)} --> {timestamp(cursor+seconds)}\n{speaker['label']}: {caption}\n")
            cursor+=seconds
            elapsed+=seconds
        concat.append(f"file '{last_name}'")
        (scene_dir/"frames.txt").write_text("\n".join(concat)+"\n",encoding="utf-8")
        clip_name=f"clip-{i+1:03}.mp4"
        cmd=["ffmpeg","-hide_banner","-loglevel","error","-y","-f","concat","-safe","1","-i","frames.txt"]
        if args.preview:
            cmd += ["-f","lavfi","-i","anullsrc=r=48000:cl=stereo"]
        else:
            cmd += ["-i",str(audio[scene["id"]]),"-af","loudnorm=I=-16:TP=-1.5:LRA=11,apad"]
        # A restrained continuous push mimics the approved camera treatment;
        # no mouth or body animation is synthesized. Leave overlays safe margins.
        vf=f"fps={FPS},format=yuv420p"
        if cinematic or cinematic_promo:
            vf=f"fps={FPS},scale={size[0]*2}:{size[1]*2},zoompan=z='1+0.012*min(on/{max(1,frames)},1)':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s={size[0]}x{size[1]}:fps={FPS},format=yuv420p"
        cmd += ["-t",f"{length:.6f}","-map","0:v:0","-map","1:a:0","-vf",vf,"-c:v","libx264","-preset","veryfast","-crf","20","-threads","2","-c:a","aac","-b:a","128k","-ar","48000","-ac","2",str(temp/clip_name)]
        print(f"Rendering scene {i+1}/{len(script['scenes'])}: {scene['id']} ({length:.1f}s)",flush=True)
        run(cmd,cwd=scene_dir)
        clip_names.append(clip_name)
    if reel:
        clip_names.append(brand_clip(script,size,fonts,args,temp,closing=True,closing_length=outro_length))
        cursor+=outro_length
    (temp/"clips.txt").write_text("".join(f"file '{name}'\n" for name in clip_names),encoding="utf-8")
    part=temp/"output.mp4"
    run(["ffmpeg","-hide_banner","-loglevel","error","-y","-f","concat","-safe","1","-i",str(temp/"clips.txt"),"-c","copy","-movflags","+faststart",str(part)])
    if cinematic_promo and not args.preview:
        if not BED.is_file():raise ValueError("Promotional music asset missing. Reapply production update.")
        # Mix the approved instrumental underneath speech, stopping before the
        # existing musical signature. The voice is never shortened.
        mixed=temp/"promo-mixed.mp4"
        bed_seconds=30-outro_length
        run(["ffmpeg","-hide_banner","-loglevel","error","-y","-i",str(part),"-stream_loop","-1","-i",str(BED),"-filter_complex",
             f"[1:a]atrim=duration={bed_seconds:.4f},volume=0.24,afade=t=out:st={max(0,bed_seconds-.6):.4f}:d=0.6,apad[bed];[0:a][bed]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:level=false[mix]",
             "-map","0:v","-map","[mix]","-c:v","copy","-c:a","aac","-b:a","160k","-ar","48000","-ac","2","-t","30","-movflags","+faststart",str(mixed)])
        os.replace(mixed,part)
    probe=json.loads(run(["ffprobe","-v","error","-show_entries","format=duration:stream=codec_type,width,height","-of","json",str(part)]))
    streams=probe.get("streams",[])
    if not any(s.get("codec_type")=="video" and (s.get("width"),s.get("height"))==size for s in streams) or not any(s.get("codec_type")=="audio" for s in streams):
        raise RuntimeError("Output failed stream validation.")
    if reel and abs(float(probe["format"]["duration"])-30)>.3:
        raise RuntimeError("Reel missed its 30-second target. No partial output was published.")
    if float(probe["format"]["duration"]) < cursor-1.0:
        raise RuntimeError("Output is shorter than the storyboard.")
    args.output.parent.mkdir(parents=True,exist_ok=True)
    # Temporary files are in the output directory, allowing atomic renames.
    srt_part=temp/"output.srt";srt_part.write_text("\n".join(subtitles),encoding="utf-8")
    os.replace(part,args.output)
    os.replace(srt_part,args.output.with_suffix(".srt"))
    print(f"Saved {args.output} ({float(probe['format']['duration']):.1f}s, {size[0]}x{size[1]})")
    print("Captions use scene audio duration and proportional text timing; they are not word-for-word forced alignment.")


def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("script",type=Path,help="Exported Synexa video-script JSON")
    parser.add_argument("--output",type=Path,required=True,help="MP4 destination")
    mode=parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--preview",action="store_true",help="Silent storyboard preview (not a narrated final video)")
    mode.add_argument("--audio-dir",type=Path,help="Folder of AI narration files, named by scene ID (.mp3/.wav)")
    mode.add_argument("--tts-windows",action="store_true",help="Generate narration offline using installed Windows System.Speech voices")
    mode.add_argument("--tts-kokoro",action="store_true",help="Local Kokoro neural voices; requires installed model and dependencies")
    mode.add_argument("--tts-flite",action="store_true",help="Generate English demo narration using FFmpeg libflite, if included in your build")
    parser.add_argument("--full-hd",action="store_true",help="1920x1080 or 1080x1920 (default: 720p)")
    parser.add_argument("--font",help="Optional TTF for the language in your script")
    parser.add_argument("--overwrite",action="store_true")
    args=parser.parse_args(argv)
    try:
        if not shutil.which("ffmpeg") or not shutil.which("ffprobe"):
            raise ValueError("FFmpeg and ffprobe must be installed and available on PATH.")
        args.output=args.output.resolve()
        if args.output.suffix.lower()!=".mp4": raise ValueError("Output must end in .mp4.")
        if not args.overwrite and (args.output.exists() or args.output.with_suffix(".srt").exists()):
            raise ValueError("Output already exists; use a different name or --overwrite.")
        script,speakers=read_script(args.script)
        args.output.parent.mkdir(parents=True,exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="synexa-render-",dir=args.output.parent) as folder:
            render(script,speakers,args,Path(folder))
        return 0
    except (ValueError,RuntimeError,OSError,KeyError,TypeError) as exc:
        print(f"Error: {exc}",file=sys.stderr)
        return 1

if __name__=="__main__":
    raise SystemExit(main())

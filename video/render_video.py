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

from PIL import Image, ImageDraw, ImageFont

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
    if not isinstance(script.get("speakers"), list) or not 2 <= len(script["speakers"]) <= 9:
        raise ValueError("Expected 2–9 speakers.")
    speakers = {}
    for speaker in script["speakers"]:
        if not isinstance(speaker, dict) or not valid_id(speaker.get("id")) or speaker["id"] in speakers or type(speaker.get("voice")) is not int or not 0 <= speaker["voice"] <= 8:
            raise ValueError("Invalid or duplicate speaker.")
        require_text(speaker,"label",100)
        speakers[speaker["id"]] = speaker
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
        require_text(scene,"narration",2000)
        round_no = scene.get("round")
        if round_no is not None and (type(round_no) is not int or not 1 <= round_no <= 5):
            raise ValueError("Invalid scene round.")
        if round_no is None and scene["speakerId"] != "moderator":
            raise ValueError("Participant scenes require an original round.")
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
  if ($voices.Count -lt @($jobs | Group-Object Voice).Count) { Write-Warning "Some speakers will share installed voices." }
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
    if len({s["voice"] for s in speakers.values()})>len(voices):
        print("Some speakers will share offline Flite voices.")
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


def find_fonts(custom: str | None):
    if custom:
        f = Path(custom).resolve()
        if not f.is_file():
            raise ValueError("Font file does not exist.")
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
    w,h=size
    scale=w/1280 if w>h else w/720
    portrait=h>w
    img=Image.new("RGB",size,"#080e1b"); draw=ImageDraw.Draw(img)
    # Original graphic treatment: a subtle gradient, diagonal detail and speaker-specific accent.
    for y in range(h):
        t=y/h
        draw.line((0,y,w,y),fill=(int(8+8*t),int(14+12*t),int(27+18*t)))
    accent=COLORS[speaker["voice"] % len(COLORS)]
    m=int(w*.065); center=w/2
    draw.rectangle((0,0,w,int(5*scale)),fill=accent)
    tiny=fonts.get(16*scale,True); small=fonts.get(20*scale,True)
    draw.text((m,m*.65),"SYNEXA",font=fonts.get(26*scale,True),fill="#8de8ea",anchor="la")
    draw.text((w-m,m*.65),f"{index+1:02}/{total:02}",font=small,fill="#b0c1d5",anchor="ra")
    rule_y=int(m*.65+45*scale)
    draw.line((m,rule_y,w-m,rule_y),fill="#294053",width=max(1,int(scale)))
    title_font,title_lines=fit(script["title"],fonts,(27 if portrait else 22)*scale,14*scale,w-2*m,3 if portrait else 2,True)
    header_end=draw_center(draw,title_lines,center,rule_y+18*scale,title_font,"#d5e4f1",title_font.size*1.18)
    role=("ROUND "+str(scene["round"])) if scene["round"] is not None else "MODERATOR"
    role_y=max(int(h*(.205 if portrait else .235)),int(header_end+10*scale))
    draw.text((center,role_y),role,font=small,fill=accent,anchor="ma")
    headline_font,headline_lines=fit(scene["headline"],fonts,(43 if portrait else 42)*scale,18*scale,w-2*m,4 if portrait else 3,True)
    title_end=draw_center(draw,headline_lines,center,role_y+30*scale,headline_font,"#f0f5fb",headline_font.size*1.15)
    avatar_y=max(int(h*(.40 if portrait else .46)),int(title_end+48*scale))
    radius=int((43 if portrait else 38)*scale)
    draw.ellipse((center-radius,avatar_y-radius,center+radius,avatar_y+radius),fill="#162a39",outline=accent,width=max(2,int(2*scale)))
    initials="".join(word[0] for word in speaker["label"].split()[:2]).upper() or "AI"
    draw.text((center,avatar_y),initials,font=fonts.get(30*scale,True),fill=accent,anchor="mm")
    label_font,label_lines=fit(speaker["label"],fonts,25*scale,14*scale,w-2*m,2,True)
    label_end=draw_center(draw,label_lines,center,avatar_y+radius+13*scale,label_font,"#ecf3f7",label_font.size*1.16)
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
    disclosure="SILENT STORYBOARD PREVIEW" if preview else "AI-NARRATED EDITED RECAP"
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


def render(script,speakers,args,temp: Path):
    size=(720,1280) if script["layout"]=="portrait" else (1280,720)
    if args.full_hd:
        size=(1080,1920) if script["layout"]=="portrait" else (1920,1080)
    fonts=find_fonts(args.font)
    if args.preview:
        audio={}
    elif args.audio_dir:
        audio=supplied_audio(script["scenes"],args.audio_dir)
    elif args.tts_flite:
        audio=flite_narration(script,speakers,temp)
    else:
        audio=windows_narration(script["scenes"],speakers,temp)
    # Resolve every audio input first; reject missing/invalid files before encoding.
    durations={key:audio_duration(path) for key,path in audio.items()}
    clip_names=[]; subtitles=[]; cursor=0.0; seq=0
    scale=size[0]/(1280 if size[0]>size[1] else 720)
    cap_font=fonts.get(31*scale)
    cap_width=size[0]*.81
    for i,scene in enumerate(script["scenes"]):
        scene_dir=temp / f"part-{i+1:03}"
        scene_dir.mkdir()
        speaker=speakers[scene["speakerId"]]
        # Two lines in landscape, four in portrait; keep reading blocks short.
        pages=caption_pages(scene["narration"],cap_font,cap_width,4 if size[1]>size[0] else 2)
        spoken=durations.get(scene["id"],max(3,len(scene["narration"].split())/150*60))
        frames=math.ceil(max(spoken+0.35,len(pages)/FPS)*FPS)
        length=frames/FPS
        times=frame_durations(pages,length)
        concat=[]
        for j,(caption,seconds) in enumerate(zip(pages,times)):
            name=f"frame-{j:03}.png"
            slide(script,scene,speaker,i,len(script["scenes"]),j,len(pages),caption,size,fonts,args.preview).save(scene_dir/name)
            concat.extend([f"file '{name}'",f"duration {seconds:.6f}"])
            seq+=1
            subtitles.append(f"{seq}\n{timestamp(cursor)} --> {timestamp(cursor+seconds)}\n{speaker['label']}: {caption}\n")
            cursor+=seconds
        concat.append(f"file 'frame-{len(pages)-1:03}.png'")
        (scene_dir/"frames.txt").write_text("\n".join(concat)+"\n",encoding="utf-8")
        clip_name=f"clip-{i+1:03}.mp4"
        cmd=["ffmpeg","-hide_banner","-loglevel","error","-y","-f","concat","-safe","1","-i","frames.txt"]
        if args.preview:
            cmd += ["-f","lavfi","-i","anullsrc=r=48000:cl=stereo"]
        else:
            cmd += ["-i",str(audio[scene["id"]]),"-af","loudnorm=I=-16:TP=-1.5:LRA=11,apad"]
        cmd += ["-t",f"{length:.6f}","-map","0:v:0","-map","1:a:0","-vf",f"fps={FPS},format=yuv420p","-c:v","libx264","-preset","veryfast","-crf","20","-threads","2","-c:a","aac","-b:a","128k","-ar","48000","-ac","2",str(temp/clip_name)]
        print(f"Rendering scene {i+1}/{len(script['scenes'])}: {scene['id']} ({length:.1f}s)",flush=True)
        run(cmd,cwd=scene_dir)
        clip_names.append(clip_name)
    (temp/"clips.txt").write_text("".join(f"file '{name}'\n" for name in clip_names),encoding="utf-8")
    part=temp/"output.mp4"
    run(["ffmpeg","-hide_banner","-loglevel","error","-y","-f","concat","-safe","1","-i",str(temp/"clips.txt"),"-c","copy","-movflags","+faststart",str(part)])
    probe=json.loads(run(["ffprobe","-v","error","-show_entries","format=duration:stream=codec_type,width,height","-of","json",str(part)]))
    streams=probe.get("streams",[])
    if not any(s.get("codec_type")=="video" and (s.get("width"),s.get("height"))==size for s in streams) or not any(s.get("codec_type")=="audio" for s in streams):
        raise RuntimeError("Output failed stream validation.")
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

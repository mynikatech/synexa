"""Local speech adapter with explicitly selected model voices; never silently substitutes."""
from __future__ import annotations
import argparse
import os
from pathlib import Path
import sys
import json
import tempfile
import wave
import re
from debate_avatar import VOICES

MODEL_DIR = Path(__file__).resolve().parent/"models"/"kokoro"
PREVIEW_TEXT = "Welcome to Synexa. That's an interesting point. But what does the evidence really tell us? Let's hear another perspective."

HINDI_PREVIEW = "सिनेक्सा में आपका स्वागत है। यह एक दिलचस्प विचार है। लेकिन सबूत हमें क्या बताते हैं? आइए एक और दृष्टिकोण सुनते हैं।"

def speech_language(language):
    value=language.strip().lower()
    if value in ("hindi","hi","hi-in","हिंदी","हिन्दी"): return "hi"
    if value in ("en","en-us","en-gb") or value.startswith("english"): return "en"
    raise ValueError("Neural narration currently supports English and Hindi.")

class FloatSpeedSession:
    """Adapt the v1.0 float speed input without modifying installed packages."""
    def __init__(self,session):
        self.session=session
        self.speed=None
        self.float_speed=any(i.name=="speed" and i.type=="tensor(float)" for i in session.get_inputs())

    def __getattr__(self,name):
        return getattr(self.session,name)

    def run(self,output_names,input_feed,*args,**kwargs):
        if self.float_speed and self.speed is not None and "speed" in input_feed:
            import numpy as np
            input_feed={**input_feed,"speed":np.array([self.speed],dtype=np.float32)}
        return self.session.run(output_names,input_feed,*args,**kwargs)


_ONES = ("zero","one","two","three","four","five","six","seven","eight","nine",
         "ten","eleven","twelve","thirteen","fourteen","fifteen","sixteen","seventeen","eighteen","nineteen")
_TENS = ("","","twenty","thirty","forty","fifty","sixty","seventy","eighty","ninety")

def english_integer(value):
    if value<20:return _ONES[value]
    if value<100:return _TENS[value//10]+(" "+_ONES[value%10] if value%10 else "")
    for divisor,name in ((10**12,"trillion"),(10**9,"billion"),(10**6,"million"),(1000,"thousand"),(100,"hundred")):
        if value>=divisor:
            return english_integer(value//divisor)+" "+name+(" "+english_integer(value%divisor) if value%divisor else "")

def english_decimal(match):
    sign,whole,fraction=match.groups()
    # Read each fractional digit, including significant trailing zeroes.
    return ({"-":"minus ","+":"plus "}.get(sign,"")+english_integer(int(whole.replace(",","")))+
            " point "+" ".join(_ONES[int(digit)] for digit in fraction))

def speech_phrases(text,language):
    """Preserve facts and punctuation, but avoid reading typographic symbols."""
    text=text.replace("**","").replace("__","")
    if language=="en":
        # Spoken brand pronunciation; display captions retain the brand spelling.
        text=re.sub(r"\bSynexa\b","Sin-ex-ah",text,flags=re.I)
        # A numerical range is not a pause: 10–20 becomes 10 to 20.
        text=re.sub(r"(?<=\d)\s*[–—]\s*(?=\d)", " to ", text)
        # Only standalone decimal numbers, not IP addresses, version IDs,
        # or URLs. Keep display narration and charts wholly unchanged.
        text=re.sub(r"(?<![\w./])([+-]?)([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,12})\.([0-9]+)(?![\w/]|\.[0-9])",english_decimal,text)
    text=text.replace("–"," — ").replace("…","...").replace("—",", ")
    text=re.sub(r"(?<=\d)\s*%", " प्रतिशत" if language=="hi" else " percent", text)
    if language=="en":text=re.sub(r"(?<=\w)\s*%"," percent",text)
    text=re.sub(r"\s+", " ", text).strip()
    protected=re.sub(r"\b(?:Mr|Mrs|Ms|Dr|Prof|e\.g|i\.e|vs|U\.S|U\.K)\.",lambda m:m.group().replace(".","\uE000"),text,flags=re.I)
    return [p.replace("\uE000",".").strip() for p in re.split(r"(?<=[.!?।॥])\s+",protected) if p.strip()]

def phrase_speed(phrase,speed):
    # Kokoro has no reliable emotion control; small pacing changes only.
    factor=.97 if phrase.endswith("?") else .98 if re.match(r"(?:But|However|Yet|Now|Let's be clear)\b",phrase,re.I) else 1.0
    return max(.85,min(1.15,float(speed)*factor))

DELIVERIES = ("auto","measured","challenging","reflective","energetic")

def scene_delivery(scene):
    requested=scene.get("delivery","auto")
    if requested not in DELIVERIES: raise ValueError("Unknown scene delivery style.")
    if requested!="auto":return requested
    headline=scene.get("headline","").lower()
    if "final" in headline or "assessment" in headline:return "reflective"
    if scene.get("speakerId")=="moderator":return "energetic"
    if scene.get("round",0) and scene["round"]>1:return "challenging"
    return "measured"

def delivery_plan(text,language,speed,delivery="auto"):
    """Plan local prosody without inserting words or invented emotions.

    Use sentence punctuation and long-clause boundaries. Keep questions,
    numbers and citations already retained in the narration intact.
    """
    if delivery not in DELIVERIES:raise ValueError("Unknown scene delivery style.")
    phrases=[]
    for sentence in speech_phrases(text,language):
        # Split a long sentence only at a natural punctuation boundary. Avoid
        # chopping short clauses or commas inside numbers.
        parts=re.split(r"(?<=[;,])\s+",sentence)
        pending=""
        for part in parts:
            pending=(pending+" "+part).strip()
            if len(pending.split())>=13 and pending.endswith((";",",")) and len(sentence.split())>=26:
                phrases.append((pending,False));pending=""
        if pending:phrases.append((pending,True))
    plan=[]
    for i,(phrase,end_sentence) in enumerate(phrases):
        question=phrase.endswith("?")
        contrast=bool(re.match(r"(?:But|However|Yet|Now|I disagree|I agree|I would challenge|Let's be clear|That said)\b",phrase,re.I))
        conclusion=bool(re.match(r"(?:Ultimately|My conclusion|In conclusion|My final|What matters|The point is)\b",phrase,re.I))
        factor={"auto":1.0,"measured":.98,"challenging":1.025,"reflective":.955,"energetic":1.045}[delivery]
        # A subtle, deterministic rhythm; avoid robotic uniform sentence pace.
        if question:factor*=.94
        elif contrast or conclusion:factor*=.92
        elif len(phrase.split())<=8:factor*=1.025
        elif len(phrase.split())>=22:factor*=1.015
        factor*= (1.0,.985,1.015)[i%3]
        pace=max(.85,min(1.15,float(speed)*factor))
        pause=.10 if not end_sentence else .16
        if question or conclusion:pause=.30
        elif contrast:pause=.24
        if delivery=="reflective" and end_sentence:pause+=.04
        if delivery=="energetic":pause=max(.08,pause-.04)
        plan.append((phrase,pace,pause))
    return plan

def bounded_silence(samples,rate):
    """Limit long synthetic leading/trailing silence, not actual speech."""
    import numpy as np
    a=np.asarray(samples).reshape(-1)
    if not len(a):return a
    peak=float(np.max(np.abs(a)))
    if peak<=0:return a
    voiced=np.flatnonzero(np.abs(a)>max(.0003,peak*.008))
    if not len(voiced):return a
    start=max(0,int(voiced[0])-int(rate*.045))
    stop=min(len(a),int(voiced[-1])+int(rate*.10)+1)
    return a[start:stop]

class KokoroSpeech:
    def __init__(self):
        model=MODEL_DIR/"kokoro-v1.0.onnx"
        voices=MODEL_DIR/"voices-v1.0.bin"
        if not model.is_file() or not voices.is_file():
            raise RuntimeError("Kokoro model files not installed. Run video/setup-kokoro.ps1 on Windows.")
        # The ONNX adapter can be replaced without changing the video manifest.
        os.environ.setdefault("ONNX_PROVIDER","CPUExecutionProvider")
        try:
            import soundfile
            from kokoro_onnx import Kokoro
        except ImportError as exc:
            raise RuntimeError("Kokoro dependencies not installed. Run video/setup-kokoro.ps1.") from exc
        self.soundfile=soundfile
        self.engine=Kokoro(str(model),str(voices))
        self.available=set(self.engine.get_voices())
        self.session=FloatSpeedSession(self.engine.sess)
        self.engine.sess=self.session

    def speak(self,text,profile_id,speed,path,language="en",delivery="auto"):
        voice=VOICES.get(profile_id)
        if not voice or voice["model"] not in self.available:
            raise ValueError(f"Selected neural voice {profile_id} is unavailable; choose another voice. No fallback used.")
        if not isinstance(speed,(float,int)) or isinstance(speed,bool) or not .85<=speed<=1.15:
            raise ValueError("Voice pace must be between 0.85 and 1.15.")
        if language not in ("en","hi"): raise ValueError("Choose English or Hindi narration.")
        import numpy as np
        phrases=delivery_plan(text,language,speed,delivery)
        pieces=[];rate=None;previous_pause=0
        try:
            for phrase,pace,pause in phrases:
                self.session.speed=pace
                samples,new_rate=self.engine.create(phrase,voice=voice["model"],speed=pace,lang="hi" if language=="hi" else voice["language"])
                if len(samples)==0 or not new_rate or rate is not None and rate!=new_rate:
                    raise RuntimeError("Voice engine returned empty speech or inconsistent sample rate.")
                rate=new_rate
                # Keep the model's natural tail; add only a short editorial
                # pause between sentences. Never splice within a word.
                if pieces:pieces.append(np.zeros(int(rate*previous_pause),dtype=np.asarray(samples).dtype))
                pieces.append(bounded_silence(samples,rate))
                previous_pause=pause
        finally:
            self.session.speed=None
        if not pieces or not rate:raise RuntimeError("Voice engine returned no speech.")
        self.soundfile.write(str(path), np.concatenate(pieces), rate, subtype="PCM_16")

def kokoro_narration(script,speakers,temp):
    language=speech_language(script["language"])
    used={s["speakerId"] for s in script["scenes"]}
    selected=[speakers[key].get("voiceId") for key in used]
    if any(v not in VOICES for v in selected) or len(set(VOICES[v]["model"] for v in selected))!=len(selected):
        raise ValueError("Each speaking participant must have a different supported neural model voice.")
    engine=KokoroSpeech()
    paths={}
    for i,scene in enumerate(script["scenes"]):
        speaker=speakers[scene["speakerId"]]
        path=temp/(scene["id"]+".wav")
        print(f"Synthesizing voice {i+1}/{len(script['scenes'])}: {speaker['label']}",flush=True)
        engine.speak(scene["narration"],speaker["voiceId"],speaker.get("speed",1.0),path,language,scene_delivery(scene))
        paths[scene["id"]]=path
    return paths

def cast_preview(engine,manifest,output,language="en"):
    cast=json.loads(manifest.read_text(encoding="utf-8"))
    if not isinstance(cast,list) or not 2<=len(cast)<=9:
        raise ValueError("Choose a cast of two to nine speakers.")
    profiles=[s.get("voiceId") for s in cast]
    if any(v not in VOICES for v in profiles) or len({VOICES[v]["model"] for v in profiles})!=len(profiles):
        raise ValueError("Cast preview requires unique installed model voices.")
    # Synthetic audition dialogue, independent of actual council data.
    sentences=["Welcome to Synexa. Could a four-day school week benefit students? Let's hear the panel.",
        "I can see the appeal. An extra day off might give students and teachers more time to recover.",
        "But what about families who cannot arrange childcare? I think that's an important concern.",
        "I'd like to see the evidence. We should compare academic results before making a change.",
        "I agree that a pilot could help. Different communities may need different arrangements.",
        "What matters is whether the proposed change improves learning without creating new problems.",
        "We should also consider costs, schedules and how schools would support families.",
        "There are trade-offs on both sides. I would keep testing the alternatives.",
        "The conclusion should depend on the results, rather than what we expect to happen."]
    closing="Interesting perspectives. Which argument do you find most convincing?"
    if language=="hi":
        sentences=["सिनेक्सा में आपका स्वागत है। क्या चार दिन का स्कूल सप्ताह लाभदायक होगा?",
            "एक अतिरिक्त छुट्टी से बच्चों और शिक्षकों को आराम मिल सकता है।",
            "लेकिन उन परिवारों का क्या होगा जिन्हें बच्चों की देखभाल में कठिनाई होगी?",
            "निर्णय लेने से पहले हमें पढ़ाई के नतीजों की तुलना करनी चाहिए।",
            "एक सीमित प्रयोग उपयोगी हो सकता है।",
            "हमें देखना होगा कि इससे पढ़ाई में सुधार होता है या नहीं।",
            "खर्च और परिवारों की सुविधा पर भी विचार करना चाहिए।",
            "दोनों पक्षों के अपने तर्क हैं। हमें और जानकारी चाहिए।",
            "निष्कर्ष वास्तविक नतीजों पर आधारित होना चाहिए।"]
        closing="दिलचस्प विचार हैं। आपको कौन सा तर्क सबसे सही लगा?"
    turns=[(s,sentences[i]) for i,s in enumerate(cast)]
    turns.append((cast[0],closing))
    with tempfile.TemporaryDirectory(prefix="synexa-voice-") as folder:
        clips=[]
        for i,(s,line) in enumerate(turns):
            f=Path(folder)/f"speech-{i}.wav"
            engine.speak(line,s["voiceId"],s["speed"],f,language)
            clips.append(f)
        with wave.open(str(clips[0]),"rb") as first:
            params=first.getparams()
        output.parent.mkdir(parents=True,exist_ok=True)
        with wave.open(str(output),"wb") as out:
            out.setparams(params)
            for f in clips:
                with wave.open(str(f),"rb") as clip:
                    if (clip.getnchannels(),clip.getsampwidth(),clip.getframerate())!=(params.nchannels,params.sampwidth,params.framerate):
                        raise ValueError("Voice preview sample formats differ.")
                    out.writeframes(clip.readframes(clip.getnframes()))
                    out.writeframes(b"\0"*(int(params.framerate*.32)*params.nchannels*params.sampwidth))

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--check",action="store_true")
    p.add_argument("--voice",choices=list(VOICES))
    p.add_argument("--language",choices=["en","hi"],default="en")
    p.add_argument("--list-voices",action="store_true")
    p.add_argument("--speed",type=float,default=1.0)
    p.add_argument("--output",type=Path)
    p.add_argument("--cast",type=Path,help="Synthetic multi-speaker audition from local cast manifest")
    p.add_argument("--samples",type=Path,help="Generate all 54 audition WAVs into a directory")
    a=p.parse_args()
    try:
        engine=KokoroSpeech()
        if a.list_voices:
            print(json.dumps(sorted(engine.available)))
        elif a.check:
            missing=[v["model"] for v in VOICES.values() if v["model"] not in engine.available]
            if missing: raise RuntimeError("Model lacks catalogue voices: "+", ".join(missing))
            with tempfile.TemporaryDirectory() as folder:
                sample=Path(folder)/"check.wav"
                engine.speak("Welcome to Synexa.", "host", .99, sample)
                with wave.open(str(sample),"rb") as wav:
                    if not wav.getnframes(): raise RuntimeError("Empty English speech test.")
                engine.speak("सिनेक्सा में आपका स्वागत है।", "hf_alpha", .99, sample,"hi")
                with wave.open(str(sample),"rb") as wav:
                    if not wav.getnframes(): raise RuntimeError("Empty Hindi speech test.")
            print(f"Kokoro loaded; all {len(VOICES)} catalogue voices available. English and Hindi synthesis smoke tests passed.")
        elif a.cast and a.output:
            cast_preview(engine,a.cast,a.output,a.language)
        elif a.samples:
            a.samples.mkdir(parents=True,exist_ok=True)
            for v in VOICES.values():
                engine.speak(HINDI_PREVIEW if a.language=="hi" else PREVIEW_TEXT,v["id"],v["speed"],a.samples/(v["id"]+".wav"),a.language)
                print("Saved "+v["id"],flush=True)
        elif a.voice and a.output:
            a.output.parent.mkdir(parents=True,exist_ok=True)
            engine.speak(HINDI_PREVIEW if a.language=="hi" else PREVIEW_TEXT,a.voice,a.speed,a.output,a.language)
        else: p.error("Choose --check, --samples, or --voice with --output.")
        return 0
    except Exception as exc:
        print("Kokoro error: "+str(exc),file=sys.stderr)
        return 1

if __name__=="__main__":raise SystemExit(main())

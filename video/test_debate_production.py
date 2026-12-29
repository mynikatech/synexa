import json
from pathlib import Path
import tempfile
import unittest
import wave
from unittest.mock import patch
from PIL import Image
from debate_avatar import AVATARS, VOICES, ROOT, identity, portrait
from render_video import read_script, find_fonts, caption_pages
from debate_studio import studio_frame
from roundtable import seating,camera_for_turn,roundtable_frame
from neural_voice import kokoro_narration,cast_preview,FloatSpeedSession,speech_language

SAMPLE=Path(__file__).with_name("sample-script.json")

class ProductionTests(unittest.TestCase):
    def test_assets_and_voice_identities(self):
        self.assertEqual(len(AVATARS),12)
        self.assertEqual(len({v["model"] for v in VOICES.values()}),54)
        for name in AVATARS:
            p=ROOT/"frontend/public/production/avatars"/(name+".png")
            with Image.open(p) as im:self.assertEqual(im.size,(480,480))
        self.assertEqual(identity({"id":"moderator","avatarId":"titan","voice":0}),identity({"id":"participant-1","avatarId":"titan","voice":3}))
    def test_legacy_and_duplicate_cast(self):
        script,speakers=read_script(SAMPLE)
        self.assertEqual(speakers["moderator"]["voiceId"],"host")
        script["speakers"][1]["voiceId"]="host"
        with tempfile.TemporaryDirectory() as tmp:
            f=Path(tmp)/"duplicate.json";f.write_text(json.dumps(script))
            with self.assertRaisesRegex(ValueError,"distinct"):read_script(f)
    def test_studio_layouts(self):
        script,speakers=read_script(SAMPLE)
        scene=script["scenes"][0];fonts=find_fonts(None)
        for size in ((1280,720),(720,1280),(1920,1080),(1080,1920)):
            scale=size[0]/(1280 if size[0]>size[1] else 720)
            pages=caption_pages(scene["narration"],fonts.get(31*scale),size[0]*.81,4 if size[1]>size[0] else 2)
            a=studio_frame(script,scene,speakers["moderator"],0,len(script["scenes"]),pages[0],size,fonts,False,0)
            b=studio_frame(script,scene,speakers["moderator"],0,len(script["scenes"]),pages[0],size,fonts,False,1)
            self.assertEqual(a.size,size);self.assertNotEqual(a.tobytes(),b.tobytes())
    def test_roundtable_fixed_seats_and_camera(self):
        script,speakers=read_script(Path(__file__).with_name("debate-demo-script.json"))
        seats=seating(script["speakers"])
        self.assertEqual(seats["moderator"][0],640)
        self.assertEqual(len(set(seats.values())),5)
        for name in AVATARS:
            with Image.open(ROOT/"frontend/public/production/humans"/(name+".png")) as im:
                self.assertEqual(im.mode,"RGBA")
                self.assertEqual(im.size,(362,362))
        self.assertEqual(camera_for_turn(script,0,4,12),"wide")
        self.assertEqual(camera_for_turn(script,1,0,12),"wide")
        self.assertEqual(camera_for_turn(script,1,4,12),"medium")
        self.assertEqual(camera_for_turn(script,1,11.1,12),"wide")
        scene=script["scenes"][1];fonts=find_fonts(None)
        for size in ((1280,720),(720,1280),(1920,1080),(1080,1920)):
            wide=roundtable_frame(script,scene,speakers[scene["speakerId"]],1,6,scene["narration"],size,fonts,False,0,"wide")
            close=roundtable_frame(script,scene,speakers[scene["speakerId"]],1,6,scene["narration"],size,fonts,False,1,"medium")
            self.assertEqual(wide.size,size);self.assertNotEqual(wide.tobytes(),close.tobytes())
        self.assertEqual(seats,seating(script["speakers"]))
        script["avatarLook"]="android"
        self.assertEqual(roundtable_frame(script,scene,speakers[scene["speakerId"]],1,6,scene["narration"],(1280,720),fonts,False).size,(1280,720))
    def test_cast_audition_uses_distinct_voices(self):
        class Engine:
            def __init__(self):self.ids=[]
            def speak(self,text,voice_id,speed,path,language="en"):
                self.ids.append(voice_id)
                with wave.open(str(path),"wb") as wav:
                    wav.setnchannels(1);wav.setsampwidth(2);wav.setframerate(8000)
                    wav.writeframes(b"\0\0"*800)
        with tempfile.TemporaryDirectory() as tmp:
            manifest=Path(tmp)/"cast.json";out=Path(tmp)/"cast.wav"
            manifest.write_text(json.dumps([{"voiceId":"host","speed":1},{"voiceId":"analyst","speed":1}]))
            engine=Engine();cast_preview(engine,manifest,out)
            self.assertEqual(engine.ids,["host","analyst","host"])
            with wave.open(str(out),"rb") as wav:self.assertGreater(wav.getnframes(),800)
    def test_float_speed_adapter_preserves_fractional_pace(self):
        try: import numpy as np
        except ImportError: self.skipTest("Optional neural dependency numpy not installed")
        from types import SimpleNamespace
        class Session:
            def get_inputs(self):return [SimpleNamespace(name="speed",type="tensor(float)")]
            def run(self,outputs,feed):return feed
        adapter=FloatSpeedSession(Session());adapter.speed=.99
        original={"speed":np.array([0],dtype=np.int32),"style":object()}
        feed=adapter.run(None,original)
        self.assertEqual(feed["speed"].dtype,np.float32)
        self.assertAlmostEqual(float(feed["speed"][0]),.99)
        self.assertIs(feed["style"],original["style"])
        self.assertEqual(original["speed"].dtype,np.int32)
        self.assertEqual(speech_language("हिंदी"),"hi")
        with self.assertRaises(ValueError):speech_language("French")
    def test_conversational_delivery_plan(self):
        from neural_voice import delivery_plan, scene_delivery
        text="I support this proposal. But what about childcare? My final view is conditional."
        measured=delivery_plan(text,"en-us",1,"measured")
        energetic=delivery_plan(text,"en-us",1,"energetic")
        self.assertEqual([x[0] for x in measured],[x[0] for x in energetic])
        self.assertNotEqual([x[1] for x in measured],[x[1] for x in energetic])
        self.assertTrue(all(.85<=x[1]<=1.15 for x in measured+energetic))
        self.assertGreater(measured[1][2],measured[0][2])
        self.assertEqual(scene_delivery({"speakerId":"moderator","headline":"Opening","round":None}),"energetic")
        self.assertEqual(scene_delivery({"speakerId":"participant-1","headline":"Rebuttal","round":2}),"challenging")
        self.assertEqual(scene_delivery({"speakerId":"participant-1","headline":"Rebuttal","round":2,"delivery":"reflective"}),"reflective")
    def test_neural_adapter_no_fallback(self):
        script,speakers=read_script(SAMPLE)
        # Confirm exact selected IDs, pace and text passed to engine.
        with tempfile.TemporaryDirectory() as tmp,patch("neural_voice.KokoroSpeech") as adapter:
            paths=kokoro_narration(script,speakers,Path(tmp))
            self.assertEqual(len(paths),4)
            call=adapter.return_value.speak.call_args_list[0].args
            self.assertEqual(call[0],script["scenes"][0]["narration"])
            self.assertEqual(call[1],"host")
            self.assertEqual(call[2],speakers["moderator"]["speed"])
        speakers["participant-1"]["voiceId"]="host"
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError,"different"):kokoro_narration(script,speakers,Path(tmp))

if __name__=="__main__":unittest.main()

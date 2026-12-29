import json
from pathlib import Path
import tempfile
import unittest
from PIL import Image
from cinematic import CAST, ASSETS, cinematic_camera, cinematic_frame
from debate_avatar import VOICES
from render_video import read_script, find_fonts, caption_pages

DEMO=Path(__file__).with_name("debate-demo-script.json")

class CinematicTests(unittest.TestCase):
    def script(self,count=5,layout="landscape"):
        script=json.loads(DEMO.read_text())
        script.update(studioId="cinematic",presentation="debate",avatarLook="human",layout=layout)
        if count==4:
            script["speakers"].pop(3)
            script["scenes"]=[s for s in script["scenes"] if s["speakerId"]!="participant-3"]
        for s,avatar in zip(script["speakers"],CAST[str(count)]):s["avatarId"]=avatar
        return script

    def read(self,script):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/"script.json";p.write_text(json.dumps(script),encoding="utf-8")
            return read_script(p)

    def test_asset_package_and_identity(self):
        for count in (4,5):
            script,speakers=self.read(self.script(count))
            self.assertEqual(cinematic_camera(script,0,0,7),"overhead")
            self.assertEqual(cinematic_camera(script,0,1.5,7),"wide")
            self.assertEqual(cinematic_camera(script,0,3,7),"adrian")
            self.assertEqual(cinematic_camera(script,1,0,3),"atlas")
            self.assertEqual(cinematic_camera(script,2,0,3),"phoenix")
            self.assertEqual(cinematic_camera(script,len(script["scenes"])-1,9.2,10),"reverse")
            for name in (*CAST[str(count)],"overhead","wide","reverse"):
                with Image.open(ASSETS/str(count)/(name+".jpg")) as im:
                    self.assertAlmostEqual(im.width/im.height,16/9,delta=.04)
            script["speakers"][1]["avatarId"],script["speakers"][-1]["avatarId"]=script["speakers"][-1]["avatarId"],script["speakers"][1]["avatarId"]
            self.read(script)
            self.assertEqual(cinematic_camera(script,1,0,3),"lyra")
            script["speakers"][1]["avatarId"]="nexus"
            with self.assertRaisesRegex(ValueError,"photographed cast"):self.read(script)

    def test_expanded_room_pack(self):
        for count in (3,6,7,8,9):
            script=self.script()
            script["speakers"]=[dict(id="moderator" if i==0 else f"participant-{i}",label=f"Speaker {i}",voice=i,voiceId=list(VOICES)[i],avatarId=a,speed=1) for i,a in enumerate(CAST[str(count)])]
            script["scenes"]=[dict(id=f"scene-{i+1:03}",speakerId=s["id"],round=None if i==0 else 1,headline="Test",narration="I think we should consider the evidence.") for i,s in enumerate(script["speakers"])]
            script, speakers=self.read(script)
            self.assertEqual(len(speakers),count)
            for shot in (*CAST[str(count)],"overhead","wide","reverse"):
                with Image.open(ASSETS/str(count)/(shot+".jpg")) as im:self.assertEqual(im.size,(1280,720)) if shot not in CAST[str(count)] else self.assertAlmostEqual(im.width/im.height,16/9,delta=.04)
            self.assertEqual(cinematic_camera(script,0,0,7),"overhead")
            self.assertEqual(cinematic_camera(script,1,0,7),CAST[str(count)][1])
            self.assertEqual(cinematic_camera(script,1,6.5,12),"overhead")
            self.assertEqual(cinematic_camera(script,count-1,9.5,10),"wide")
            im=cinematic_frame(script,script["scenes"][0],speakers["moderator"],0,count,"Opening",(1280,720),find_fonts(None),True,"wide")
            self.assertEqual(im.size,(1280,720))

    def test_display_and_portrait_layouts(self):
        script,speakers=self.read(self.script())
        scene=script["scenes"][1]
        for size in ((1280,720),(720,1280),(1920,1080),(1080,1920)):
            font=find_fonts(None)
            wide=cinematic_frame(script,scene,speakers[scene["speakerId"]],1,6,"Test caption",size,font,False,"wide")
            close=cinematic_frame(script,scene,speakers[scene["speakerId"]],1,6,"Test caption",size,font,False,"atlas")
            self.assertEqual(wide.size,size)
            self.assertNotEqual(wide.tobytes(),close.tobytes())

    def test_invalid_appearance_format_count(self):
        script=self.script()
        for patch in ({"avatarLook":"android"},{"presentation":"recap"}):
            with self.assertRaisesRegex(ValueError,"photographed cast"):self.read({**script,**patch})
        script=self.script(4)
        script["speakers"].pop()
        script["scenes"]=[s for s in script["scenes"] if s["speakerId"]!="participant-4"]
        with self.assertRaisesRegex(ValueError,"photographed cast"):self.read(script)

if __name__=="__main__":unittest.main()

import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from cinematic import CAST
from host_trailer import host_trailer_frame
from render_video import read_script,find_fonts

def demo_trailer():
    script=json.loads(Path(__file__).with_name("debate-demo-script.json").read_text())
    script.update(studioId="cinematic",avatarLook="human",presentation="reel",reelStyle="host-trailer",layout="portrait",title="Can money buy Olympic glory?")
    for speaker,avatar in zip(script["speakers"],CAST["5"]):speaker["avatarId"]=avatar
    acts=[
        ("Can money buy Olympic glory?","Can money buy Olympic glory?"),
        ("Four independent AI minds","We brought four independent AI minds together for three rounds of discussion."),
        ("What did they conclude?","They examined the evidence and tested their arguments. What did they agree on, and where did they see things differently?"),
        ("Visit Synexa","Want to know more? Visit Synexa to watch the full debate.")
    ]
    script["scenes"]=[{"id":f"scene-{i+1:03}","speakerId":"moderator","round":None,"headline":h,"narration":n} for i,(h,n) in enumerate(acts)]
    return script

class HostTrailerTests(unittest.TestCase):
    def test_frames_and_strict_manifest(self):
        script=demo_trailer()
        with TemporaryDirectory() as tmp:
            path=Path(tmp)/"script.json"
            path.write_text(json.dumps(script))
            valid,_=read_script(path)
            fonts=find_fonts(None)
            for size in ((720,1280),(1080,1920)):
                frames=[host_trailer_frame(valid,scene,i,"Sample caption",size,fonts) for i,scene in enumerate(valid["scenes"])]
                self.assertTrue(all(im.size==size for im in frames))
                self.assertEqual(len({im.tobytes() for im in frames}),4)
            script["scenes"][1].update(speakerId="participant-1",round=1)
            path.write_text(json.dumps(script))
            with self.assertRaisesRegex(ValueError,"moderator-only"):read_script(path)
    def test_fallback_portraits(self):
        script=demo_trailer()
        script["studioId"]="arena"
        for i,scene in enumerate(script["scenes"]):
            image=host_trailer_frame(script,scene,i,"Sample caption",(720,1280),find_fonts(None))
            self.assertEqual(image.size,(720,1280))

class CinematicPromoTests(unittest.TestCase):
    def test_dynamic_shots_and_manifest(self):
        from cinematic_promo import promo_shots,promo_frame
        script=demo_trailer()
        script["reelStyle"]="cinematic-promo";script["promo"]={"pack":"sports"}
        script["scenes"].insert(1,{"id":"scene-reveal","speakerId":"moderator","round":None,"headline":"AI takes the floor","narration":"Now see how AI debates."})
        script["scenes"][3]["chart"]={"title":"Reported overlap","unit":"%","source":"Council preliminary analysis","values":[{"label":"Mean","value":60.2}]}
        with TemporaryDirectory() as tmp:
            path=Path(tmp)/"script.json";path.write_text(json.dumps(script))
            valid,_=read_script(path)
            self.assertEqual(sum(len(s[1]) for s in promo_shots(valid,2)),4)
            for i,scene in enumerate(valid["scenes"]):
                for shot in promo_shots(valid,i):
                    img=promo_frame(valid,scene,i,"Sample caption",(720,1280),find_fonts(None),shot)
                    self.assertEqual(img.size,(720,1280))
            # World-affairs trailers no longer use unrelated generic imagery
            # when the administrator has not supplied an actual picture.
            script["promo"]={"pack":"world"}
            script["topic"]="Should the same principles apply to Cuba, Ukraine and Taiwan?"
            self.assertEqual([a[0] for a in promo_shots(script,0)],["host","question"])
            self.assertEqual(promo_shots(script,4),[("host",None)])
            for kind in (("host",None),("question",None),("cast",script["speakers"][1:3])):
                im=promo_frame(script,script["scenes"][0],0,"Sample caption",(720,1280),find_fonts(None),kind)
                self.assertEqual(im.size,(720,1280))
            script["promo"]={"pack":"../../private"};path.write_text(json.dumps(script))
            with self.assertRaisesRegex(ValueError,"Unknown promotional"):read_script(path)
            script["promo"]={"pack":"sports","images":["data:image/jpeg;base64,YQ=="]};path.write_text(json.dumps(script))
            with self.assertRaisesRegex(ValueError,"JPEG"):read_script(path)
            script=demo_trailer();script.update(presentation="condensed",layout="landscape");script.pop("reelStyle")
            path.write_text(json.dumps(script));read_script(path)

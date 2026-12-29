import json
from pathlib import Path
import unittest
from branding import MUSIC, INTRO_SECONDS, REEL_OUTRO_SECONDS, brand_frame
from cinematic import CAST, cinematic_camera
from render_video import find_fonts, audio_duration

class BrandingTests(unittest.TestCase):
    def test_music_and_frames(self):
        self.assertAlmostEqual(audio_duration(MUSIC), INTRO_SECONDS, delta=.12)
        script=json.loads(Path(__file__).with_name("debate-demo-script.json").read_text())
        script.update(studioId="cinematic",presentation="debate")
        for speaker,avatar in zip(script["speakers"],CAST["5"]):speaker["avatarId"]=avatar
        for size in ((1280,720),(720,1280)):
            frames=[brand_frame(script,size,find_fonts(None),stage) for stage in ("question","minds","title","outro")]
            self.assertTrue(all(f.size==size for f in frames))
            self.assertNotEqual(frames[0].tobytes(),frames[1].tobytes())
        script.update(presentation="reel",layout="portrait")
        self.assertEqual(cinematic_camera(script,0,0,4),"wide")
        self.assertEqual(cinematic_camera(script,0,.5,4),"adrian")
        self.assertEqual(cinematic_camera(script,1,0,4),"atlas")
        self.assertLess(REEL_OUTRO_SECONDS,3)

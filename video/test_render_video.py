import json
from pathlib import Path
import tempfile
import unittest
import wave

from render_video import read_script, supplied_audio, audio_duration, timestamp, frame_durations, find_fonts, caption_pages, slide

SAMPLE=Path(__file__).with_name("sample-script.json")

class RenderTests(unittest.TestCase):
    def test_schema_and_safety(self):
        script,speakers=read_script(SAMPLE)
        self.assertEqual(len(speakers),3)
        self.assertEqual(len(script["scenes"]),4)
        with tempfile.TemporaryDirectory() as folder:
            f=Path(folder)/"bad.json"
            script["scenes"][0]["id"]="../bad"
            f.write_text(json.dumps(script))
            with self.assertRaises(ValueError):read_script(f)

    def test_missing_duplicate_and_valid_audio(self):
        script,_=read_script(SAMPLE)
        with tempfile.TemporaryDirectory() as folder:
            folder=Path(folder)
            with self.assertRaisesRegex(ValueError,"Missing"):supplied_audio(script["scenes"],folder)
            for scene in script["scenes"]:
                with wave.open(str(folder/(scene["id"]+".wav")),"wb") as f:
                    f.setnchannels(1);f.setsampwidth(2);f.setframerate(8000);f.writeframes(b"\0\0"*8000)
            paths=supplied_audio(script["scenes"],folder)
            self.assertAlmostEqual(audio_duration(paths["scene-001"]),1,places=2)
            (folder/"scene-001.mp3").write_bytes(b"bad")
            with self.assertRaisesRegex(ValueError,"either"):supplied_audio(script["scenes"],folder)

    def test_timing(self):
        self.assertEqual(timestamp(3661.123),"01:01:01,123")
        self.assertAlmostEqual(sum(frame_durations(["one two","three"],7)),7)
        self.assertGreater(frame_durations(["one two","three"],7)[0],frame_durations(["one two","three"],7)[1])

    def test_landscape_and_portrait_frame_layout(self):
        script,speakers=read_script(SAMPLE)
        fonts=find_fonts(None)
        for size in [(1280,720),(720,1280),(1920,1080),(1080,1920)]:
            scale=size[0]/(1280 if size[0]>size[1] else 720)
            scene=script["scenes"][0];pages=caption_pages(scene["narration"],fonts.get(31*scale),size[0]*.81,4 if size[1]>size[0] else 2)
            image=slide(script,scene,speakers["moderator"],0,4,0,len(pages),pages[0],size,fonts,True)
            self.assertEqual(image.size,size)

if __name__=="__main__":unittest.main()

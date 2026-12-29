import json
from pathlib import Path
import tempfile
import shutil
import unittest
import wave

from render_video import read_script, supplied_audio, audio_duration, timestamp, frame_durations, find_fonts, caption_pages, slide, fit_kokoro_reel_audio, reel_scene_frames, REEL_BUDGET_FRAMES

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

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"),"FFmpeg required")
    def test_reel_audio_bounded_fit(self):
        with tempfile.TemporaryDirectory() as folder:
            folder=Path(folder)
            audio={}
            for i in range(5):
                f=folder/f"scene-{i}.wav"
                with wave.open(str(f),"wb") as w:
                    w.setnchannels(1);w.setsampwidth(2);w.setframerate(24000)
                    w.writeframes(b"\0\0"*round(5.4*24000))
                audio[str(i)]=f
            measured={k:audio_duration(f) for k,f in audio.items()}
            self.assertGreater(sum(reel_scene_frames(d) for d in measured.values()),REEL_BUDGET_FRAMES)
            new,new_measured=fit_kokoro_reel_audio(audio,measured,folder)
            self.assertLessEqual(sum(reel_scene_frames(d) for d in new_measured.values()),REEL_BUDGET_FRAMES)
            self.assertTrue(all(new[k]!=audio[k] and audio[k].exists() for k in audio))
            self.assertLess(sum(new_measured.values()),sum(measured.values()))
            snug={k:3.0 for k in audio}
            self.assertIs(fit_kokoro_reel_audio(audio,snug,folder)[0],audio)
            with self.assertRaisesRegex(ValueError,"cannot fit naturally"):
                fit_kokoro_reel_audio(audio,{k:7.0 for k in audio},folder)

    def test_landscape_and_portrait_frame_layout(self):
        script,speakers=read_script(SAMPLE)
        fonts=find_fonts(None)
        for size in [(1280,720),(720,1280),(1920,1080),(1080,1920)]:
            scale=size[0]/(1280 if size[0]>size[1] else 720)
            scene=script["scenes"][0];pages=caption_pages(scene["narration"],fonts.get(31*scale),size[0]*.81,4 if size[1]>size[0] else 2)
            image=slide(script,scene,speakers["moderator"],0,4,0,len(pages),pages[0],size,fonts,True)
            self.assertEqual(image.size,size)

if __name__=="__main__":unittest.main()

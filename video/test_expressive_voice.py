"""Offline planner, DSP and voice-adapter tests; no model files or network."""
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import wave

from neural_voice import (
    PROMO_AUDITION, PROMO_PERFORMANCE, SpeechCue, delivery_plan,
    kokoro_narration, performance_plan, promo_audition, render_cues, scene_performance,
    shape_phrase, speech_phrases, synthesis_pace,
)
HAS_NUMPY=importlib.util.find_spec("numpy") is not None

class PerformanceTests(unittest.TestCase):
    def test_promo_beats_and_operator_override(self):
        scenes=[{"speakerId":"moderator","headline":"Test","narration":line} for line in PROMO_AUDITION]
        script={"presentation":"reel","reelStyle":"cinematic-promo","scenes":scenes}
        self.assertEqual(tuple(scene_performance(script,s,i) for i,s in enumerate(scenes)),PROMO_PERFORMANCE)
        scenes[3]["delivery"]="measured"
        self.assertEqual(scene_performance(script,scenes[3],3),"measured")
        debate={"presentation":"debate","scenes":[{"speakerId":"moderator"},{"speakerId":"participant-1","round":1},
                 {"speakerId":"participant-1","round":2},{"speakerId":"moderator","headline":"Moderator assessment"},{"speakerId":"moderator"}]}
        self.assertEqual([scene_performance(debate,s,i) for i,s in enumerate(debate["scenes"])],
                         ["hook","measured","challenging","conclusion","conclusion"])
        legacy={"presentation":"reel","reelStyle":"host-trailer","scenes":scenes[:4]}
        scenes[3].pop("delivery")
        self.assertEqual([scene_performance(legacy,s,i) for i,s in enumerate(legacy["scenes"])],
                         ["hook","reveal","challenge","cta"])

    def test_rhetorical_contrast_keeps_spoken_words_and_changes_delivery(self):
        line="One standard, or double standards?"
        cues=performance_plan(line,"en",.99,"challenge")
        self.assertEqual([c.text for c in cues],["One standard,","or double standards?"])
        self.assertGreaterEqual(cues[0].pause,.15)
        self.assertGreater(cues[1].gain_db,cues[0].gain_db)
        self.assertGreater(cues[1].pitch,cues[0].pitch)
        self.assertLess(cues[1].pace,cues[0].pace)
        self.assertEqual(len(delivery_plan(line,"en",.99,"energetic")),1)

    def test_opening_reveal_and_closing_have_different_performance(self):
        profiles=[performance_plan(line,"en",.99,style) for line,style in zip(PROMO_AUDITION,PROMO_PERFORMANCE)]
        self.assertGreater(profiles[1][0].pace,profiles[0][-1].pace)
        self.assertGreater(profiles[1][0].pitch,profiles[2][0].pitch)
        self.assertLess(profiles[4][-1].pace,profiles[4][0].pace)
        self.assertEqual(profiles[4][-1].text,"Visit Sin-ex-ah.")

    def test_facts_and_punctuation_are_preserved(self):
        texts=[
            "If America's reported action against Cuba was justified, what about Ukraine and Taiwan?",
            "The result was 12.04, or 60.2% of the group. The interval was 10–20.",
            "Dr. Rao considered 2,400 records, 90 reports, and four alternatives.",
            "We can compare 1.25 and 2.50, but we should preserve the uncertainty.",
            "अगर एक नियम यहाँ लागू होता है, तो क्या वह हर जगह लागू होना चाहिए?",
        ]
        for line in texts:
            lang="hi" if line.startswith("अगर") else "en"
            for style in ("hook","measured","challenging","reflective","energetic","challenge","cta"):
                cues=performance_plan(line,lang,1.0,style)
                self.assertEqual(" ".join(c.text for c in cues)," ".join(speech_phrases(line,lang)))
                self.assertTrue(all(c.text.strip() for c in cues))
        self.assertIn("twelve point zero four", " ".join(c.text for c in performance_plan(texts[1],"en",1,"measured")))
        self.assertEqual(len(performance_plan(texts[2],"en",1,"measured")),1)

    def test_limits_and_bad_style(self):
        for speed in (.85,.99,1.15):
            for style in (*PROMO_PERFORMANCE,"auto","reflective","measured","challenging","energetic"):
                for cue in performance_plan("But what really matters? One standard, or double standards?","en",speed,style):
                    self.assertLessEqual(cue.pause,.32)
                    self.assertGreaterEqual(cue.pace,.85);self.assertLessEqual(cue.pace,1.15)
                    self.assertGreaterEqual(synthesis_pace(cue),.85);self.assertLessEqual(synthesis_pace(cue),1.15)
                    self.assertTrue(-.65<=cue.pitch<=.85)
                    self.assertTrue(-.5<=cue.gain_db<=1.5)
        with self.assertRaises(ValueError):performance_plan("Test","en",1,"invalid")

    @unittest.skipUnless(HAS_NUMPY,"Kokoro's numpy dependency required")
    def test_pitch_gain_and_duration_shape(self):
        import numpy as np
        rate=24000
        t=np.arange(rate)/rate
        a=(.3*np.sin(2*np.pi*200*t)).astype(np.float32)
        cue=SpeechCue("test",1,.1,.8,1.2)
        b=shape_phrase(a,rate,cue)
        expected=2**(.8/12)
        self.assertAlmostEqual(len(b),rate/expected,delta=2)
        frequency=np.argmax(abs(np.fft.rfft(b)))*rate/len(b)
        self.assertAlmostEqual(frequency,200*expected,delta=1.5)
        self.assertGreater(np.max(abs(b)),np.max(abs(a)))
        self.assertEqual(b[0],0);self.assertEqual(b[-1],0)
        self.assertTrue(np.isfinite(b).all())

    @unittest.skipUnless(HAS_NUMPY,"Kokoro's numpy dependency required")
    def test_real_adapter_boundary_via_mock_synthesis(self):
        import numpy as np
        class Session: speed=None
        class Engine:
            def __init__(self,session):self.session=session;self.calls=[]
            def create(self,text,voice,speed,lang):
                self.calls.append((text,voice,speed,lang,self.session.speed))
                a=np.sin(2*np.pi*180*np.arange(12000)/24000).astype(np.float32)*.99
                return a,24000
        session=Session();engine=Engine(session)
        voice={"model":"am_michael","language":"en-us"}
        line="One standard, or double standards?"
        result,rate=render_cues(engine,session,voice,line,"en",.99,"challenge")
        self.assertEqual(rate,24000)
        self.assertEqual([c[0] for c in engine.calls],["One standard,","or double standards?"])
        self.assertTrue(all(c[1]=="am_michael" and c[3]=="en-us" and c[2]==c[4] for c in engine.calls))
        self.assertIsNone(session.speed)
        self.assertLessEqual(np.max(abs(result)),.940001)
        self.assertGreater(len(result),24000)  # includes the rhetorical pause
        self.assertGreaterEqual(np.count_nonzero(result==0),4000)
        with self.assertRaises(RuntimeError):
            class Broken(Engine):
                def create(self,*args,**kwargs):raise RuntimeError("test failure")
            render_cues(Broken(session),session,voice,line,"en",.99,"challenge")
        self.assertIsNone(session.speed)

    def test_renderer_dispatch_preserves_cast_and_script(self):
        import copy
        scenes=[dict(id=f"scene-{i+1}", speakerId="moderator", narration=line)
                for i,line in enumerate(PROMO_AUDITION)]
        script=dict(language="English",presentation="reel",reelStyle="cinematic-promo",scenes=scenes)
        baseline=copy.deepcopy(script)
        speakers={"moderator":{"voiceId":"host","label":"Host","speed":.99}}
        with tempfile.TemporaryDirectory() as folder,patch("neural_voice.KokoroSpeech") as speech:
            paths=kokoro_narration(script,speakers,Path(folder))
            calls=speech.return_value.speak.call_args_list
            self.assertEqual(len(paths),5)
            self.assertEqual([c.args[0] for c in calls],list(PROMO_AUDITION))
            self.assertEqual([c.args[1] for c in calls],["host"]*5)
            self.assertEqual([c.args[5] for c in calls],list(PROMO_PERFORMANCE))
            self.assertEqual(script,baseline)
            scenes[3]["delivery"]="reflective"
            speech.return_value.speak.reset_mock()
            kokoro_narration(script,speakers,Path(folder))
            self.assertEqual(speech.return_value.speak.call_args_list[3].args[5],"reflective")

    def test_ab_audition_same_words_and_voice(self):
        class FakeSpeech:
            def __init__(self):self.calls=[]
            def speak(self,text,profile,speed,path,language,delivery):
                self.calls.append((text,profile,speed,language,delivery))
                with wave.open(str(path),"wb") as wav:
                    wav.setnchannels(1);wav.setsampwidth(2);wav.setframerate(8000)
                    wav.writeframes(bytes(1600))
        engine=FakeSpeech()
        with tempfile.TemporaryDirectory() as folder:
            output=Path(folder)
            promo_audition(engine,"host",.99,output,"en")
            self.assertEqual([c[:4] for c in engine.calls[:5]],[c[:4] for c in engine.calls[5:]])
            self.assertEqual([c[4] for c in engine.calls[:5]],["legacy"]*5)
            self.assertEqual(tuple(c[4] for c in engine.calls[5:]),PROMO_PERFORMANCE)
            for path in output.glob("*.wav"):
                with wave.open(str(path),"rb") as wav:
                    self.assertEqual(wav.getnframes(),5*800+4*2800)
            self.assertEqual(len(list(output.glob("*.wav"))),2)
            with self.assertRaises(ValueError):promo_audition(engine,"host",.99,output,"en")

if __name__=="__main__":unittest.main()

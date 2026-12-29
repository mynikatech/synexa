import unittest
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from render_video import read_script,find_fonts
from cinematic import cinematic_camera,cinematic_frame
from neural_voice import speech_phrases,phrase_speed

class EditorialTests(unittest.TestCase):
    def test_punctuation_and_decimals(self):
        self.assertEqual(speech_phrases("The overlap was 60.2%. But what does that mean?","en"),["The overlap was sixty point two percent.","But what does that mean?"])
        self.assertEqual(speech_phrases("60.2 % and 12.04, with 10–20 years.","en"),["sixty point two percent and twelve point zero four, with 10 to 20 years."])
        self.assertEqual(speech_phrases("A change of -0.05% and 1,234.50.","en"),["A change of minus zero point zero five percent and one thousand two hundred thirty four point five zero."])
        self.assertEqual(speech_phrases("Version 1.2.3.","en"),["Version 1.2.3."])
        self.assertEqual(speech_phrases("Visit Synexa.","en"),["Visit Sin-ex-ah."])
        self.assertEqual(speech_phrases("60.2%","hi"),["60.2 प्रतिशत"])
        self.assertAlmostEqual(phrase_speed("What about Cuba?",1),.97)
        self.assertEqual(phrase_speed("What about Cuba?",.85),.85)
    def test_chart_validation_and_render(self):
        script=json.loads(Path(__file__).with_name("debate-demo-script.json").read_text())
        script.update(studioId="cinematic", avatarLook="human")
        scene=script["scenes"][1]
        scene["chart"]={"title":"Historical overlap","unit":"%","source":"Council preliminary analysis","values":[{"label":"Reported mean","value":60.2}]}
        with TemporaryDirectory() as temp:
            p=Path(temp)/"script.json";p.write_text(json.dumps(script))
            valid,speakers=read_script(p)
            self.assertEqual(cinematic_camera(valid,1,5,10),"chart")
            for size in ((1280,720),(720,1280)):
                f=cinematic_frame(valid,valid["scenes"][1],speakers[scene["speakerId"]],1,6,"Reported preliminary figure.",size,find_fonts(None),False,"chart")
                self.assertEqual(f.size,size)
            scene["chart"]["values"][0]["value"]=101
            p.write_text(json.dumps(script))
            with self.assertRaisesRegex(ValueError,"chart"):read_script(p)

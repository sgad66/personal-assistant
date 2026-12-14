import importlib.util
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

try:
    import numpy as np
except ImportError:
    np = None

spec = importlib.util.spec_from_file_location("media", Path(__file__).resolve().parents[2] / "scripts/media.py")
media = importlib.util.module_from_spec(spec)
spec.loader.exec_module(media)


class VoiceInputTest(unittest.TestCase):
    def test_missing_or_empty_model_is_not_an_empty_transcript(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict("os.environ", PA_SHARED_DIR=tmp):
            models = Path(tmp) / "models"
            models.mkdir()
            with self.assertRaisesRegex(FileNotFoundError, "missing SenseVoice"):
                media.recognize_voice("unused.wav")
            (models / "tokens.txt").write_text("tokens", encoding="utf-8")
            (models / "model.int8.onnx").touch()
            with self.assertRaisesRegex(FileNotFoundError, "missing SenseVoice"):
                media.recognize_voice("unused.wav")

    @unittest.skipIf(np is None, "Use the local media runtime for signal processing tests")
    def test_silence_noise_and_too_short_audio(self):
        self.assertEqual(media._trim_and_normalize(np.zeros(16000)).size, 0)
        self.assertTrue(media._only_broadband_noise(np.zeros(16000)))
        self.assertTrue(media._only_broadband_noise(np.ones(500)))
        rng = np.random.default_rng(413)
        for level in (0.005, 0.1):
            hiss = rng.uniform(-level, level, 32000).astype(np.float32)
            self.assertTrue(media._only_broadband_noise(media._trim_and_normalize(hiss)))

    @unittest.skipIf(np is None, "Use the local media runtime for signal processing tests")
    def test_quiet_tonal_segment_survives_noise_and_padding(self):
        audio = np.random.default_rng(118).normal(0, 0.002, 32000).astype(np.float32)
        audio[8000:16000] += 0.008 * np.sin(2 * np.pi * 180 * np.arange(8000) / 16000)
        self.assertFalse(media._only_broadband_noise(media._trim_and_normalize(audio)))

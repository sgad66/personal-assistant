"""Regression checks for the installer file boundary, with synthetic inputs only."""
import base64
import hashlib
import importlib.util
from importlib.metadata import FileHash, PackagePath
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

script = Path(__file__).resolve().parents[2] / "scripts" / "installer" / "stage-media.py"
spec = importlib.util.spec_from_file_location("stage_media", script)
stage = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stage)


class InstallerFiles(unittest.TestCase):
    def test_wrong_size_or_checksum_never_leaves_a_file_in_the_installer(self):
        with TemporaryDirectory() as tmp:
            source, dest = Path(tmp) / "source", Path(tmp) / "dest"
            source.write_bytes(b"model")
            for size, digest in ((4, None), (5, hashlib.sha256(b"other").digest())):
                with self.assertRaises(ValueError):
                    stage.copy_checked(source, dest, size, digest)
                self.assertFalse(dest.exists())
            stage.copy_checked(source, dest, 5, hashlib.sha256(b"model").digest())
            self.assertEqual(dest.read_bytes(), b"model")

    def test_wheel_ignores_local_files_startup_hooks_and_paths_outside_packages(self):
        with TemporaryDirectory() as tmp:
            wheels = Path(tmp).resolve() / "source"
            offline = Path(tmp).resolve() / "offline"
            wheels.mkdir()
            (wheels / "unlisted.json").write_text("synthetic", encoding="utf-8")
            paths = [PackagePath(name) for name in (
                "../data.json", "custom.pth", "x/__pycache__/main.pyc",
                "x/tests/demo.py", "x.dist-info/direct_url.json", "helper.cmd",
                "x/library.py", "imageio_ffmpeg/binaries/ffmpeg-win-x86_64-fixture.exe",
            )]
            for item in paths[-2:]:
                content = item.name.encode()
                (wheels / item).parent.mkdir(parents=True, exist_ok=True)
                (wheels / item).write_bytes(content)
                item.size = len(content)
                checksum = base64.urlsafe_b64encode(hashlib.sha256(content).digest()).decode()
                item.hash = FileHash("sha256=" + checksum.rstrip("="))
            dist = SimpleNamespace(files=paths, version="fixture")
            with patch.object(stage, "WHEELS", wheels), patch.object(stage, "distribution", return_value=dist):
                self.assertEqual(stage.stage_wheel("fixture", offline), "fixture")
            outputs = {path.relative_to(offline).as_posix() for path in offline.rglob("*") if path.is_file()}
            self.assertEqual(outputs, {".media-env/Lib/site-packages/x/library.py", "ffmpeg.exe"})


if __name__ == "__main__":
    unittest.main()

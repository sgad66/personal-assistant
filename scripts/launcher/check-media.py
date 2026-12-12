"""Offline health check shared by the launcher and the repair script."""
import importlib
import importlib.metadata as metadata
import json
from pathlib import Path
import sys


def inspect_packages(packages):
    missing, broken = [], []
    try:
        from packaging.specifiers import SpecifierSet
    except ImportError:
        try:
            from pip._vendor.packaging.specifiers import SpecifierSet
        except ImportError:
            return ["packaging"], []

    for name, (module, bounds) in packages.items():
        try:
            version = metadata.version(name)
            if not version or not SpecifierSet(bounds).contains(version):
                missing.append(name + bounds)
                continue
        except (metadata.PackageNotFoundError, ValueError):
            missing.append(name + bounds)
            continue
        try:
            lib = importlib.import_module(module)
            if name == "imageio-ffmpeg":
                lib.get_ffmpeg_exe()
            if name == "sherpa-onnx":
                getattr(lib.OfflineRecognizer, "from_sense_voice")
            if name == "rapidocr-onnxruntime":
                getattr(lib, "RapidOCR")
                models = Path(lib.__file__).parent / "models"
                if len([f for f in models.glob("*.onnx") if f.stat().st_size > 0]) < 3:
                    raise ValueError("incomplete OCR models")
            if name == "pypdf":
                getattr(lib, "PdfReader")
        except Exception as error:
            # A missing dependency is repaired by pip's resolver. Reinstall only
            # damaged distributions that pip would otherwise mark satisfied.
            if isinstance(error, ModuleNotFoundError) and error.name != module.split(".")[0]:
                missing.append(name + bounds)
            else:
                broken.append(name + "==" + version)
    return missing, broken


spec = json.loads(Path(__file__).with_name("media-spec.json").read_text(encoding="utf-8"))
if sys.version.split()[0].rsplit(".", 1)[0] != spec["python"] or sys.maxsize <= 2**32:
    sys.exit(2)
missing, broken = inspect_packages(spec["packages"])
print(json.dumps({"missing": missing, "broken": broken}))

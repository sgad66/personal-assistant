"""Stage a standalone Windows runtime from known files only, then test the staged copy."""
import base64
import hashlib
from importlib.metadata import distribution
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys


LAUNCHER = Path(__file__).resolve().parents[1] / "launcher"
SPEC = json.loads((LAUNCHER / "media-spec.json").read_text(encoding="utf-8"))
RUNTIME = Path(sys.executable).parent
WHEELS = RUNTIME / "Lib" / "site-packages"
PYTHON_FILES = """
python.exe python3.dll python311.dll python311.zip LICENSE.txt
libcrypto-3.dll libffi-8.dll libssl-3.dll sqlite3.dll
_asyncio.pyd _bz2.pyd _ctypes.pyd _decimal.pyd _elementtree.pyd _hashlib.pyd
_lzma.pyd _multiprocessing.pyd _overlapped.pyd _queue.pyd _socket.pyd
_sqlite3.pyd _ssl.pyd _uuid.pyd _zoneinfo.pyd pyexpat.pyd select.pyd
unicodedata.pyd winsound.pyd
""".split()
DEPENDENCIES = (
    "colorama", "flatbuffers", "packaging", "protobuf", "pyclipper",
    "pyyaml", "shapely", "sherpa-onnx-core", "six", "tqdm",
)
CRT_FILES = ("msvcp140.dll", "msvcp140_1.dll", "vcruntime140.dll", "vcruntime140_1.dll")


def copy_checked(source, dest, size=None, digest=None):
    if source.resolve(strict=True) != source.absolute() or not source.is_file():
        raise ValueError(f"Refusing a linked or non-file input: {source.name}")
    if size is not None and source.stat().st_size != size:
        raise ValueError(f"Unexpected size: {source.name}")
    if digest:
        with source.open("rb") as file:
            if hashlib.file_digest(file, "sha256").digest() != digest:
                raise ValueError(f"SHA-256 mismatch: {source.name}")
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, dest)


def runtime_libraries():
    override = os.environ.get("PA_VC_CRT")
    if override:
        return Path(override)
    studio = Path(os.environ["ProgramFiles"]) / "Microsoft Visual Studio"
    folders = studio.glob("*/*/VC/Redist/MSVC/14.*/x64/Microsoft.VC*.CRT")
    for folder in sorted(folders, reverse=True):
        if all((folder / name).is_file() for name in CRT_FILES):
            return folder
    raise RuntimeError("请将 PA_VC_CRT 指向 Visual Studio 的 x64 可再发行 CRT 目录。")


def stage_wheel(name, offline):
    dist = distribution(name)
    if not dist.files:
        raise ValueError(f"{name} has no file manifest")
    for item in dist.files:
        if item.is_absolute() or ".." in item.parts or item.suffix in {".pyc", ".pyo", ".pth"}:
            continue
        if {"__pycache__", "tests", "test", "samples", "examples"}.intersection(item.parts):
            continue
        if item.name in {"RECORD", "direct_url.json", "INSTALLER", "REQUESTED"}:
            continue
        if item.name.startswith("opencv_videoio_ffmpeg") and item.suffix == ".dll":
            continue  # Image-only OpenCV. Audio uses the separate FFmpeg binary.
        dest = offline / ".media-env" / "Lib" / "site-packages" / item
        if item.match("imageio_ffmpeg/binaries/ffmpeg-win-x86_64-*.exe"):
            dest = offline / "ffmpeg.exe"
        elif item.suffix.lower() in {".exe", ".cmd", ".bat", ".ps1", ".vbs"}:
            continue
        if not item.hash or item.hash.mode != "sha256" or item.size is None:
            raise ValueError(f"Missing wheel hash: {item}")
        copy_checked(WHEELS / item, dest, item.size, base64.urlsafe_b64decode(item.hash.value + "=="))
    return dist.version


def verify(offline):
    env = {**os.environ, "PATH": str(Path(os.environ["SystemRoot"]) / "System32"),
           "IMAGEIO_FFMPEG_EXE": str(offline / "ffmpeg.exe")}
    opts = dict(cwd=offline, env=env, timeout=60, creationflags=subprocess.CREATE_NO_WINDOW)
    subprocess.run([offline / "ffmpeg.exe", "-version"], check=True, stdout=subprocess.DEVNULL, **opts)
    command = [offline / ".media-env" / "python.exe", "-I", "-B", "-X", "utf8", LAUNCHER / "check-media.py"]
    result = json.loads(subprocess.check_output(command, **opts))
    if result != {"missing": [], "broken": []}:
        raise RuntimeError(f"Offline runtime check failed: {result}")


def stage(offline):
    if sys.platform != "win32" or sys.maxsize <= 2**32 or sys.version_info[:2] != (3, 11):
        raise RuntimeError("The Windows installer requires embedded Python 3.11 x64")
    target = offline / ".media-env"
    target.mkdir(parents=True, exist_ok=False)
    for name in PYTHON_FILES:
        copy_checked(RUNTIME / name, target / name)
    (target / "python311._pth").write_text("python311.zip\n.\nLib\\site-packages\n", encoding="ascii")
    crt = runtime_libraries()
    for name in CRT_FILES:
        copy_checked(crt / name, target / name)
    versions = {name: stage_wheel(name, offline) for name in (*SPEC["packages"], *DEPENDENCIES)}
    for model in SPEC["models"]:
        name = model["name"]
        copy_checked(RUNTIME.parent / "models" / name, offline / "models" / name,
                     model["size"], bytes.fromhex(model["sha256"]))
    verify(offline)
    (offline / "versions.json").write_text(json.dumps(versions, indent=2) + "\n", encoding="utf-8")
    print(f"Offline runtime verified: {len(versions)} packages and {len(SPEC['models'])} speech model files.")


if __name__ == "__main__":
    stage(Path(sys.argv[1]).resolve())

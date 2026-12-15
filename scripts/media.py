import os
import json
import sys
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OFFLINE = ROOT / "offline"
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)

_NUMERIC_OCR = str.maketrans("OolI", "0011")
_TIME_OCR_RE = re.compile(
    r"(?<![a-zA-Z\d])(?:[\dOolI]{1,2}\s*[:：]\s*[\dOolI]{2}(?![a-zA-Z\d])"
    r"|[\dOolI]{1,4}(?=\s*[年月日号点时分]))"
)
_CLOCK = re.compile(r"\d{1,2}\s*[:：]\s*\d{2}|\d{1,2}\s*[点时]")
_ROW_LABEL = re.compile(
    r"^(?:(?:会议|课程|活动|考试|开始|结束|截止|提交)?(?:主题|名称|时间|日期|地点|地址)|"
    r"标题|事项|教室|备注|要求|会议号)\s*[:：]?$"
)


def _clean_ocr_line(text: str) -> str:
    text = text.strip()
    if not text:
        return ""
    # Confusables are common in clocks. Leave titles, links and room codes intact.
    text = _TIME_OCR_RE.sub(
        lambda m: m[0].translate(_NUMERIC_OCR) if any(c.isdigit() for c in m[0]) else m[0], text
    )
    return re.sub(r"\s{2,}", " ", text)


def _ocr_score(items) -> float:
    if not items:
        return 0.0
    total = 0.0
    for box, text, conf in items:
        clean = str(text or "").strip()
        if not clean:
            continue
        score = float(conf) if conf is not None else 0.7
        if score < 0.45 and len(clean) > 1:
            continue
        total += len(clean) * score
    return total


def _reconstruct_ocr_lines(items) -> str:
    entries = []
    for box, text, conf in items or []:
        clean = _clean_ocr_line(str(text or ""))
        if not clean:
            continue
        score = float(conf) if conf is not None else 0.7
        if score < 0.45 and len(clean) > 1:
            continue
        xs = [float(pt[0]) for pt in box]
        ys = [float(pt[1]) for pt in box]
        x1, x2 = min(xs), max(xs)
        y1, y2 = min(ys), max(ys)
        entries.append((x1, x2, (y1 + y2) * 0.5, max(8.0, y2 - y1), clean))

    if not entries:
        return ""

    entries.sort(key=lambda item: (item[2], item[0]))
    rows = []
    for item in entries:
        x1, x2, cy, height, clean = item
        placed = False
        for row in reversed(rows[-3:]):
            avg_cy = sum(it[2] for it in row) / len(row)
            avg_h = sum(it[3] for it in row) / len(row)
            if abs(cy - avg_cy) <= max(height, avg_h) * 0.55:
                row.append(item)
                placed = True
                break
        if not placed:
            rows.append([item])

    lines = []
    for row in rows:
        row.sort(key=lambda it: it[0])
        # Keep a timetable row or a label/value pair together even when cells
        # have large gutters. Unrelated columns still break at a wide gap.
        cells = [it[4] for it in row]
        structured = _ROW_LABEL.fullmatch(cells[0]) or _CLOCK.search(" ".join(cells))
        words = []
        right = None
        for x1, x2, _, height, text in row:
            if right is not None and not structured and x1 - right > max(45, height * 3.5):
                lines.append(" ".join(words))
                words = []
            words.append(text)
            right = x2
        lines.append(" ".join(words))
    return "\n".join(lines)


def _ocr_tiles(path: str):
    from PIL import Image, ImageOps

    with Image.open(path) as image:
        img = ImageOps.exif_transpose(image)
        if img.mode in ("RGBA", "LA") or "transparency" in img.info:
            rgba = img.convert("RGBA")
            img = Image.new("RGB", rgba.size, "white")
            img.paste(rgba, mask=rgba.getchannel("A"))
        else:
            img = img.convert("RGB")

    w, h = img.size
    short, long = min(w, h), max(w, h)
    tiled = long > 2200 and long / short > 2.2
    scale = min(1, 1400 / short) if tiled else min(2200 / long, 1200 / short if short < 900 else 1)
    if scale < 1 or scale > 1.05:
        size = (max(1, round(w * scale)), max(1, round(h * scale)))
        img = img.resize(size, Image.Resampling.LANCZOS)

    w, h = img.size
    if not tiled:
        yield img, 0, 0
        return

    vertical = h >= w
    length = max(w, h)
    tile_size = min(1600, max(960, min(w, h)))
    for start in range(0, length, tile_size - 144):
        end = min(length, start + tile_size)
        box = (0, start, w, end) if vertical else (start, 0, end, h)
        yield img.crop(box), box[0], box[1]
        if end == length:
            break


def _prepare_ocr_variants(img):
    import cv2
    import numpy as np

    rgb = np.asarray(img)
    bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    mean_luma = float(np.mean(gray))

    variants = [bgr]
    if mean_luma < 95.0:
        inv_gray = cv2.bitwise_not(gray)
        clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
        enhanced = clahe.apply(inv_gray)
        variants.append(cv2.cvtColor(enhanced, cv2.COLOR_GRAY2BGR))
    elif float(np.std(gray)) < 42.0:
        clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        enhanced = clahe.apply(gray)
        variants.append(cv2.cvtColor(enhanced, cv2.COLOR_GRAY2BGR))
    return variants


def recognize_image(path, with_layout=False):
    from rapidocr_onnxruntime import RapidOCR

    ocr = RapidOCR(intra_op_num_threads=2, inter_op_num_threads=2)
    merged = []
    width, height = 1, 1
    for tile, offset_x, offset_y in _ocr_tiles(path):
        width = max(width, tile.width + offset_x)
        height = max(height, tile.height + offset_y)
        results = [ocr(img)[0] or [] for img in _prepare_ocr_variants(tile)]
        previous = len(merged)
        for box, text, confidence in max(results, key=_ocr_score):
            shifted = [[x + offset_x, y + offset_y] for x, y in box]
            candidate = (shifted, text, confidence)
            duplicate = next((i for i in range(previous - 1, -1, -1)
                              if _overlapping_box(shifted, merged[i][0])), None)
            if duplicate is None:
                merged.append(candidate)
            elif _ocr_score([candidate]) > _ocr_score([merged[duplicate]]):
                merged[duplicate] = candidate
    text = _reconstruct_ocr_lines(merged)
    if not with_layout:
        return text
    regions = []
    for box, word, score in merged[:500]:
        word = _clean_ocr_line(word)
        if not word or word not in text:
            continue
        xs = [max(0, min(1, float(x) / width)) for x, _ in box]
        ys = [max(0, min(1, float(y) / height)) for _, y in box]
        regions.append(dict(text=word, left=min(xs), top=min(ys), right=max(xs), bottom=max(ys)))
    return json.dumps(dict(text=text, regions=regions), ensure_ascii=False)


def _overlapping_box(a, b):
    def bounds(box):
        x, y = zip(*box)
        return min(x), min(y), max(x), max(y)

    ax, ay, ar, ab = bounds(a)
    bx, by, br, bb = bounds(b)
    width = max(0, min(ar, br) - max(ax, bx))
    height = max(0, min(ab, bb) - max(ay, by))
    smaller = min((ar - ax) * (ab - ay), (br - bx) * (bb - by))
    return smaller > 0 and width * height / smaller >= 0.65


def _decode_audio_pcm(path: str):
    import numpy as np
    from imageio_ffmpeg import get_ffmpeg_exe

    ffmpeg = str(OFFLINE / "ffmpeg.exe") if OFFLINE.is_dir() else get_ffmpeg_exe()
    filtered_cmd = [
        ffmpeg, "-nostdin", "-v", "error", "-protocol_whitelist", "file,pipe",
        "-i", path, "-t", "300",
        "-af", "highpass=f=80,lowpass=f=7600,dynaudnorm=f=150:g=15:p=0.9",
        "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1",
    ]
    try:
        audio = subprocess.run(filtered_cmd, stdout=subprocess.PIPE, check=True, timeout=30, creationflags=NO_WINDOW)
        return np.frombuffer(audio.stdout, dtype="<f4").copy()
    except Exception:
        raw_cmd = [
            ffmpeg, "-nostdin", "-v", "error", "-protocol_whitelist", "file,pipe",
            "-i", path, "-t", "300", "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1",
        ]
        audio = subprocess.run(raw_cmd, stdout=subprocess.PIPE, check=True, timeout=30, creationflags=NO_WINDOW)
        return np.frombuffer(audio.stdout, dtype="<f4").copy()


def _trim_and_normalize(samples, sr: int = 16000):
    import numpy as np

    if samples.size == 0:
        return samples
    peak = float(np.max(np.abs(samples)))
    if peak < 1e-4:
        return np.zeros(0, dtype=np.float32)

    if peak < 0.25:
        gain = min(12.0, 0.7 / peak)
        samples = samples * gain
        peak = float(np.max(np.abs(samples)))

    threshold = max(0.008, peak * 0.03)
    active = np.where(np.abs(samples) >= threshold)[0]
    if active.size == 0:
        return np.zeros(0, dtype=np.float32)

    pad = int(0.25 * sr)
    start = max(0, int(active[0]) - pad)
    end = min(samples.size, int(active[-1]) + pad)
    return samples[start:end]


def _split_long_audio(samples, sr: int = 16000):
    import numpy as np

    max_chunk = 25 * sr
    min_chunk = 16 * sr
    overlap = int(0.25 * sr)
    if samples.size <= max_chunk:
        return [samples]

    chunks = []
    pos = 0
    total = samples.size
    win = int(0.1 * sr)
    while pos < total:
        if total - pos <= max_chunk:
            chunks.append(samples[pos:])
            break
        search_start = pos + min_chunk
        search_end = min(total, pos + max_chunk)
        best_cut = search_end
        best_energy = float("inf")
        for cur in range(search_start, search_end - win, win):
            energy = float(np.mean(np.abs(samples[cur:cur + win])))
            if energy < best_energy:
                best_energy = energy
                best_cut = cur + win // 2
        chunks.append(samples[pos:best_cut])
        pos = max(pos + min_chunk, best_cut - overlap)
    return chunks


def _clean_asr_text(raw: str) -> str:
    text = re.sub(r"<\|[^|]+\|>", "", raw).strip()
    text = re.sub(r"(?<=[\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])", "", text)
    return re.sub(r"\s{2,}", " ", text).strip()


def _only_broadband_noise(samples) -> bool:
    """Reject uniform hiss without using volume as a proxy for speech."""
    import numpy as np

    # 25 ms frames at 16 kHz. Normalization can amplify even quiet room noise.
    # Only skip the chunk if no appreciable frames have spectral structure.
    count = samples.size // 400
    if count < 4:
        return True
    frames = samples[:count * 400].reshape(count, 400)
    rms = np.sqrt(np.mean(frames ** 2, axis=1))
    active = frames[rms > max(0.0001, float(np.max(rms)) * 0.02)]
    if not len(active):
        return True
    power = np.abs(np.fft.rfft(active * np.hanning(400), axis=1))[:, 1:] ** 2 + 1e-18
    # White noise is typically near 0.5. Use power so even soft voiced
    # harmonics embedded in a broadband background can keep the recording.
    flatness = np.exp(np.mean(np.log(power), axis=1)) / np.mean(power, axis=1)
    return not np.any(flatness < 0.30)


def _decode_chunks(sherpa_onnx, model_dir: Path, chunks, language: str) -> str:
    recognizer = sherpa_onnx.OfflineRecognizer.from_sense_voice(
        model=str(model_dir / "model.int8.onnx"),
        tokens=str(model_dir / "tokens.txt"),
        language=language,
        use_itn=True,
        num_threads=2,
    )
    parts = []
    for chunk in chunks:
        stream = recognizer.create_stream()
        stream.accept_waveform(16000, chunk)
        recognizer.decode_stream(stream)
        cleaned = _clean_asr_text(stream.result.text)
        if cleaned:
            parts.append(cleaned)
    return " ".join(parts).strip()


def recognize_voice(path):
    model = (OFFLINE if OFFLINE.is_dir() else Path(os.environ.get("PA_SHARED_DIR") or ROOT)) / "models"
    for name in ("model.int8.onnx", "tokens.txt"):
        file = model / name
        if not file.is_file() or not file.stat().st_size:
            raise FileNotFoundError("missing SenseVoice resources")

    import sherpa_onnx
    samples = _decode_audio_pcm(path)
    samples = _trim_and_normalize(samples, 16000)
    if samples.size == 0:
        return ""

    chunks = [chunk for chunk in _split_long_audio(samples) if not _only_broadband_noise(chunk)]
    if not chunks:
        return ""
    text = _decode_chunks(sherpa_onnx, model, chunks, "auto")
    if not text or (len(samples) <= 12 * 16000 and not re.search(r"[\u4e00-\u9fffA-Za-z0-9]", text)):
        zh_text = _decode_chunks(sherpa_onnx, model, chunks, "zh")
        if zh_text:
            text = zh_text
    return text if any(ch.isalnum() for ch in text) else ""


def document_text(kind):
    from io import BytesIO
    source = BytesIO(sys.stdin.buffer.read())
    if kind == "pdf":
        from pypdf import PdfReader
        lines = (page.extract_text() or "" for page in PdfReader(source).pages)
    else:
        from xml.etree import ElementTree
        from zipfile import ZipFile
        ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
        with ZipFile(source) as archive:
            if archive.getinfo("word/document.xml").file_size > 32 * 1024 * 1024:
                raise ValueError("Document too large")
            root = ElementTree.fromstring(archive.read("word/document.xml"))
        def paragraph(node):
            tokens = {ns + "tab": " ", ns + "br": "\n", ns + "cr": "\n"}
            return "".join((part.text or "") if part.tag == ns + "t" else tokens.get(part.tag, "")
                           for part in node.iter())

        def body_lines(node):
            if node.tag == ns + "p":
                yield paragraph(node)
            elif node.tag == ns + "tr":
                cells = [" ".join(paragraph(p) for p in cell.iter(ns + "p"))
                         for cell in node.findall(ns + "tc")]
                yield " ".join(cells)
            else:
                for child in node:
                    yield from body_lines(child)

        lines = body_lines(root)
    chunks = []
    total = 0
    for line in lines:
        chunks.append(line[:32001])
        total += len(line) + 1
        if total >= 32001:
            break
    return "\n".join(chunks)[:32001]


if __name__ == "__main__" and sys.argv[1] == "lens":
    from PIL import ImageGrab
    bounds = tuple(map(int, sys.argv[2:6]))
    patch = ImageGrab.grab(bbox=bounds, all_screens=True)
    patch.save(sys.stdout.buffer, format="PNG", compress_level=1)
elif __name__ == "__main__" and sys.argv[1] in ("pdf", "docx"):
    print(document_text(sys.argv[1]))
elif __name__ == "__main__" and sys.argv[1] == "vision":
    print(recognize_image(sys.argv[2], "--layout" in sys.argv[3:]))
elif __name__ == "__main__":
    print(recognize_voice(sys.argv[2]))

"""Stage the image's default voices before starting the speech service."""
import json
from http.client import HTTPException
import socket
import subprocess
import tempfile
import time
from pathlib import Path

from piper.download import ensure_voice_exists, get_file_hash, get_voices

root = Path("/app/voices")
names = ("en_GB-northern_english_male-medium", "en_US-libritts_r-medium")
socket.setdefaulttimeout(45)

# Handle a partial XTTS download on container restarts as well as Pod recreation.
tts = root / "tts"
model = tts / "tts_models--multilingual--multi-dataset--xtts"
if tts.is_symlink() or model.is_symlink():
    raise SystemExit("Refusing a linked XTTS cache path")
if model.is_dir():
    entries = list(model.iterdir())
    partial = tts / ".xtts-interrupted"
    if not entries:
        model.rmdir()
    elif (entries == [model / "model.pth"] and not entries[0].is_symlink()
          and entries[0].is_file()):
        if partial.is_symlink() or partial.exists():
            print("Previous incomplete XTTS download already saved. Check the voice cache before retrying.")
        else:
            model.rename(partial)
            print("Saved incomplete XTTS download in voices/tts/.xtts-interrupted")


def piper(stage):
    index = root / "voices.json"
    try:
        voices = json.loads(index.read_bytes()) if index.is_file() else {}
    except ValueError:
        voices = {}
    if not isinstance(voices, dict) or not all(name in voices for name in names):
        voices = get_voices(stage, update_voices=True)
    for name in names:
        if not isinstance(voices.get(name), dict) or not voices[name].get("files"):
            raise ValueError("Invalid Piper metadata")
        files = voices[name]["files"]
        for suffix in (".onnx", ".onnx.json"):
            filename = name + suffix
            if not any(Path(k).name == filename for k in files):
                raise ValueError("Incomplete Piper voice list")
    if (stage / "voices.json").exists():
        (stage / "voices.json").replace(index)
    # A later timeout should not discard an already verified voice.
    for name in names:
        ensure_voice_exists(name, [root], stage, voices)
        for key, spec in voices[name]["files"].items():
            path = stage / Path(key).name
            if path.exists() and get_file_hash(path) != spec["md5_digest"]:
                raise ValueError("Incomplete Piper download")
        for path in stage.iterdir():
            path.replace(root / path.name)


def samples(stage):
    for voice in ("alloy", "echo", "fable", "onyx", "nova", "shimmer"):
        target = root / (voice + ".wav")
        if target.is_file() and target.stat().st_size > 44:
            continue
        sample = stage / "sample.wav"
        subprocess.run(["curl", "-fsSL", "--max-time", "60", "-o", str(sample),
                        f"https://cdn.openai.com/API/docs/audio/{voice}.wav"], check=True)
        temp = stage / target.name
        subprocess.run(["ffmpeg", "-loglevel", "error", "-xerror", "-i", str(sample),
                        "-ar", "22050", "-ac", "1", str(temp)], check=True)
        if temp.stat().st_size <= 44:
            raise ValueError("Empty voice sample")
        temp.replace(target)


for attempt in range(1, 7):
    try:
        with tempfile.TemporaryDirectory(dir=root) as directory:
            piper(Path(directory))
            samples(Path(directory))
        break
    except (OSError, ValueError, KeyError, HTTPException, subprocess.CalledProcessError) as exc:
        print(f"Voice setup attempt {attempt} failed ({type(exc).__name__})", flush=True)
        if attempt == 6:
            raise
        time.sleep(5 * attempt)

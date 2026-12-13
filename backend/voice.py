"""Optional speech on the same laptop as FastAPI. No extra listening port."""

import hashlib
import io
import wave
from pathlib import Path
from threading import Lock

import httpx
import numpy as np
from piper_tts import PiperVoice
from pywhispercpp.model import Model

PIPER = "https://huggingface.co/rhasspy/piper-voices/resolve/main/pl/pl_PL/gosia/medium/pl_PL-gosia-medium.onnx"
FILES = {
    "gosia.onnx": (
        PIPER,
        "d322ded1f1daffeab41bbacd43d6f62ac83a4a5d4d63a297aa39f345f506b358",
    ),
    "gosia.onnx.json": (
        PIPER + ".json",
        "f0cc2f4f53d60274a79bf6ec9d8d17c02e188ae3c7cc170f6d308a97526c351b",
    ),
    "small.bin": (
        "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin",
        "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb",
    ),
}


def download(folder: Path):
    folder.mkdir(exist_ok=True, parents=True)
    for name, (url, checksum) in FILES.items():
        dest = folder / name
        if dest.exists():
            with dest.open("rb") as f:
                if hashlib.file_digest(f, "sha256").hexdigest() == checksum:
                    continue
        partial = folder / (name + ".part")
        print("Pobieram model mowy", name, flush=True)
        digest = hashlib.sha256()
        with httpx.stream("GET", url, timeout=120, follow_redirects=True) as response:
            response.raise_for_status()
            with partial.open("wb") as f:
                for block in response.iter_bytes():
                    digest.update(block)
                    f.write(block)
        if digest.hexdigest() != checksum:
            raise RuntimeError(f"Błędna suma kontrolna {name}")
        partial.replace(dest)


class LocalVoice:
    def __init__(self, folder: Path):
        download(folder)
        self.speech = PiperVoice.load(folder / "gosia.onnx")
        self.model = Model(
            str(folder / "small.bin"),
            n_threads=4,
            language="pl",
            print_progress=False,
            print_realtime=False,
            print_timestamps=False,
            redirect_whispercpp_logs_to=None,
        )
        self.recognition = Lock()
        self.voice = Lock()
        self.rate = str(self.speech.config.sample_rate)

    def synthesize(self, text: str):
        with self.voice:
            return b"".join(
                chunk.audio_int16_bytes for chunk in self.speech.synthesize(text)
            )

    def transcribe(self, data: bytes):
        with wave.open(io.BytesIO(data), "rb") as wav:
            values = (
                np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").astype(
                    "float32"
                )
                / 32768
            )
            rate = wav.getframerate()
        if not len(values) or np.max(np.abs(values)) < 0.005:
            return ""
        audio = np.interp(
            np.arange(0, len(values), rate / 16000), np.arange(len(values)), values
        ).astype("float32")
        with self.recognition:
            segments = self.model.transcribe(
                audio,
                language="pl",
                temperature=0.0,
                no_context=True,
                initial_prompt="Reprezentacja Polski. Koszulka, bluza, szalik, złotych.",
            )
            return " ".join(s.text.strip() for s in segments)

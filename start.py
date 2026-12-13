"""Cross-platform local launcher. Download dependencies only during setup."""

import hashlib
import os
import shutil
import subprocess
import sys
import venv
from pathlib import Path

root = Path(__file__).resolve().parent
os.chdir(root)
if sys.version_info < (3, 11):  # noqa: UP036
    sys.exit("Wymagany Python 3.11 lub nowszy.")
folder = root / ".venv"
python = folder / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
marker = folder / "onme-requirements"
version = hashlib.sha256(Path("requirements.txt").read_bytes()).hexdigest()
if not python.exists():
    venv.create(folder, with_pip=True)
if not marker.exists() or marker.read_text() != version:
    subprocess.run(
        [python, "-m", "pip", "install", "-r", "requirements.txt"], check=True
    )
    marker.write_text(version)
if "--local-voice" in sys.argv:
    extra = folder / "onme-voice"
    version = hashlib.sha256(Path("requirements-voice.txt").read_bytes()).hexdigest()
    if not extra.exists() or extra.read_text() != version:
        subprocess.run(
            [python, "-m", "pip", "install", "-r", "requirements-voice.txt"], check=True
        )
        extra.write_text(version)
    os.environ["ONME_LOCAL_VOICE"] = "1"
if not Path("dist/index.html").exists():
    npm = shutil.which("npm")
    if not npm:
        sys.exit(
            "Do kompilacji źródeł potrzebny jest Node.js z npm."
        )
    subprocess.run([npm, "ci"], check=True)
    subprocess.run([npm, "run", "build"], check=True)
os.execv(str(python), [str(python), "run.py"])

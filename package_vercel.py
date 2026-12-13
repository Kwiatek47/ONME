"""Assemble the Vercel deployment from a fresh Vite build and the serverless API."""

import shutil
from pathlib import Path

root = Path(__file__).resolve().parent
target = root / "deploy"
template = root / "vercel"


def main():
    if not (root / "dist/index.html").is_file():
        raise SystemExit("Run npm run build first.")
    if target.exists():
        raise SystemExit("Move the existing deploy directory before packaging again.")
    target.mkdir()
    # Keep local settings, certificates, sessions and packaging tools out of the API.
    for name in (
        ".python-version", ".vercelignore", "requirements.txt", "vercel.json",
        "api/index.py", "api/_backend/__init__.py", "api/_backend/app.py",
        "api/_backend/config.py", "api/_backend/photo_store.py", "api/_backend/shop.py",
    ):
        dest = target / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(template / name, dest)
    for name in ("eleven.py", "photos.py", "products.json", "stylist.py"):
        shutil.copyfile(root / "backend" / name, target / "api/_backend" / name)
    shutil.copytree(root / "dist", target / "public")
    print("Vercel package ready in deploy/")


if __name__ == "__main__":
    main()

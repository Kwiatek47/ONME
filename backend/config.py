import ipaddress
import json
import os
import secrets
import socket
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import dotenv_values

root = Path(__file__).resolve().parents[1]
env = {
    **dotenv_values(root / ".env.example"),
    **dotenv_values(root / ".env"),
    **os.environ,
}
products = json.loads((root / "backend/products.json").read_text(encoding="utf-8"))
catalog = {p["id"]: p for p in products}
data = Path(env.get("DATA_DIR", root / "data"))
data.mkdir(exist_ok=True, parents=True)
admin_pin = env["ADMIN_PIN"] or secrets.token_hex(4)
https = env["KIOSK_HTTPS"].lower() == "true"
port = int(env["APP_PORT"])


def service(key):
    host, number = env[key + "_HOST"], env[key + "_PORT"]
    return f"http://{host}:{number}" if host and number else ""


ollama = (env["LLM_BASE_URL"] or service("MODEL")).rstrip("/")
stt, tts, sensor = map(service, ["STT", "TTS", "SENSOR"])
headers = (
    {"Authorization": "Bearer " + env["LLM_API_KEY"]} if env["LLM_API_KEY"] else {}
)


def lan_ip():
    if env["APP_HOST"] in ("localhost", "127.0.0.1", "::1"):
        return ""
    if env["APP_HOST"] not in ("0.0.0.0", "::", ""):
        return env["APP_HOST"]
    if not (env["SENSOR_HOST"] or env["MODEL_HOST"]):
        return ""
    try:
        # Select the interface used to reach the stand. UDP connect sends no data.
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(
                (
                    env["SENSOR_HOST"] or env["MODEL_HOST"],
                    int(env["SENSOR_PORT"] or port),
                )
            )
            return sock.getsockname()[0]
    except OSError:
        return ""


def public_url():
    addr = lan_ip()
    url = env["PUBLIC_APP_URL"].strip().rstrip("/") or (
        f"{'https' if https else 'http'}://{addr}:{port}" if addr else ""
    )
    try:
        u = urlsplit(url)
        host = (u.hostname or "").rstrip(".")
        if (
            u.scheme not in ("https", "http")
            or (https and u.scheme != "https")
            or u.path
            or u.fragment
            or u.query
            or u.username
            or not host
            or u.port == 0
            or host == "localhost"
            or host.endswith(".localhost")
            or any(c.isspace() for c in url)
        ):
            return ""
        for info in socket.getaddrinfo(host, u.port, type=socket.SOCK_STREAM):
            ip = ipaddress.ip_address(info[4][0])
            ip = getattr(ip, "ipv4_mapped", None) or ip
            if (
                ip.is_loopback
                or ip.is_unspecified
                or ip.is_link_local
                or ip.is_multicast
            ):
                return ""
        return url
    except (ValueError, OSError, UnicodeError):
        return ""

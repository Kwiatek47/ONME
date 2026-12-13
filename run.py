import datetime as dt
import ipaddress
from urllib.parse import urlsplit

import uvicorn
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from backend import config as cfg


def certificate():
    cert, key = cfg.data / "cert.pem", cfg.data / "key.pem"
    hosts = {
        "localhost",
        "127.0.0.1",
        cfg.lan_ip(),
        urlsplit(cfg.public_url()).hostname,
    }
    names = []
    for host in sorted(filter(bool, hosts)):
        try:
            names.append(x509.IPAddress(ipaddress.ip_address(host)))
        except ValueError:
            names.append(x509.DNSName(host))
    san = x509.SubjectAlternativeName(names)
    now = dt.datetime.now(dt.UTC)
    if cert.exists() and key.exists():
        old = x509.load_pem_x509_certificate(cert.read_bytes())
        if (
            old.not_valid_after_utc > now
            and old.extensions.get_extension_for_class(type(san)).value == san
        ):
            return
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = x509.Name(
        [x509.NameAttribute(x509.NameOID.COMMON_NAME, "ONME local")]
    )
    signed = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(subject)
        .public_key(private.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - dt.timedelta(days=1))
        .not_valid_after(now + dt.timedelta(days=90))
        .add_extension(san, False)
        .sign(private, hashes.SHA256())
    )
    key.touch(mode=0o600, exist_ok=True)
    key.write_bytes(
        private.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
    )
    cert.write_bytes(signed.public_bytes(serialization.Encoding.PEM))


if __name__ == "__main__":
    tls = {}
    if cfg.https:
        certificate()
        tls = {
            "ssl_keyfile": str(cfg.data / "key.pem"),
            "ssl_certfile": str(cfg.data / "cert.pem"),
        }
    local = f"{'https' if cfg.https else 'http'}://{cfg.env['APP_HOST']}:{cfg.port}"
    print("Kiosk:", cfg.public_url() or local, flush=True)
    if not cfg.env["ADMIN_PIN"]:
        print("Temporary /admin PIN:", cfg.admin_pin, flush=True)
    uvicorn.run(
        "backend.app:app",
        host=cfg.env["APP_HOST"],
        port=cfg.port,
        access_log=False,
        **tls,
    )

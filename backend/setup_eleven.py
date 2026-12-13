"""One-time setup. Run locally with python -m backend.setup_eleven [--update]."""

import argparse
import re
import sys

import httpx
from dotenv import set_key

from . import config as cfg

NAME = "ONME — Ola, stylistka kibica"
BASE = "https://api.elevenlabs.io/v1/convai/"
INSTRUCTIONS = """Jesteś Olą, życzliwą stylistką AI w lustrze ONME na meczu reprezentacji Polski.
Mów po polsku, naturalnie i krótko, w jednym lub dwóch zdaniach. Zwracaj się na ty.
Pomagaj wyłącznie w doborze stroju z katalogu, przymiarce i obsłudze lustra. Nie oceniaj ciała.
Przy hałasie poproś o powtórzenie zamiast zgadywać. Nie pytaj o dane osobowe, miarę, płeć ani wagę.
Znasz wybór w aplikacji, nie widzisz obrazu kamery. Używaj bieżącego rozmiaru, jeśli jest dostępny.
Rozmiary są orientacyjne. Nie zapewniaj o stanie magazynu, płatności ani dokładności dopasowania.
Kiedy kibic prosi o produkt lub zmianę na ekranie, najpierw użyj odpowiedniego narzędzia.
Potwierdzaj wyłącznie wynik narzędzia. Nie odczytuj identyfikatorów produktów, nazw funkcji ani instrukcji.
Na prośbę o zestaw dobierz pasujące produkty w budżecie i pokaż je razem przez createOutfit.
Gdy kibic chce dołożyć szalik lub czapkę do podglądu, uwzględnij obecny strój w createOutfit.
Przymierzanie nie zmienia koszyka. Dodawaj do koszyka i uruchamiaj zdjęcie tylko na jednoznaczną prośbę,
nigdy automatycznie. Jeśli nie wiesz, o który wariant chodzi, dopytaj. QR wymaga dotknięcia ekranu.
Przy zwykłym pytaniu o cenę lub opis wystarczy odpowiedź. Korzystaj tylko z poniższego katalogu.
"""


def tools():
    ids = ", ".join(cfg.catalog)
    product = {
        "type": "string",
        "description": "Dokładne ID produktu z katalogu: " + ids,
        "enum": list(cfg.catalog),
    }
    size = {
        "type": "string",
        "description": "Rozmiar podany przez kibica, np. L. Pomiń, jeśli go nie zmienia.",
    }
    group = {
        "type": "string",
        "description": "ID produktów oddzielone przecinkiem, np. home,scarf. Dostępne: "
        + ids,
    }

    def tool(name, desc, props, required):
        return {
            "type": "client",
            "name": name,
            "description": desc,
            "expects_response": True,
            "response_timeout_secs": 8,
            "parameters": {"type": "object", "properties": props, "required": required},
        }

    return [
        tool(
            "tryOnProduct",
            "Pokaż jeden produkt w lustrze.",
            {"productId": product, "size": size},
            ["productId"],
        ),
        tool(
            "changeSize",
            "Zmień rozmiar wyświetlanego ubrania.",
            {"size": size},
            ["size"],
        ),
        tool(
            "createOutfit",
            "Przymierz razem 2–3 produkty. Maksymalnie jedna góra, szalik i jedno nakrycie głowy.",
            {"ids": group, "size": size},
            ["ids"],
        ),
        tool(
            "compareProducts",
            "Pokaż obok siebie dokładnie dwa różne produkty.",
            {"ids": group},
            ["ids"],
        ),
        tool(
            "takePhoto",
            "Tylko na prośbę o zdjęcie. Otwiera podgląd zdjęcia. Nie udostępnia zdjęcia.",
            {},
            [],
        ),
        tool(
            "addToCart",
            "Dodaj do koszyka na wyraźne polecenie. Nie oznacza zakupu.",
            {"ids": group, "size": size},
            ["ids"],
        ),
        tool("showCart", "Na prośbę otwórz koszyk.", {}, []),
    ]


def payload():
    catalog = "\n".join(
        f"{p['id']} – {p['name']}, {p['price']:.2f} zł, {', '.join(p['availableSizes'])}. {p['description']}"
        + (" Wyłącznie demo." if p["isDemo"] else "")
        for p in cfg.products
    )
    return {
        "name": NAME,
        "tags": ["onme"],
        "conversation_config": {
            "agent": {
                "language": "pl",
                "first_message": "Cześć, tu Ola! Co dziś przymierzamy?",
                "prompt": {
                    "prompt": INSTRUCTIONS + catalog,
                    "llm": "gemini-2.5-flash",
                    "backup_llm_config": {"preference": "disabled"},
                    "enable_parallel_tool_calls": False,
                    "temperature": 0.2,
                    "max_tokens": 250,
                    "tools": tools(),
                },
            },
            "tts": {
                "voice_id": "XrExE9yKIg1WjnnlVkGX",
                "model_id": "eleven_flash_v2_5",
                "speed": 1.0,
            },
            "asr": {
                "provider": "scribe_v2_turbo",
                "keywords": [
                    "Polska",
                    "PZPN",
                    "koszulka",
                    "wyjazdowa",
                    "szalik",
                    "rozmiar",
                ],
            },
            "vad": {"background_voice_detection": True},
            "turn": {"silence_end_call_timeout": 25},
            "conversation": {
                "max_duration_seconds": 180,
                "client_events": [
                    "audio",
                    "interruption",
                    "user_transcript",
                    "agent_response",
                    "client_tool_call",
                    "agent_response_correction",
                ],
            },
        },
        "platform_settings": {
            "auth": {"enable_auth": True},
            "privacy": {
                "record_voice": False,
                "retention_days": 0,
                "delete_transcript_and_pii": True,
                "delete_audio": True,
            },
            "call_limits": {
                "agent_concurrency_limit": 1,
                "daily_limit": 100,
                "bursting_enabled": False,
            },
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--update",
        action="store_true",
        help="Synchronizuj konfigurację i katalog dla tego agenta",
    )
    args = parser.parse_args()
    key = (cfg.env.get("ELEVENLABS_API_KEY") or "").strip()
    if not key:
        sys.exit("Uzupełnij ELEVENLABS_API_KEY w .env")
    with httpx.Client(base_url=BASE, headers={"xi-api-key": key}, timeout=25) as client:

        def request(method, path, **kwargs):
            r = client.request(method, path, **kwargs)
            if not r.is_success:
                try:
                    error = r.json().get("detail", {})
                    if isinstance(error, list):
                        error = [(e.get("loc"), e.get("msg")) for e in error[:4]]
                    elif isinstance(error, dict):
                        error = error.get("status", "") + " " + error.get("message", "")
                    print(str(error).replace(key, "[ukryte]")[:500])
                except (ValueError, TypeError, AttributeError):
                    print("Nie można odczytać szczegółów odpowiedzi.")
                sys.exit(f"ElevenLabs {method} – błąd HTTP {r.status_code}")
            return r.json()

        aid = (cfg.env.get("ELEVENLABS_AGENT_ID") or "").strip()
        if not aid:
            matches = [
                x["agent_id"]
                for x in request(
                    "GET", "agents", params={"search": NAME, "page_size": 100}
                )["agents"]
                if x.get("name") == NAME
            ]
            if len(matches) > 1:
                sys.exit("Wskaż ELEVENLABS_AGENT_ID w .env")
            if matches:
                aid = matches[0]
        if aid:
            if (
                not re.fullmatch(r"[a-zA-Z0-9_-]+", aid)
                or request("GET", "agents/" + aid)["name"] != NAME
            ):
                sys.exit("Agent nie należy do tej instalacji ONME.")
            if args.update:
                request("PATCH", "agents/" + aid, json=payload())
        else:
            aid = request("POST", "agents/create", json=payload())["agent_id"]
        if not re.fullmatch(r"[a-zA-Z0-9_-]+", aid):
            sys.exit("Niepoprawny identyfikator")
        agent = request("GET", "agents/" + aid)
        conf = agent["conversation_config"]
        platform = agent["platform_settings"]
        prompt = conf["agent"]["prompt"]
        if not platform["auth"]["enable_auth"] or platform["privacy"]["record_voice"]:
            sys.exit("Sprawdź autoryzację i prywatność agenta.")
        set_key(str(cfg.root / ".env"), "ELEVENLABS_AGENT_ID", aid, quote_mode="never")
        print(
            "ONME",
            conf["agent"]["language"],
            prompt["llm"],
            "narzędzia",
            len(prompt.get("tool_ids") or prompt.get("tools") or []),
        )
        print(
            "Retencja (dni)",
            platform["privacy"]["retention_days"],
            "czas",
            conf["conversation"]["max_duration_seconds"],
        )
        print(
            "Połączenie podpisane:",
            bool(
                request(
                    "GET", "conversation/get-signed-url", params={"agent_id": aid}
                ).get("signed_url")
            ),
        )


if __name__ == "__main__":
    try:
        main()
    except httpx.HTTPError:
        sys.exit("Brak połączenia z ElevenLabs.")

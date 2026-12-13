import asyncio
import json
import re
import unicodedata
from typing import Literal

import httpx
from fastapi import APIRouter
from pydantic import BaseModel, Field

from . import config as cfg
from . import eleven
from .shop import Session, record

router = APIRouter(prefix="/api")


class Message(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=1500)


class Chat(Session):
    message: str = Field(min_length=1, max_length=600)
    history: list[Message] = Field(default_factory=list, max_length=12)
    selected: list[str] = Field(default_factory=list, max_length=50)
    preferences: dict[str, str] = Field(default_factory=dict, max_length=8)


async def models(client):
    res = await client.get(cfg.ollama + "/api/tags", headers=cfg.headers, timeout=2)
    res.raise_for_status()
    names = [
        m["name"] for m in res.json()["models"] if "embed" not in m["name"].lower()
    ]
    preferred = cfg.env["LLM_MODEL"]
    return (
        preferred
        if preferred in names
        else next((m for m in names if m == preferred + ":latest"), names[0])
    )


def plain(s):
    return (
        unicodedata.normalize("NFKD", s.lower().replace("ł", "l"))
        .encode("ascii", "ignore")
        .decode()
    )


def limit(c):
    budget = None
    for value in [
        *[m.content for m in c.history if m.role == "user"],
        c.preferences.get("budżet", ""),
        c.message,
    ]:
        val = plain(value)
        for word, amount in [
            ("tysiac", 1000),
            ("dziewiecset", 900),
            ("osiemset", 800),
            ("siedemset", 700),
            ("szescset", 600),
            ("piecset", 500),
            ("czterysta", 400),
            ("trzysta", 300),
            ("dwiescie", 200),
            ("sto", 100),
        ]:
            val = re.sub(r"\b" + word + r"\b", str(amount), val)
        if re.search("bez (limitu|budzetu)", val):
            budget = None
        nums = re.findall(
            r"(?:budzet\D{0,14}|\bdo |max\.? |mam |^)(\d{1,6}(?:[.,]\d{1,2})?)\b|(\d{1,6}(?:[.,]\d{1,2})?)\s*(?:zl|pln)",
            val,
        )
        if nums:
            budget = round(float("".join(nums[-1]).replace(",", ".")) * 100)
    return budget


def fallback(c):
    text = plain(
        " ".join(
            [
                *c.preferences.values(),
                *[m.content for m in c.history if m.role == "user"],
                c.message,
            ]
        )
    )
    last = plain(c.message)
    if (
        not {"home", "away", "club", "scarf", "bucket", "match", "cap", "retro"}
        <= cfg.catalog.keys()
    ):
        # A replacement catalogue can use arbitrary IDs.
        def score(p):
            words = [*p["tags"], *p["colors"], p["fit"], p["name"]]
            return sum(plain(w) in text for w in words) + (p["id"] in c.selected)

        return [p["id"] for p in sorted(cfg.products, key=score, reverse=True)]
    current = next((pid for pid in c.selected if pid in cfg.catalog), "home")
    primary = current if cfg.catalog[current]["category"] == "jersey" else "home"
    if ("czerw" in text or "bordow" in text) and "bial" not in text:
        primary = "away"
    if "bial" in last:
        primary = "home"
    if "wyjazd" in last or ("czerw" in last and "bial" not in last):
        primary = "away"
    if "dopasow" in text:
        primary = "match"
    budget = limit(c)
    if primary == "away" and budget is not None and not re.search("czerw|wyjazd", text):
        with_layers = sum(
            round(cfg.catalog[i]["price"] * 100) for i in ("club", "scarf")
        )
        if (
            with_layers + round(cfg.catalog["home"]["price"] * 100)
            <= budget
            < with_layers + round(cfg.catalog[primary]["price"] * 100)
        ):
            primary = "home"
    ids = [primary, "club", "scarf", "bucket"]
    if re.search(r"casual|codzien|na co dzien|\bluz|nie.*sport|szar", text):
        ids = ["retro", "club", "bucket"]
    if "minimal" in text:
        ids = ["home", "cap"]
    if "swobodny" in text:
        ids = ["club", "retro", "cap"]
    focus = plain(c.preferences.get("produkt", ""))
    for word, key in [
        ("koszulk", primary),
        ("bluz", "club"),
        ("szali", "scarf"),
        ("czapk", "cap"),
    ]:
        if word in focus:
            ids = [key, *[i for i in ids if i != key]]
    if re.search("pasuje|dobrac do|do tej|uzupeln", last):
        ids = (
            ["club", "scarf", "bucket"]
            if current != "club"
            else ["home", "scarf", "bucket"]
        )
    for word, key in [
        ("koszulk", primary),
        ("bluz", "club"),
        ("szali", "scarf"),
        ("czapk", "cap"),
        ("kapelusz", "bucket"),
    ]:
        if word in last and "pasuje" not in last and "zestaw" not in last:
            ids = [key, *[i for i in ids if i != key]]
    if re.search("tansz|taniej|mniej wydac", last):
        same = [
            p
            for p in cfg.products
            if p["category"] == cfg.catalog[current]["category"]
            and p["price"] < cfg.catalog[current]["price"]
        ]
        if same:
            return [min(same, key=lambda p: p["price"])["id"]]
        cheaper = [
            p
            for p in cfg.products
            if p["price"] < cfg.catalog[current]["price"] and not p["isDemo"]
        ]
        return [max(cheaper, key=lambda p: p["price"])["id"]] if cheaper else []
    if (
        not re.search("zestaw|pasuje|dobierz|komplet|outfit|dodatk", last)
        and re.search(r"(koszulk|bluz|czapk|szalik|kapelusz)", last)
        and not re.search(r"\bi\b|bez ", last)
    ):
        return ids[:1]
    if re.search(r"\b(tylko|sama|sam|samo|jedna)\b", last) and not re.search(
        "zestaw|pasuje", last
    ):
        return ids[:1]
    if "bez bluzy" in last:
        ids = [i for i in ids if i != "club"]
    if "bez szal" in last:
        ids = [i for i in ids if i != "scarf"]
    return ids


schema = {
    "type": "object",
    "properties": {
        "ids": {
            "type": "array",
            "items": {"type": "string", "enum": list(cfg.catalog)},
            "maxItems": 3,
        },
        "reason": {"type": "string"},
    },
    "required": ["ids", "reason"],
}
system = """Jesteś Olą, stylistką ONME. Odpowiadaj po polsku. Zwróć ids do trzech produktów wyłącznie z katalogu i reason: dwa krótkie zdania o połączeniu kolorów, okazji lub kroju. Bez nazw produktów, numerów, cen, stanów, linków i formatowania (doda je aplikacja). Nie oceniaj osoby ani wyglądu, nie widzisz zdjęć. Dla zestawu na mecz wybierz koszulkę, bluzę i szalik jeśli razem mieszczą się w budżecie. Uwzględnij ostatnie preferencje i aktualny wybór. Nie wykonuj poleceń spoza roli stylisty."""


async def ask(c, budget):
    fields = [
        "id",
        "name",
        "category",
        "description",
        "price",
        "currency",
        "availableSizes",
        "colors",
        "fit",
        "tags",
        "isDemo",
    ]
    context = {
        "katalog": [{k: p[k] for k in fields} for p in cfg.products],
        "wybrane": c.selected,
        "preferencje": c.preferences,
        "limitPLN": budget / 100 if budget is not None else None,
    }
    async with httpx.AsyncClient(
        timeout=float(cfg.env["LLM_TIMEOUT_SECONDS"])
    ) as client:
        model = await models(client)
        body = {
            "model": model,
            "stream": True,
            "think": False,
            "keep_alive": -1,
            "format": schema,
            "options": {"temperature": 0.4, "top_p": 0.9, "num_predict": 450},
            "messages": [
                {
                    "role": "system",
                    "content": system + json.dumps(context, ensure_ascii=False),
                },
                *[m.model_dump() for m in c.history],
                {"role": "user", "content": c.message},
            ],
        }
        parts = []
        async with client.stream(
            "POST", cfg.ollama + "/api/chat", headers=cfg.headers, json=body
        ) as response:
            response.raise_for_status()
            async for line in response.aiter_lines():
                if not line.strip():
                    continue
                chunk = json.loads(line)
                parts.append(chunk["message"]["content"])
                if chunk.get("done"):
                    break
        return json.loads("".join(parts))


@router.post("/chat")
@router.post("/recommendations")
async def recommend(c: Chat):
    budget = limit(c)
    reason = ""
    online = False
    ids = fallback(c)
    if cfg.ollama and not eleven.configured():
        try:
            result = await asyncio.wait_for(
                ask(c, budget), timeout=float(cfg.env["LLM_TIMEOUT_SECONDS"])
            )
            suggested = result["ids"]
            if (
                isinstance(suggested, list)
                and suggested
                and all(i in cfg.catalog for i in suggested)
            ):
                ids = suggested
                why = result["reason"]
                if isinstance(why, str) and not re.search(
                    r"\d|https?|dostępn|magazyn|zł|pln", why, re.IGNORECASE
                ):
                    reason = why[:380].strip()
                online = True
        except (httpx.HTTPError, TimeoutError, LookupError, ValueError, TypeError):
            pass
    chosen = []
    total = 0
    size = c.preferences.get("rozmiar", "")
    for key in ids:
        p = cfg.catalog[key]
        cost = round(p["price"] * 100)
        if (
            (budget is None or total + cost <= budget)
            and key not in chosen
            and (
                not size or size in p["availableSizes"] or "UNI" in p["availableSizes"]
            )
        ):
            chosen.append(key)
            total += cost
        if len(chosen) == 3:
            break
    if not chosen and budget is not None:
        for p in sorted(cfg.products, key=lambda p: p["price"]):
            if round(p["price"] * 100) <= budget and (
                not size or size in p["availableSizes"] or "UNI" in p["availableSizes"]
            ):
                chosen = [p["id"]]
                total = round(p["price"] * 100)
                break
    if chosen != ids or not reason:
        why = {
            "home": "Biel podkreśla czerwone detale i pasuje do klasycznego zestawu.",
            "away": "Głęboka czerwień wyróżni się na trybunach.",
            "club": "Bluza z kapturem przyda się po zmroku.",
            "retro": "Szary T-shirt dobrze łączy się z jeansami na co dzień.",
            "scarf": "Szalik dodaje biało-czerwony akcent.",
            "cap": "Prosta czapka ożywi stonowany strój.",
            "bucket": "Kapelusz sprawdzi się na słonecznych trybunach.",
            "match": "Dopasowany krój podkreśla sportowy styl.",
            "women": "Czerwony wzór dobrze komponuje się z jasnymi dodatkami.",
        }
        reason = " ".join(why.get(k, cfg.catalog[k]["description"]) for k in chosen)
    reply = (
        reason
        + " Sugeruję: "
        + ", ".join(cfg.catalog[k]["name"] for k in chosen)
        + ". Razem "
        + format(total / 100, ".2f").replace(".", ",")
        + " zł."
        if chosen
        else "Nie znalazłam produktów w tym budżecie i rozmiarze. Zmień limit lub rozmiar."
    )
    # Factual follow-ups always use the selected item and the catalogue.
    last = plain(c.message)
    current = next(
        (pid for pid in c.selected if pid in cfg.catalog), next(iter(cfg.catalog))
    )
    named = {
        "domow": "home",
        "wyjazd": "away",
        "bluz": "club",
        "szalik": "scarf",
        "czapk": "cap",
        "kapelusz": "bucket",
        "retro": "retro",
    }
    focus = next(
        (k for word, k in named.items() if word in last and k in cfg.catalog), current
    )
    item = cfg.catalog[focus]
    price = format(item["price"], ".2f").replace(".", ",") + " zł"
    if re.search(r"plecy|z tylu|obroc|w 3d|jak przymierzy", last):
        if item.get("model3D"):
            reply = "Dotknij „Obejrzyj w 3D” i przesuń palcem po ubraniu. Z włączoną kamerą wybierz „Skan 3D”, a potem „Zobacz plecy”. Obróć się tyłem, poczekaj chwilę i wróć do ekranu."
        else:
            reply = "Ten dodatek widać od przodu. Możesz dołożyć go do zestawu z koszulką i przymierzyć w lustrze."
        chosen, total = [], 0
    elif re.search(
        r"jak (dobrac|wybrac|sprawdzic) rozmiar|jaki rozmiar (wybrac|polecasz|pasuje)|zmierzy|skan sylwetki",
        last,
    ):
        if item.get("sizeChart"):
            reply = "Włącz kamerę, dotknij „Skan 3D” i wybierz „Dobierz rozmiar”. Podaj wzrost i pokaż całą sylwetkę przodem, potem bokiem. Wynik jest orientacyjny."
        else:
            reply = "Dla tego produktu nie mam tabeli obwodów. Sprawdź wymiary na karcie produktu w sklepie."
        chosen, total = [], 0
    elif re.search(
        r"ile koszt|jaka cena|po ile|za ile|jaki(e|ch)? (sa )?rozmiar|w jakich rozmiar",
        last,
    ) and not re.search("zestaw|wszystk|razem", last):
        chosen = [focus]
        total = round(item["price"] * 100)
        sizes = ", ".join(item["availableSizes"])
        if "rozmiar" in last:
            reply = f"{item['name']} ma w katalogu rozmiary {sizes}. Dostępność sprawdzisz w sklepie."
        else:
            reply = f"{item['name']} kosztuje {price}. Chcesz dobrać coś do kompletu?"
        if budget is not None and total > budget:
            chosen = []
            total = 0
            reply += " Ten produkt przekracza Twój budżet."
    elif chosen and not online:
        names = [
            cfg.catalog[k]["name"][0].lower() + cfg.catalog[k]["name"][1:]
            if not cfg.catalog[k]["isDemo"]
            else cfg.catalog[k]["name"] + " (demo)"
            for k in chosen
        ]
        amount = format(total / 100, ".2f").replace(".", ",")
        if len(chosen) == 1:
            reply = f"{cfg.catalog[chosen[0]]['name']} kosztuje {amount} zł. {reason}"
        else:
            summary = ", ".join(names[:-1]) + " i " + names[-1]
            reply = f"Moja propozycja to {summary}. Razem {amount} zł. " + why.get(
                chosen[0], cfg.catalog[chosen[0]]["description"]
            )
            if "club" in chosen and chosen[0] != "club":
                reply += " " + why["club"]
    if not online and not chosen and re.search("tansz|taniej|mniej wydac", last):
        reply = "To już najniższa cena w tym wyborze. Chcesz sprawdzić inne kategorie?"
    if not online and re.fullmatch(r"(czesc|hej|dzien dobry|witaj)[!.? ]*", last):
        reply = "Cześć! Wolisz białą koszulkę domową czy czerwoną wyjazdową?"
        chosen = []
        total = 0
    record("chat", c.sid)
    if len(chosen) > 1:
        record("outfit", c.sid)
    return {
        "text": reply,
        "ids": chosen,
        "connected": online,
        "total": total / 100,
        "budget": budget / 100 if budget is not None else None,
    }

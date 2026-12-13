import { useEleven } from "./useEleven";
import type { Execute } from "./voiceActions";
import { hosted, recognition, dictate } from "./browserSpeech";
import { useEffect, useRef, useState } from "react";
import {
  Ticket,
  Shirt,
  Footprints,
  ShoppingBag,
  Wallet,
  ArrowUpRight,
  Volume2,
  Keyboard,
  Mic,
  Square,
  ArrowUp,
  Sparkles,
  SlidersHorizontal,
  Plus,
} from "lucide-react";
import { api, money, track, type Product } from "./lib";
import TouchKeys from "./TouchKeys";
import { record, speak, silence, polishVoice } from "./audio";

type Entry = { role: "user" | "assistant"; content: string; ids?: string[] };
type Props = {
  eleven: boolean;
  voiceContext: string;
  execute: Execute;
  touch: () => void;
  active: boolean;
  sid: string;
  list: Product[];
  selected: string[];
  select: (p: Product) => void;
  display: (p: Product) => void;
  add: (ps: Product[]) => void;
  sound: boolean;
  piper: boolean;
  whisper: boolean;
  voiceChecked: boolean;
  connected: boolean;
  setConnected: (c: boolean) => void;
  initialCut: string;
  preferred: string;
  setPreferred: (s: string) => void;
};
const quickIcons = [Ticket, Shirt, Footprints, ShoppingBag, Wallet];
const quick = [
  "Dobierz zestaw na mecz.",
  "Tylko koszulkę.",
  "Pokaż coś na co dzień.",
  "Co pasuje do tej koszulki?",
  "Mam budżet 500 zł.",
];
const prefs: Record<string, string[]> = {
  styl: ["Sportowy", "Casual", "Minimalistyczny"],
  kolor: ["Biały", "Czerwony", "Bordowy", "Szary"],
  okazja: ["Mecz", "Na co dzień"],
  krój: ["Regular", "Dopasowany", "Swobodny"],
  produkt: ["Koszulka", "Bluza", "Szalik", "Czapka"],
};
export default function Stylist({
  eleven,
  voiceContext,
  execute,
  touch,
  initialCut,
  active,
  sid,
  list,
  selected,
  select,
  display,
  add,
  sound,
  piper,
  whisper,
  voiceChecked,
  connected,
  setConnected,
  preferred,
  setPreferred,
}: Props) {
  const [typing, keys] = useState(false);
  const [history, update] = useState<Entry[]>([]),
    [text, set] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const [mic, status] = useState(""),
    [open, toggle] = useState(false),
    [preferences, change] = useState<Record<string, string>>(
      initialCut ? { krój: initialCut } : {},
    );
  const control = useRef(new AbortController()),
    end = useRef<HTMLDivElement>(null);
  const finish = useRef<null | (() => Promise<string>)>(null);
  const browserStop = useRef<null | (() => void)>(null);
  const micControl = useRef(new AbortController());
  const [speaking, playing] = useState(false);
  const [localVoice, available] = useState(() => !!polishVoice());
  const greeted = useRef(false),
    speechSequence = useRef(0);
  const focus = list.find((p) => p.id === selected[0])?.name;
  const original = useRef<string>("");
  const greeting =
    original.current ||
    (focus && selected[0] !== "home"
      ? "Twój wybór to " +
        focus[0].toLowerCase() +
        focus.slice(1) +
        ". Chcesz dobrać dodatki czy zobaczyć coś innego?"
      : "Cześć! Pomogę Ci wybrać strój na mecz. Szukasz koszulki czy całego zestawu?");
  const counted = useRef(false);
  function countChat() {
    if (!counted.current) {
      track(sid, "chat");
      counted.current = true;
    }
  }
  const call = useEleven({
    enabled: eleven && active && sound,
    sid,
    execute,
    context:
      "Stan lustra " +
      voiceContext +
      " Preferencje " +
      JSON.stringify(preferences),
    correct: (original, edited) =>
      update((items) => {
        const i = items
          .map((e) => (e.role === "assistant" ? e.content : null))
          .lastIndexOf(original);
        if (i < 0) return items;
        return items.flatMap((e, n) =>
          n !== i
            ? [e]
            : edited
              ? [{ ...e, content: edited.slice(0, 1500) }]
              : [],
        );
      }),
    message: (role, content) => {
      if (role === "user") countChat();
      touch();
      update((prev) => [...prev, { role, content: content.slice(0, 1500) }]);
    },
    error: fail,
  });
  const currentTab = useRef(active);
  currentTab.current = active;
  const enabled = useRef(false);
  enabled.current = !eleven && sound && active && (piper || localVoice);
  useEffect(() => {
    const update = () => available(!!polishVoice());
    window.speechSynthesis?.addEventListener("voiceschanged", update);
    return () =>
      window.speechSynthesis?.removeEventListener("voiceschanged", update);
  }, []);
  function stopVoice() {
    speechSequence.current++;
    silence();
    playing(false);
  }
  async function say(message: string) {
    if (!enabled.current) return;
    const id = ++speechSequence.current;
    playing(true);
    try {
      await speak(message, piper);
    } catch {
      if (speechSequence.current === id)
        fail("Nie można odtworzyć głosu. Odpowiedź znajdziesz w rozmowie.");
    } finally {
      if (speechSequence.current === id) playing(false);
    }
  }
  useEffect(() => {
    if (!active || !sound || eleven) {
      stopVoice();
      return;
    }
    if (
      !greeted.current &&
      voiceChecked &&
      (piper || localVoice) &&
      !history.length &&
      !mic &&
      !busy
    ) {
      greeted.current = true;
      original.current = greeting;
      void say(greeting);
    }
  }, [active, sound, eleven, piper, localVoice, voiceChecked]);

  useEffect(() => {
    if (!active) {
      keys(false);
      micControl.current.abort();
      browserStop.current = null;
      finish.current = null;
      status("");
      silence();
    }
    return () => micControl.current.abort();
  }, [active]);
  useEffect(
    () => () => {
      control.current.abort();
      silence();
    },
    [],
  );
  useEffect(() => {
    if (history.length || busy)
      end.current?.scrollIntoView({ block: "nearest" });
  }, [history, busy, active, typing, open]);
  useEffect(() => {
    if (mic === "recording") {
      const t = setTimeout(() => void microphone(), 18000);
      return () => clearTimeout(t);
    }
  }, [mic]);
  async function send(input: string) {
    const message = input.trim();
    if (!message || busy || call.connecting) return;
    if (call.running) {
      if (call.send(message)) {
        countChat();
        update((prev) => [...prev, { role: "user", content: message }]);
        keys(false);
        set("");
        toggle(false);
        fail("");
      }
      return;
    }
    stopVoice();
    fail("");
    keys(false);
    wait(true);
    set("");
    toggle(false);
    const log: Entry[] = [...history, { role: "user", content: message }];
    update(log);
    try {
      const data = await api<{
        text: string;
        ids: string[];
        connected: boolean;
        budget: number | null;
      }>(
        "chat",
        {
          message,
          sid,
          selected,
          history: history.slice(-12),
          preferences: { ...preferences, rozmiar: preferred },
        },
        control.current.signal,
      );
      change((prev) => ({
        ...prev,
        budżet: data.budget == null ? "" : String(data.budget),
      }));
      setConnected(data.connected);
      const first = list.find((p) => p.id === data.ids[0]);
      if (first && first.id !== selected[0] && currentTab.current)
        display(first);
      update([
        ...log,
        { role: "assistant", content: data.text, ids: data.ids },
      ]);
      void say(data.text);
    } catch {
      fail("Nie udało się połączyć. Spróbuj ponownie.");
      set(message);
    } finally {
      wait(false);
    }
  }
  async function microphone() {
    stopVoice();
    fail("");
    try {
      if (!whisper && recognition) {
        if (browserStop.current) {
          status("transcribing");
          browserStop.current();
          return;
        }
        status("waiting");
        const request = new AbortController();
        micControl.current = request;
        const stop = await dictate(request.signal, (msg) => {
          browserStop.current = null;
          status("");
          if (msg) void send(msg.slice(0, 600));
          else
            fail(
              "Nie udało się rozpoznać mowy. Spróbuj ponownie lub wpisz pytanie.",
            );
        });
        if (request.signal.aborted) return;
        browserStop.current = stop ?? null;
        status(stop ? "recording" : "");
        return;
      }
      if (finish.current) {
        status("transcribing");
        const stop = finish.current;
        finish.current = null;
        const request = micControl.current;
        const msg = await stop();
        if (request.signal.aborted) return;
        status("");
        if (msg) void send(msg.slice(0, 600));
        else fail("Nie rozpoznano mowy.");
      } else {
        status("waiting");
        micControl.current = new AbortController();
        finish.current = (await record(micControl.current.signal)) ?? null;
        if (finish.current) status("recording");
      }
    } catch {
      status("");
      if (!micControl.current.signal.aborted)
        fail(
          hosted
            ? "Sprawdź dostęp do mikrofonu w przeglądarce."
            : "Nagranie niedostępne. Sprawdź zgodę na mikrofon i połączenie z Whisper.",
        );
    }
  }
  const rec = mic === "recording";
  return (
    <section className={"chat" + (call.running ? " onCall" : "")}>
      <div className="between">
        {speaking || rec || call.running ? (
          <b className="voiceState" aria-live="polite">
            <span aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
            {call.connecting
              ? "Łączę z Olą…"
              : rec || call.state === "listening"
                ? "Słucham…"
                : "Stylistka mówi"}
          </b>
        ) : (
          <small className={"online " + (connected ? "ok" : "")}>
            {eleven
              ? "Ola · Stylistka AI"
              : connected
                ? "Stylistka AI"
                : "Doradca katalogowy"}
          </small>
        )}
        <button
          className="plain"
          disabled={!!mic || busy || call.connecting}
          onClick={() => {
            keys(false);
            toggle(!open);
          }}
        >
          <SlidersHorizontal size={17} /> Preferencje
        </button>
      </div>
      {open ? (
        <div className="prefs">
          {Object.entries({
            ...prefs,
            rozmiar: ["XS", "S", "M", "L", "XL", "XXL", "XXXL"],
          }).map(([k, opts]) => (
            <label key={k}>
              {k}
              <select
                value={k === "rozmiar" ? preferred : preferences[k] || ""}
                onChange={(e) =>
                  k === "rozmiar"
                    ? setPreferred(e.target.value)
                    : change({ ...preferences, [k]: e.target.value })
                }
              >
                <option value="">Dowolny</option>
                {opts.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          ))}
          <label>
            Budżet (zł)
            <input
              type="number"
              min="0"
              value={preferences.budżet || ""}
              onChange={(e) =>
                change({ ...preferences, budżet: e.target.value })
              }
            />
          </label>
          <button
            className="btn dark"
            disabled={busy || call.connecting || !!mic}
            onClick={() =>
              send("Dobierz zestaw zgodnie z moimi preferencjami.")
            }
          >
            Dobierz zestaw
          </button>
        </div>
      ) : (
        <div className="messages">
          {(!eleven || !history.length) && (
            <div className="intro">
              <span className="stylistMark">
                <Sparkles />
              </span>
              <div>
                <b>
                  {eleven
                    ? "Powiedz „Pokaż wyjazdową w L” albo zapytaj, co założyć na mecz."
                    : greeting}
                </b>
                {!history.length && (preferred || preferences.krój) && (
                  <small>
                    {[
                      preferred && "Rozmiar " + preferred,
                      preferences.krój &&
                        "Krój " + preferences.krój.toLowerCase(),
                    ]
                      .filter(Boolean)
                      .join("  ·  ")}
                  </small>
                )}
              </div>
            </div>
          )}
          {!history.length && (
            <div className="quickPrompts">
              {quick.map((q, i) => {
                const Icon = quickIcons[i];
                return (
                  <button
                    className="question"
                    disabled={!!mic || call.connecting}
                    onClick={() => send(q)}
                    key={q}
                  >
                    <Icon />
                    {q}
                    <ArrowUpRight />
                  </button>
                );
              })}
            </div>
          )}
          {history.map((m, i) => {
            const ps = m.ids?.map((id) => list.find((p) => p.id === id)!) || [];
            return (
              <div key={i} className={m.role}>
                <p>{m.content}</p>
                {ps.map((p) => (
                  <button
                    className="suggest"
                    key={p.id}
                    onClick={() => select(p)}
                  >
                    <img src={p.image} />
                    <span>
                      {p.name}
                      <small>
                        {money(p.price)} {p.isDemo ? "· DEMO PRODUCT" : ""}
                      </small>
                    </span>
                    <b>Przymierz</b>
                  </button>
                ))}
                {!!ps.length && (
                  <button className="btn dark" onClick={() => add(ps)}>
                    <Plus /> Dodaj do zestawu
                  </button>
                )}
              </div>
            );
          })}
          {busy && <p>Dobieram produkty…</p>}
          {!!history.length && !busy && !typing && (
            <div className="followups">
              {["A coś tańszego?", "Jakie rozmiary?", "Co do tego pasuje?"].map(
                (q) => (
                  <button
                    key={q}
                    className="question"
                    disabled={!!mic || call.connecting}
                    onClick={() => send(q)}
                  >
                    {q}
                  </button>
                ),
              )}
            </div>
          )}
          <div ref={end} />
        </div>
      )}
      {eleven && !busy && (
        <div className="elevenNotice">
          {!sound
            ? "Włącz dźwięk, aby porozmawiać z Olą."
            : call.connecting
              ? "Zezwól na dostęp do mikrofonu. Możesz anulować połączenie."
              : call.running
                ? "Mikrofon jest włączony. Możesz przerwać Oli lub zakończyć rozmowę."
                : "Po dotknięciu „Mów” ElevenLabs otrzyma głos, wiadomości i wybór stroju. Obraz z kamery pozostaje na urządzeniu."}
        </div>
      )}
      {!eleven && !mic && !busy && !open && (
        <div className="voicePanel">
          {sound && (piper || localVoice) ? (
            <button
              className="plain"
              onClick={() =>
                speaking
                  ? stopVoice()
                  : void say(
                      history.filter((m) => m.role === "assistant").at(-1)
                        ?.content || greeting,
                    )
              }
            >
              {speaking ? <Square /> : <Volume2 />}
              {speaking ? "Zatrzymaj głos" : "Odtwórz głos"}
            </button>
          ) : (
            <small>{sound ? "Brak lokalnego głosu" : "Dźwięk wyłączony"}</small>
          )}
          <small>
            {whisper
              ? "Dotknij „Mów”, potem kwadratu, aby wysłać."
              : recognition
                ? "Dotknij mikrofonu i zadaj pytanie."
                : "Wybierz pytanie lub wpisz wiadomość."}
          </small>
        </div>
      )}
      {error && <small role="alert">{error}</small>}
      {mic && (
        <small>
          {rec
            ? "Mów teraz. Naciśnij kwadrat, aby wysłać."
            : mic === "waiting"
              ? "Zezwól na dostęp do mikrofonu."
              : "Rozpoznaję mowę…"}
        </small>
      )}
      <form
        className="compose"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        {eleven ? (
          <button
            type="button"
            className={"circle elevenButton " + (call.running ? "red" : "")}
            disabled={!sound || busy}
            aria-label={call.running ? "Zakończ rozmowę" : "Rozmawiaj z Olą"}
            onClick={() => {
              keys(false);
              toggle(false);
              fail("");
              if (call.running) call.stop();
              else {
                stopVoice();
                void call.start();
              }
            }}
          >
            {call.running ? <Square /> : <Mic />}
            <span>{call.running ? "Rozłącz" : "Mów"}</span>
          </button>
        ) : (
          <button
            type="button"
            className={"circle " + (rec ? "red" : "")}
            aria-label={rec ? "Zatrzymaj i wyślij" : "Włącz mikrofon"}
            onClick={() => {
              keys(false);
              void microphone();
            }}
            disabled={
              !voiceChecked ||
              busy ||
              (!!mic && !rec) ||
              (!whisper && !recognition && !rec)
            }
            title={
              whisper || recognition
                ? "Rozmowa głosowa"
                : "Whisper jest niedostępny"
            }
          >
            {rec ? <Square /> : <Mic />}
            <span className="portraitOnly">{rec ? "Wyślij" : "Mów"}</span>
          </button>
        )}
        <input
          maxLength={600}
          disabled={busy || call.connecting || !!mic}
          placeholder="Zapytaj stylistkę…"
          onFocus={() => {
            if (
              window.matchMedia(
                "(orientation: portrait) and (min-width: 600px)",
              ).matches
            )
              keys(true);
          }}
          inputMode={typing ? "none" : "text"}
          value={text}
          onChange={(e) => set(e.target.value)}
        />
        <button
          className="portraitOnly circle"
          type="button"
          disabled={busy || call.connecting || !!mic}
          aria-label="Klawiatura"
          aria-pressed={typing}
          onClick={() => keys(!typing)}
        >
          <Keyboard />
        </button>
        <button
          className="circle red"
          aria-label="Wyślij"
          disabled={busy || call.connecting || !!mic || !text.trim()}
        >
          <ArrowUp />
        </button>
      </form>
      {typing && <TouchKeys value={text} set={set} close={() => keys(false)} />}
    </section>
  );
}

type Dictation = {
  lang: string;
  processLocally?: boolean;
  onresult: (event: { results: { transcript: string }[][] }) => void;
  onend: () => void;
  onerror: () => void;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type Engine = {
  new (): Dictation;
  available?: (options: {
    langs: string[];
    processLocally: boolean;
  }) => Promise<string>;
};
const host = window as Window & {
  SpeechRecognition?: Engine;
  webkitSpeechRecognition?: Engine;
};
export const hosted = import.meta.env.VITE_HOSTED === "true";
export const recognition =
  hosted && (host.SpeechRecognition || host.webkitSpeechRecognition);

export async function dictate(
  signal: AbortSignal,
  finished: (text: string) => void,
) {
  if (!recognition) return;
  const engine = new recognition();
  engine.lang = "pl-PL";
  const local =
    "processLocally" in engine &&
    (await recognition
      .available?.({
        langs: ["pl-PL"],
        processLocally: true,
      })
      .catch(() => "unavailable")) === "available";
  if (signal.aborted) return;
  if (local) engine.processLocally = true;
  else if (
    !window.confirm(
      "Przeglądarka może wysłać nagranie do dostawcy rozpoznawania mowy. Po zakończeniu wypowiedzi wyślemy tekst do stylistki. Włączyć mikrofon?",
    )
  )
    return;
  let closed = false;
  const close = (msg: string) => {
    if (closed) return;
    closed = true;
    if (!signal.aborted) finished(msg);
  };
  engine.onresult = (e) => close(e.results[0]?.[0]?.transcript ?? "");
  engine.onend = engine.onerror = () => close("");
  signal.addEventListener(
    "abort",
    () => {
      if (!closed) engine.abort();
    },
    { once: true },
  );
  engine.start();
  return () => {
    if (!closed) engine.stop();
  };
}

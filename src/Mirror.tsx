import { FanPhoto } from "./FanPhoto";
import { useEffect, useRef, useState } from "react";
import {
  Camera,
  Upload,
  RotateCcw,
  ScanLine,
  SwitchCamera,
  Pause,
  Play,
  SlidersHorizontal,
  Maximize,
  Minimize,
  Check,
  Scan,
  ArrowLeft,
  Ruler,
} from "lucide-react";
import { type Product, money } from "./lib";
import type { Controls } from "./fitting";
import { Showroom } from "./Showroom";
import {
  type Guide,
  type Measurements,
  type Reading,
  charts,
  garmentDimensions,
  recommend,
  circumference,
} from "./sizing";
import { speak, silence, unlock } from "./audio";
type Props = {
  shutter: React.RefObject<HTMLButtonElement | null>;
  photoOpen: boolean;
  setPhoto: (value: boolean) => void;
  measurements: Measurements;
  editMeasurements: () => void;
  presence: () => void;
  sound: boolean;
  piper: boolean;
  size: string;
  selectSize: (size: string) => void;
  layers: Product[];
  conversation: boolean;
  sid: string;
  products: Product[];
  preview: boolean;
  next: () => void;
  reset: () => void;
};
export default function Mirror({
  shutter,
  photoOpen,
  setPhoto,
  presence,
  measurements,
  editMeasurements,
  size,
  selectSize,
  sound,
  piper,
  layers,
  conversation,
  sid,
  products,
  preview,
  next,
  reset,
}: Props) {
  const [source, set] = useState<File | "camera" | null>(null);
  const [status, msg] = useState("");
  const [ready, setReady] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [held, hold] = useState(false);
  const [expanded, expand] = useState(false);
  const [editing, edit] = useState(false);
  const [partial, limited] = useState(false);
  const [fit, adjust] = useState({ scale: 1, shift: 0 });
  const [panel, panelTo] = useState<
    "menu" | "height" | "result" | "table" | "scan" | null
  >(null);
  const [calibration, recalibrate] = useState(0);
  const [percent, setPercent] = useState<number | null>(null);
  const [cue, setCue] = useState("");
  function progress(value: number | null, text = "") {
    setPercent(value);
    setCue(text);
  }
  const [height, setHeight] = useState(measurements.height ?? 175);
  useEffect(() => setHeight(measurements.height ?? 175), [measurements.height]);
  const [cm, measure] = useState(0);
  const [profile, setProfile] = useState<{
    chest: number;
    height: number;
    ratio: number;
  }>();
  const combined = profile
    ? { chest: profile.chest, height: profile.height, ...measurements }
    : measurements;
  const [instruction, instruct] = useState("");
  const [spatial, available] = useState(false);
  const [back, backView] = useState(false);
  const [guide, setGuide] = useState<Guide>();
  const token = useRef(0),
    front = useRef(0);
  useEffect(() => {
    if (!guide) return;
    const timeout = setTimeout(() => {
      token.current++;
      setGuide(undefined);
      instruct(
        "Skan trwał zbyt długo. Ustaw się w świetle przed kamerą i spróbuj ponownie.",
      );
      silence();
    }, 45000);
    return () => clearTimeout(timeout);
  }, [guide]);
  const product = products.at(-1)!;
  const cut = product ? garmentDimensions(product, size) : undefined;
  const chart = product?.sizeChart ? charts[product.sizeChart] : null;
  const suggestions = product ? recommend(product, cm) : [];
  const active = useRef<Controls>({
    calibration,
    progress,
    measurements: combined,
    profileRatio: profile?.ratio,
    groups: [],
    held,
    fit,
    size,
    report: () => {},
    available,
  });
  const nav = (message: string) => {
    if (!sound || (conversation && !panel)) return;
    unlock();
    void speak(message, piper).catch(() => {});
  };
  function finish() {
    token.current++;
    panelTo(null);
    setGuide(undefined);
    instruct("");
  }
  function begin(step: Guide["step"]) {
    backView(false);
    hold(false);
    edit(false);
    const message =
      step === "front"
        ? "Stań przodem. Pokaż całą sylwetkę od głowy do stóp."
        : step === "side"
          ? "Teraz stań bokiem i wysuń ręce przed siebie."
          : "Obróć się tyłem. Powiem, kiedy wrócić.";
    instruct(message);
    nav(message);
    setGuide({ step, token: ++token.current });
    panelTo("scan");
  }
  function report(r: Reading) {
    if (!guide || r.token !== token.current) return;
    if (guide.step === "back" && !spatial) {
      finish();
      panelTo("menu");
      return;
    }
    // A fan showing their feet may step outside the presence sensor range.
    presence();
    instruct(r.message);
    if (!r.value) return;
    if (guide.step === "back") {
      active.current.held = true;
      hold(true);
      backView(true);
      finish();
      nav("Gotowe. Odwróć się do ekranu, żeby zobaczyć plecy.");
    } else if (guide.step === "front") {
      front.current = r.value;
      begin("side");
    } else {
      const value = circumference(front.current, r.value, height);
      if (r.value > front.current * 1.12 || value < 55 || value > 170) {
        instruct("Skan jest niepewny. Spróbuj ponownie w lżejszym ubraniu.");
        setGuide(undefined);
        token.current++;
        return;
      }
      measure(value);
      setProfile({ chest: value, height, ratio: r.value / front.current });
      finish();
      panelTo("result");
      nav("Skan gotowy. Wróć przodem do ekranu i sprawdź rozmiar.");
    }
  }
  active.current = {
    calibration,
    progress,
    measurements: combined,
    profileRatio: profile?.ratio,
    groups: preview
      ? []
      : products.map((p) => [
          p,
          ...layers.filter((a) => a.category !== p.category),
        ]),
    held,
    fit,
    size,
    guide,
    report,
    available,
  };
  function change(input: typeof source) {
    if (photoOpen || !input) setPhoto(false);
    finish();
    backView(false);
    measure(0);
    setProfile(undefined);
    front.current = 0;
    available(false);
    setHeight(measurements.height ?? 175);
    if (!input && !conversation) silence();
    if (input === "camera")
      nav(
        "Stań przodem. Odsuń lekko ręce i stój spokojnie przez dwie sekundy.",
      );
    hold(false);
    edit(false);
    setReady(false);
    progress(null);
    limited(false);
    adjust({ scale: 1, shift: 0 });
    set(input);
    if (!input) expand(false);
  }
  useEffect(() => {
    if (!source) return;
    let disposed = false,
      stream: MediaStream | undefined,
      close: (() => void) | undefined;
    const media =
      source === "camera" ? document.createElement("video") : new Image();
    const live = media instanceof HTMLVideoElement;
    const url = source instanceof File ? URL.createObjectURL(source) : "";
    const stop = () => stream?.getTracks().forEach((t) => t.stop());
    async function init() {
      msg(live ? "Oczekiwanie na dostęp do kamery…" : "Otwieranie zdjęcia…");
      if (media instanceof HTMLVideoElement) {
        if (!navigator.mediaDevices)
          throw Error("Kamera wymaga zaufanego połączenia HTTPS.");
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "user",
            ...(new URLSearchParams(location.search).get("fps") === "60"
              ? { frameRate: { ideal: 60 } }
              : {}),
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
        if (disposed) {
          stop();
          return;
        }
        media.muted = true;
        media.playsInline = true;
        media.srcObject = stream;
        stream.getVideoTracks()[0]?.addEventListener(
          "ended",
          () => {
            if (disposed) return;
            change(null);
            msg(
              "Kamera została odłączona. Podłącz ją ponownie lub wczytaj zdjęcie.",
            );
          },
          { once: true },
        );
        await media.play();
      } else {
        media.src = url;
        await media.decode();
      }
      if (disposed) return;
      const { fitting } = await import("./fitting");
      if (disposed) return;
      msg("Przygotowuję skan sylwetki…");
      close = fitting(
        media,
        canvas.current!,
        sid,
        () => active.current,
        (ok, text, basic) => {
          setReady(ok);
          msg(text);
          limited(basic);
          if (!ok) edit(false);
        },
        () => {
          stop();
          msg(
            "Nie udało się uruchomić skanera. Zresetuj widok lub wczytaj zdjęcie.",
          );
          setReady(false);
          progress(null);
          edit(false);
          hold(false);
          finish();
        },
      );
    }
    init().catch((e) => {
      stop();
      if (!disposed) {
        change(null);
        msg(
          e.name === "Error" && e.message.startsWith("Kamera")
            ? e.message
            : live
              ? "Kamera niedostępna. Sprawdź uprawnienia lub wczytaj zdjęcie."
              : "Nie udało się otworzyć zdjęcia lub modelu. Spróbuj ponownie.",
        );
      }
    });
    return () => {
      disposed = true;
      close?.();
      stop();
      if (url) URL.revokeObjectURL(url);
    };
  }, [source, sid]);
  const upload = (
    <label className="btn light">
      <Upload /> Wczytaj zdjęcie
      <input
        hidden
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) {
            change(file);
          }
          e.target.value = "";
        }}
      />
    </label>
  );
  return (
    <section
      className={
        "mirror " +
        (preview ? "preview" : "") +
        ((expanded || panel || back) && source ? " enlarged" : "") +
        (panel ? " guiding" : "")
      }
    >
      {source ? (
        <>
          <canvas ref={canvas} aria-label="Podgląd przymierzalni" />
          {ready && !editing && !panel && (
            <div className="scanOk">
              <Check />
              {held
                ? back
                  ? "Widok z tyłu"
                  : "Kadr zatrzymany"
                : partial
                  ? "Dopasowanie podstawowe"
                  : "Sylwetka wykryta"}
            </div>
          )}
          {percent !== null &&
            !ready &&
            !status &&
            !panel &&
            source === "camera" && (
              <section className="calibrating">
                <div>
                  <ScanLine />
                  <b>Stań przodem na 2 sekundy</b>
                </div>
                <progress
                  aria-label="Dopasowanie sylwetki"
                  value={percent}
                  max={100}
                />
                <span aria-live="polite">{cue}</span>
              </section>
            )}
          {editing && ready && (
            <div className="tune">
              <label>
                Szerokość{" "}
                <input
                  type="range"
                  min="80"
                  max="125"
                  value={Math.round(fit.scale * 100)}
                  onChange={(e) =>
                    adjust({ ...fit, scale: Number(e.target.value) / 100 })
                  }
                />
              </label>
              <label>
                Położenie{" "}
                <input
                  type="range"
                  min="-12"
                  max="12"
                  value={Math.round(fit.shift * 100)}
                  onChange={(e) =>
                    adjust({ ...fit, shift: Number(e.target.value) / 100 })
                  }
                />
              </label>
              <button
                className="btn light"
                onClick={() => adjust({ scale: 1, shift: 0 })}
              >
                Automatycznie
              </button>
              <button className="btn dark" onClick={() => edit(false)}>
                Gotowe
              </button>
            </div>
          )}
          {panel && (
            <section className="scanPanel">
              <div className="between">
                <button
                  className="plain"
                  onClick={() => {
                    finish();
                    silence();
                  }}
                >
                  <ArrowLeft /> Wróć
                </button>
                <b>{product.name}</b>
              </div>
              {panel === "menu" && (
                <>
                  <h2>
                    {source === "camera" ? "Skan sylwetki" : "Rozmiar produktu"}
                  </h2>
                  <div className="scanActions">
                    {source === "camera" && (
                      <button
                        className="btn light"
                        onClick={() => {
                          finish();
                          hold(false);
                          backView(false);
                          adjust({ scale: 1, shift: 0 });
                          setReady(false);
                          recalibrate((n) => n + 1);
                          nav(
                            "Stań przodem. Stój spokojnie przez dwie sekundy.",
                          );
                        }}
                      >
                        <ScanLine />
                        Dopasuj ponownie
                      </button>
                    )}
                    {source === "camera" && spatial && ready && (
                      <button
                        className="btn dark"
                        onClick={() => begin("back")}
                      >
                        Zobacz plecy
                      </button>
                    )}
                    {chart && source === "camera" && !partial && ready && (
                      <button
                        className="btn red"
                        onClick={() => panelTo("height")}
                      >
                        <Ruler /> Dobierz rozmiar
                      </button>
                    )}
                    {chart && (
                      <button
                        className="btn light"
                        onClick={() => panelTo("table")}
                      >
                        Tabela rozmiarów
                      </button>
                    )}
                    <button
                      className="btn light"
                      onClick={() => {
                        finish();
                        editMeasurements();
                      }}
                    >
                      <Ruler /> Rozmiar i krój
                    </button>
                    {spatial && (
                      <Showroom
                        product={product}
                        size={size}
                        measurements={combined}
                      />
                    )}
                  </div>
                  <small>
                    {cut && (
                      <>
                        <b>
                          Rozmiar {size} na płasko
                          {cut.estimated ? " · szacunek" : ""}
                        </b>
                        <br />
                        Pod pachami {cut.chestFlat.toLocaleString("pl-PL")} cm ·
                        długość {cut.length} cm
                        <br />
                      </>
                    )}
                    {source === "camera"
                      ? !spatial
                        ? "Widok pleców wymaga modelu 3D i obsługi WebGL 2."
                        : "Widok pleców zatrzyma jeden kadr w pamięci. Po obrocie poczekaj chwilę i wróć przodem do ekranu."
                      : "Pełny skan sylwetki jest dostępny z kamerą."}
                  </small>
                </>
              )}
              {panel === "height" && (
                <>
                  <h2>Twój wzrost</h2>
                  <div className="heightInput">
                    <button
                      className="circle"
                      aria-label="Zmniejsz wzrost"
                      onClick={() => setHeight(Math.max(100, height - 1))}
                    >
                      −
                    </button>
                    <b>{height} cm</b>
                    <button
                      className="circle"
                      aria-label="Zwiększ wzrost"
                      onClick={() => setHeight(Math.min(230, height + 1))}
                    >
                      +
                    </button>
                  </div>
                  <input
                    type="range"
                    min="100"
                    max="230"
                    aria-label="Wzrost w centymetrach"
                    value={height}
                    onChange={(e) => setHeight(Number(e.target.value))}
                  />
                  <small>
                    Potrzebne będą dwa ujęcia całej sylwetki, przodem i bokiem.
                    Zdejmij kurtkę, jeśli możesz.
                  </small>
                  <button className="btn red" onClick={() => begin("front")}>
                    Rozpocznij skan
                  </button>
                </>
              )}
              {panel === "scan" && (
                <>
                  <h2>
                    {guide?.step === "back"
                      ? "Widok z tyłu"
                      : guide?.step === "front"
                        ? "1 / 2 · Przód"
                        : guide
                          ? "2 / 2 · Bok"
                          : "Powtórz skan"}
                  </h2>
                  <p aria-live="polite">{status || instruction}</p>
                  {!guide && (
                    <button className="btn red" onClick={() => begin("front")}>
                      Spróbuj ponownie
                    </button>
                  )}
                </>
              )}
              {panel === "result" && (
                <>
                  <h2>
                    {suggestions.length
                      ? "Sprawdź " + suggestions.join(" lub ")
                      : "Poza zakresem tabeli"}
                  </h2>
                  <p>
                    Szacowany obwód klatki w ubraniu to ok. {cm} cm. Wynik jest
                    orientacyjny. Ujęcie z boku pomaga ustawić głębokość
                    koszulki.
                  </p>
                  <div className="scanActions">
                    {suggestions.map((s) => (
                      <button
                        key={s}
                        className="btn red"
                        onClick={() => {
                          selectSize(s);
                          finish();
                        }}
                      >
                        Wybierz {s}
                      </button>
                    ))}
                    <button
                      className="btn light"
                      onClick={() => panelTo("height")}
                    >
                      Powtórz
                    </button>
                  </div>
                </>
              )}
              {panel === "table" && chart && (
                <>
                  <h2>Obwód klatki w cm</h2>
                  <div className="scanActions">
                    {chart.sizes.map(
                      (s, i) =>
                        product.availableSizes.includes(s) && (
                          <button
                            key={s}
                            className={"btn " + (size === s ? "dark" : "light")}
                            onClick={() => {
                              selectSize(s);
                              finish();
                            }}
                          >
                            {s} · {chart.bounds[i]}–{chart.bounds[i + 1]}
                          </button>
                        ),
                    )}
                  </div>
                  <small>
                    Tabela Nike dla tego kroju. Wizualizacja rozmiaru jest
                    orientacyjna.
                  </small>
                </>
              )}
            </section>
          )}
          {ready && !preview && !panel && !editing && !photoOpen && (
            <button
              ref={shutter}
              className="btn red fanSnap"
              onClick={() => {
                silence();
                setPhoto(true);
              }}
            >
              <Camera />{" "}
              {source === "camera" && !held ? "Zrób zdjęcie" : "Zdjęcie QR"}
            </button>
          )}
          {photoOpen && (
            <FanPhoto
              canvas={canvas}
              live={source === "camera" && !held}
              ready={ready}
              close={() => setPhoto(false)}
            />
          )}
          <div className="mirrorTools">
            <button
              className="circle"
              aria-label="Resetuj widok"
              onClick={() => {
                msg("");
                change(null);
                reset();
              }}
            >
              <RotateCcw />
            </button>
            {source !== "camera" && (
              <button
                className="circle"
                aria-label="Włącz kamerę"
                onClick={() => change("camera")}
              >
                <SwitchCamera />
              </button>
            )}
            {upload}
            {source === "camera" && ready && (
              <button
                className="circle"
                aria-label={held ? "Wznów podgląd" : "Zatrzymaj kadr"}
                onClick={() => {
                  hold(!held);
                  backView(false);
                }}
              >
                {held ? <Play /> : <Pause />}
              </button>
            )}
            {!preview && product.model3D && (
              <button className="btn light" onClick={() => panelTo("menu")}>
                <Scan /> {source === "camera" ? "Skan 3D" : "Rozmiar"}
              </button>
            )}
            {!preview && ready && (
              <button
                className="btn light tuneBtn"
                aria-pressed={editing}
                onClick={() => edit(!editing)}
              >
                <SlidersHorizontal /> Dopasuj
              </button>
            )}
            {!preview && !back && (
              <button
                className="circle"
                aria-label={expanded ? "Zmniejsz lustro" : "Powiększ lustro"}
                onClick={() => expand(!expanded)}
              >
                {expanded ? <Minimize /> : <Maximize />}
              </button>
            )}
          </div>
          {ready && !editing && !panel && products.length > 1 && !preview && (
            <div className="compareLabels">
              {products.map((p) => (
                <b key={p.id}>{p.name}</b>
              ))}
            </div>
          )}
          {status && !panel && (
            <p className="hint" aria-live="polite">
              {status}
            </p>
          )}
        </>
      ) : (
        <div className="consent">
          <div className="portraitOnly scanGuide" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            {preview ? (
              <svg viewBox="0 0 360 390" fill="none">
                <path
                  d="M143 121v19l-66 26q-14 6-16 29L31 343l32 8 44-130-9 141h164l-9-141 44 130 32-8-30-148q-2-23-16-29l-66-26v-19"
                  fill="#ffffff"
                  stroke="#c7c9cf"
                  strokeWidth="3"
                  strokeLinejoin="round"
                />
                <path
                  d="M180 24c-40 0-51 26-47 60 3 28 18 51 47 51s44-23 47-51c4-34-7-60-47-60Z"
                  fill="#fff"
                  stroke="#c7c9cf"
                  strokeWidth="3"
                />
                <path
                  d="M137 142q43 60 86 0l60 24 11 19 15 62-42 12-14-38 9 134H98l9-134-14 38-42-12 15-62 11-19Z"
                  fill="#ffebee"
                  stroke="#ed002b"
                  strokeWidth="3"
                  strokeDasharray="8 6"
                />
                <path
                  d="M88 184H272L239 323H121Z"
                  stroke="#ed002b"
                  opacity=".35"
                />
                {[
                  [88, 184],
                  [272, 184],
                  [239, 323],
                  [121, 323],
                ].map(([x, y]) => (
                  <circle
                    key={x}
                    cx={x}
                    cy={y}
                    r={8}
                    fill="#ed002b"
                    stroke="white"
                    strokeWidth={3}
                  />
                ))}
              </svg>
            ) : (
              [...products, ...layers].map((product) => (
                <img key={product.id} src={product.image} alt="" />
              ))
            )}
          </div>
          <ScanLine size={54} />
          <h2 className={preview ? "" : "wideOnly"}>Wirtualne lustro</h2>
          {conversation ? (
            <p className="focused">
              {[...products, ...layers]
                .map((p) => p.name)
                .join(layers.length ? " + " : " / ")}
              {" · "}
              {size}
              {" · "}
              {products.length > 1
                ? products.map((p) => money(p.price)).join(" / ")
                : money(
                    [product, ...layers].reduce((sum, p) => sum + p.price, 0),
                  )}
            </p>
          ) : (
            <p>Stań przodem na 2 sekundy. Pokaż barki i biodra.</p>
          )}
          <div className="actions">
            <button className="btn red" onClick={() => change("camera")}>
              <Camera /> Włącz kamerę
            </button>
            {upload}
          </div>
          {!preview && (
            <Showroom product={product} size={size} measurements={combined} />
          )}
          <small>
            Włączając kamerę, wyrażasz zgodę na jej użycie w tej sesji.
            <br />
            Tylko zdjęcie wybrane do pobrania przez QR trafi na serwer.
          </small>
          {status && <p role="alert">{status}</p>}
        </div>
      )}
      {preview && (
        <button
          className={"btn enter " + (ready ? "red" : "dark")}
          onClick={next}
        >
          {source ? "Przejdź do przymierzania" : "Przeglądaj bez kamery"} →
        </button>
      )}
    </section>
  );
}

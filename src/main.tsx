import { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Mic,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  CircleHelp,
  ShoppingBag,
  Shirt,
  Sparkles,
  Plus,
  X,
  Power,
  Columns2,
  Check,
  Camera,
  ScanLine,
  QrCode,
} from "lucide-react";
import {
  api,
  track,
  sizeFor,
  money,
  type Product,
  type Health,
  type Item,
} from "./lib";
import { unlock, silence } from "./audio";
import Mirror from "./Mirror";
import { PhotoDownload } from "./FanPhoto";
import { MeasurementForm } from "./Measurements";
import { advice, type Measurements } from "./sizing";
import Stylist from "./Stylist";
import { plan, type Execute } from "./voiceActions";
import { Mobile, Cart } from "./Checkout";
import Admin from "./Admin";
import "./style.css";
import "./portrait.css";
import QuickFit, { emptyProfile, type Profile } from "./QuickFit";
import "./quick.css";
import "./photo.css";
import { ChevronUp, ChevronDown } from "lucide-react";

function Brand() {
  return (
    <div className="brand">
      <img src="/onme.svg" alt="ONME" width="193" height="44" />
    </div>
  );
}
function Modal({
  children,
  close,
}: {
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modal">
        <button className="circle close" aria-label="Zamknij" onClick={close}>
          <X />
        </button>
        {children}
      </div>
    </dialog>
  );
}
function Welcome({
  list,
  start,
  near,
}: {
  list: Product[];
  start: (p?: Product, mode?: "shop" | "ai") => void;
  near: boolean;
}) {
  const rail = useRef<HTMLDivElement>(null);
  function scroll(d: number) {
    const el = rail.current!,
      delta =
        (el.firstElementChild!.getBoundingClientRect().width +
          parseFloat(getComputedStyle(el).columnGap)) *
        d;
    el.scrollTo({
      left:
        el.scrollLeft + el.clientWidth >= el.scrollWidth - 2 && d > 0
          ? 0
          : el.scrollLeft < 2 && d < 0
            ? el.scrollWidth
            : el.scrollLeft + delta,
      behavior: "smooth",
    });
  }
  return (
    <main className="welcome">
      <section className="hero">
        <img className="heroArt" alt="" src="/hero.png" fetchPriority="high" />
        <motion.div
          initial={{ opacity: 0, x: -18 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.45 }}
          className="lead"
        >
          <div className="eyebrow">
            <span className="flag" />
            {near ? "Dotknij, aby rozpocząć" : "Wirtualna przymierzalnia"}
          </div>
          <h1>
            Poczuj się <br className="wideBreak" />
            częścią
            <br />
            <em>reprezentacji</em>
          </h1>
          <p>Przymierz. Dopasuj. Odkryj swój styl.</p>
          <div className="startActions">
            <button
              className={"btn red start " + (near ? "near" : "")}
              onClick={() => start()}
            >
              Wybierz produkt <ArrowRight />
            </button>
            <button
              className="btn dark talk"
              onClick={() => start(undefined, "ai")}
            >
              <Mic /> Porozmawiaj ze stylistką
            </button>
          </div>
        </motion.div>
      </section>
      <section className="collection">
        <div className="between">
          <h2>
            <i className="slashes" />
            Kolekcja 2026
          </h2>
          <div className="actions">
            <button
              className="circle"
              aria-label="Poprzednie produkty"
              onClick={() => scroll(-1)}
            >
              <ChevronLeft />
            </button>
            <button
              className="circle"
              aria-label="Następne produkty"
              onClick={() => scroll(1)}
            >
              <ChevronRight />
            </button>
          </div>
        </div>
        <div className="rail" ref={rail}>
          {list.map((p) => (
            <button key={p.id} onClick={() => start(p)}>
              <img src={p.image} alt="" />
              <span>
                <b>{p.name}</b>
                <small>
                  {money(p.price)} {p.isDemo && "DEMO PRODUCT"}
                </small>
              </span>
              <ChevronRight />
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}

function Kiosk({ list }: { list: Product[] }) {
  const [stage, go] = useState<"home" | "profile" | "preview" | "fit" | "end">(
    "home",
  );
  const [profile, setProfile] = useState(emptyProfile);
  const [picked, pick] = useState<Product>();
  const [expanded, expand] = useState(false);
  const [sid, session] = useState(""),
    [sound, volume] = useState(true),
    [full, fullscreen] = useState(false),
    [modal, show] = useState("");
  const [current, choose] = useState(list[0]),
    [compare, pin] = useState<Product>(),
    [cart, change] = useState<Item[]>([]);
  const [tab, switchTo] = useState("shop"),
    [near, approach] = useState(false),
    [connected, status] = useState(false),
    [health, check] = useState<Health>();
  const [measurements, measure] = useState<Measurements>({});
  const withMeasures = Object.keys(measurements).length > 0;
  const suggestions = advice(current, measurements);
  function editMeasurements() {
    silence();
    show("fitChoice");
  }
  const [outfit, wear] = useState(false);
  const [voiceLayers, setLayers] = useState<Product[]>([]);
  const shutter = useRef<HTMLButtonElement>(null);
  const [preferred, prefer] = useState(""),
    [size, resize] = useState("M"),
    [filter, category] = useState("Wszystko");
  const [notice, notify] = useState("");
  const fitting = stage === "fit" || stage === "preview";
  const preview = stage === "preview";
  const last = useRef(Date.now());
  const rack = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = rack.current;
    if (!row || tab !== "shop" || stage !== "fit") return;
    const card = row.querySelector<HTMLButtonElement>(".chosen");
    if (row.scrollWidth > row.clientWidth) {
      row.scrollTo({
        left: card
          ? card.offsetLeft - (row.clientWidth - card.offsetWidth) / 2
          : 0,
        behavior: "smooth",
      });
    } else if (
      card &&
      (card.offsetTop < row.scrollTop ||
        card.offsetTop + card.offsetHeight > row.scrollTop + row.clientHeight)
    ) {
      card.scrollIntoView({ block: "nearest" });
    }
  }, [tab, filter, current, stage]);
  function pageProducts(direction: number) {
    const row = rack.current!;
    row.scrollBy({
      left: direction * row.clientWidth * 0.85,
      behavior: "smooth",
    });
  }
  const touch = () => {
    last.current = Date.now();
  };
  function end() {
    notify("");
    setProfile(emptyProfile);
    pick(undefined);
    expand(false);
    measure({});
    wear(false);
    setLayers([]);
    volume(true);
    silence();
    show("");
    change([]);
    prefer("");
    choose(list[0]);
    pin(undefined);
    category("Wszystko");
    resize("M");
    session("");
    go("end");
  }
  function select(p: Product) {
    wear(false);
    setLayers([]);
    choose(p);
    expand(false);
    resize(sizeFor(p, preferred || "M"));
    track(sid, "select", p.id);
  }
  function start(p?: Product, mode: "shop" | "ai" = "shop") {
    unlock();
    touch();
    pick(p);
    switchTo(mode);
    go("profile");
  }
  function enter(values: Profile) {
    unlock();
    touch();
    setProfile(values);
    expand(tab === "ai");
    measure(values.height ? { height: Number(values.height) } : {});
    prefer(values.size);
    const p =
      picked ||
      (values.gender === "Kobieta"
        ? list.find(
            (x) =>
              x.sizeChart === "nikeWomen" &&
              (!values.size || x.availableSizes.includes(values.size)),
          )
        : undefined);
    const id =
      crypto.randomUUID?.() ||
      Date.now() + "-" + Math.random().toString(36).slice(2);
    session(id);
    track(id, "start");
    if (p) track(id, "select", p.id);
    choose(p || list[0]);
    const selectedSize = sizeFor(p || list[0], values.size || "M");
    if (values.size && values.size !== selectedSize && (p || list[0]).model3D)
      notify(
        "Rozmiar " +
          values.size +
          " jest niedostępny. Podgląd w rozmiarze " +
          selectedSize +
          ".",
      );
    resize(selectedSize);
    go("fit");
  }
  function tryOutfit() {
    const outer =
      cart.find((i) => i.product.category === "hoodie") ||
      cart.find((i) => ["jersey", "tee"].includes(i.product.category)) ||
      cart[0];
    choose(outer.product);
    resize(outer.size);
    pin(undefined);
    wear(true);
    setLayers([]);
    show("");
    go("fit");
    switchTo("shop");
    category("Wszystko");
  }
  function add(ps: Product[], chosen?: string) {
    const items = [...cart];
    for (const p of ps) {
      const s = sizeFor(p, chosen || preferred || "M");
      const i = items.findIndex((v) => v.id === p.id && v.size === s);
      if (i < 0) items.push({ id: p.id, product: p, size: s, qty: 1 });
      else items[i] = { ...items[i], qty: Math.min(20, items[i].qty + 1) };
      track(sid, "select", p.id);
    }
    change(items);
    silence();
    show("cart");
  }
  useEffect(() => {
    async function probe() {
      try {
        const h = await api<Health>("health");
        check(h);
        status(h.services.Ollama === "CONNECTED");
      } catch {
        status(false);
      }
    }
    void probe();
    const timer = setInterval(probe, 30000);
    const update = () => fullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("fullscreenchange", update);
    };
  }, []);
  const hasSensor = health?.services.Sensor === "CONNECTED";
  useEffect(() => {
    let left = 0,
      wasNear = false;
    const sensor = hasSensor ? new EventSource("/api/sensor/stream") : null;
    if (sensor)
      sensor.onmessage = (e) => {
        try {
          const data = JSON.parse(e.data);
          if (data.connected === false || data.live === false || data.age_s > 2)
            return;
          const seen =
            data.echo !== false &&
            data.distance_cm > 0 &&
            data.distance_cm < 170;
          if (seen) {
            left = 0;
            wasNear = true;
            approach(true);
          } else if (wasNear) {
            left ||= Date.now();
            if (Date.now() - left > 14000) {
              approach(false);
              if (
                (fitting || stage === "profile") &&
                Date.now() - last.current > 14000
              )
                end();
            }
          }
        } catch {
          /* Ignore incomplete samples. */
        }
      };
    const timer = setInterval(() => {
      if (
        (fitting || stage === "profile") &&
        Date.now() - last.current > (health?.idle ?? 180) * 1000
      )
        end();
    }, 1000);
    return () => {
      sensor?.close();
      clearInterval(timer);
    };
  }, [stage, fitting, hasSensor, health?.idle]);
  useEffect(() => {
    if (stage === "end") {
      const t = setTimeout(() => go("home"), 12000);
      return () => clearTimeout(t);
    }
  }, [stage]);
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => notify(""), 3500);
      return () => clearTimeout(t);
    }
  }, [notice]);
  const active =
    compare && compare.id !== current.id ? [compare, current] : [current];
  const accessories = ["scarf", "cap"]
    .map((c) => cart.find((i) => i.product.category === c)?.product)
    .filter((p): p is Product => !!p && p.category !== current.category);
  const layers = outfit ? accessories : voiceLayers;
  const voiceContext = JSON.stringify({
    podgląd: current.id,
    rozmiar: size,
    dodatki: layers.map((p) => p.id),
    porównanie: compare?.id,
    koszyk: cart.map((i) => [i.id, i.size, i.qty]),
  });
  const execute: Execute = (action, params) => {
    if (tab !== "ai" || modal || !fitting)
      return "Przymierzalnia jest nieaktywna.";
    touch();
    const result = plan(action, params, list, current, preferred || size);
    if ("error" in result) return result.error;
    const { products, size: chosen } = result;
    if (
      action === "changeSize" &&
      compare &&
      !compare.availableSizes.includes("UNI") &&
      !compare.availableSizes.includes(chosen)
    ) {
      return "Ten rozmiar nie jest dostępny dla obu porównywanych modeli.";
    }
    if (action === "takePhoto") {
      if (!shutter.current)
        return "Najpierw włącz kamerę dotykiem lub wczytaj zdjęcie. Zaczekaj na gotowość lustra.";
      shutter.current.click();
      return "Otwarto podgląd. Udostępnienie wymaga potwierdzenia na ekranie.";
    }
    if (action === "showCart") {
      show("cart");
      return "Otwarto koszyk.";
    }
    const label = products
      .map((p) => p.name + " " + sizeFor(p, chosen))
      .join(" + ");
    if (action === "addToCart") {
      add(products, chosen);
      return "Dodano do koszyka: " + label;
    }
    if (action !== "changeSize") {
      const product = action === "compareProducts" ? products[1] : products[0];
      choose(product);
      pin(action === "compareProducts" ? products[0] : undefined);
      wear(false);
      setLayers(action === "createOutfit" ? products.slice(1) : []);
      category("Wszystko");
      track(sid, "select", product.id);
      if (action === "createOutfit") track(sid, "outfit");
    }
    resize(chosen);
    if (chosen !== "UNI") prefer(chosen);
    if (shutter.current) notify(label);
    return (
      "Na ekranie: " +
      label +
      ". Wartość: " +
      money(products.reduce((sum, p) => sum + p.price, 0))
    );
  };
  const groups = ["Wszystko", "Koszulki", "Bluzy", "Akcesoria"];
  const visible = list.filter(
    (p) =>
      filter === "Wszystko" ||
      (filter === "Koszulki"
        ? ["jersey", "tee"]
        : filter === "Bluzy"
          ? ["hoodie"]
          : ["scarf", "cap"]
      ).includes(p.category),
  );
  return (
    <div
      className={"kiosk stage-" + stage}
      onPointerDown={touch}
      onKeyDown={touch}
      onWheel={touch}
    >
      <header>
        <Brand />
        {fitting && (
          <div className="portraitOnly mode">
            <span className="flag" />
            Wirtualna przymierzalnia
          </div>
        )}
        <div className="actions">
          {fitting && (
            <button
              aria-label="Zakończ"
              className="plain stop"
              onClick={() => show("end")}
            >
              <Power /> <span>Zakończ</span>
            </button>
          )}
          <button
            className="plain help"
            aria-label="Jak to działa?"
            onClick={() => show("help")}
          >
            <CircleHelp />
            <span>Jak to działa?</span>
          </button>
          <i className="divider" />
          <button
            className="circle"
            aria-label={sound ? "Wycisz stylistkę" : "Włącz dźwięk"}
            onClick={() => {
              unlock();
              if (sound) silence();
              volume(!sound);
              notify(sound ? "Dźwięk wyłączony" : "Dźwięk włączony");
            }}
          >
            {sound ? <Volume2 /> : <VolumeX />}
          </button>
          <button
            className="circle"
            aria-label="Pełny ekran"
            onClick={() =>
              void (
                document.fullscreenElement
                  ? document.exitFullscreen()
                  : document.documentElement.requestFullscreen()
              ).catch(() => notify("Użyj trybu pełnoekranowego Chrome."))
            }
          >
            {full ? <Minimize /> : <Maximize />}
          </button>
          {fitting && (
            <button className="btn dark bag" onClick={() => show("cart")}>
              <ShoppingBag />
              <span>Mój zestaw</span> {cart.reduce((a, b) => a + b.qty, 0)}
            </button>
          )}
        </div>
      </header>
      {stage === "profile" && (
        <QuickFit ai={tab === "ai"} back={() => go("home")} submit={enter} />
      )}
      {stage === "home" && <Welcome list={list} start={start} near={near} />}
      {fitting && (
        <main
          className={
            "workspace " +
            (preview ? "before" : expanded ? "opened" : "compact")
          }
        >
          <Mirror
            shutter={shutter}
            photoOpen={modal === "photo"}
            setPhoto={(value) => show(value ? "photo" : "")}
            measurements={measurements}
            editMeasurements={editMeasurements}
            presence={touch}
            size={size}
            selectSize={(s) => {
              resize(s);
              prefer(s);
            }}
            sound={sound}
            piper={!health?.eleven && health?.services.Piper === "CONNECTED"}
            conversation={tab === "ai" && !preview}
            layers={layers}
            key={sid}
            sid={sid}
            products={active}
            preview={preview}
            next={() => {
              go("fit");
              track(sid, "select", current.id);
            }}
            reset={() => {
              measure({});
              expand(false);
              pin(undefined);
              wear(false);
              setLayers([]);
            }}
          />
          {!preview && (
            <aside>
              <div className="compactProduct">
                <button
                  onClick={() => {
                    switchTo("shop");
                    expand(true);
                  }}
                >
                  <img alt="" src={current.image} />
                  <span>
                    <b>
                      {current.name} · {size}
                    </b>
                    <small>
                      {money(current.price)} · Zmień produkt lub rozmiar
                    </small>
                  </span>
                  <ChevronUp />
                </button>
                <button
                  className="btn red"
                  onClick={() => add([current], size)}
                >
                  <Plus />
                  Dodaj
                </button>
              </div>
              <nav>
                <button
                  className={tab === "shop" ? "active" : ""}
                  onClick={() => {
                    switchTo("shop");
                    expand(true);
                  }}
                >
                  <Shirt />
                  Kolekcja
                </button>
                <button
                  className={tab === "ai" ? "active" : ""}
                  onClick={() => {
                    switchTo("ai");
                    expand(true);
                  }}
                >
                  <Mic />
                  Stylistka AI
                </button>
                <button
                  className="fold"
                  onClick={() => {
                    switchTo("shop");
                    expand(false);
                  }}
                >
                  <ChevronDown />
                  Powiększ widok
                </button>
              </nav>
              <div className="shop" hidden={tab !== "shop"}>
                <div className="filters">
                  {groups.map((f) => (
                    <button
                      key={f}
                      className={filter === f ? "chosen" : ""}
                      onClick={() => category(f)}
                    >
                      {f}
                    </button>
                  ))}
                  {visible.length > 3 && (
                    <div className="portraitOnly rackArrows">
                      <button
                        aria-label="Poprzednie produkty"
                        className="circle"
                        onClick={() => pageProducts(-1)}
                      >
                        <ChevronLeft />
                      </button>
                      <button
                        aria-label="Następne produkty"
                        className="circle"
                        onClick={() => pageProducts(1)}
                      >
                        <ChevronRight />
                      </button>
                    </div>
                  )}
                </div>
                <div className="gridlist" ref={rack}>
                  {visible.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => select(p)}
                      aria-label={"Przymierz " + p.name}
                      aria-pressed={current.id === p.id}
                      className={current.id === p.id ? "chosen" : ""}
                    >
                      <img src={p.image} alt="" />
                      <b>{p.name}</b>
                      <small>
                        {money(p.price)} {p.isDemo ? "· DEMO PRODUCT" : ""}
                      </small>
                      <span>
                        {current.id === p.id ? <Check /> : "Przymierz"}
                      </span>
                    </button>
                  ))}
                </div>
                <section className="selection">
                  <div className="between">
                    <b>{current.name}</b>
                    <b>{money(current.price)}</b>
                  </div>
                  <small className="description">
                    {current.isDemo ? "DEMO PRODUCT · " : ""}
                    {current.description}
                  </small>
                  <div className="sizes">
                    <b className="portraitOnly">Rozmiar</b>
                    {current.availableSizes.map((s) => (
                      <button
                        className={size === s ? "chosen" : ""}
                        key={s}
                        onClick={() => {
                          resize(s);
                          if (current.model3D) prefer(s);
                        }}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                  {current.model3D ? (
                    <button
                      className="measureLink"
                      onClick={editMeasurements}
                      aria-pressed={withMeasures}
                    >
                      <span>
                        <Shirt />
                        Dobierz rozmiar
                      </span>
                      <span>
                        {suggestions.sizes.length
                          ? "Tabela · " + suggestions.sizes.join(" lub ")
                          : profile.cut || "Rozmiar i krój"}{" "}
                        <ChevronRight />
                      </span>
                    </button>
                  ) : (
                    <small>
                      Rozmiary katalogowe · dostępność sprawdź w sklepie
                    </small>
                  )}
                  {(outfit || layers.length > 0) && (
                    <small>
                      Podgląd zestawu ·{" "}
                      {[current, ...layers].map((p) => p.name).join(" + ")}.
                      Widać zewnętrzną warstwę stroju.
                    </small>
                  )}
                  {compare && (
                    <small>
                      Porównujesz z: {compare.name}. Wybierz inny produkt.
                    </small>
                  )}
                  <div className="actions">
                    <button
                      className="btn light"
                      onClick={() => {
                        wear(false);
                        setLayers([]);
                        pin(compare ? undefined : current);
                      }}
                    >
                      <Columns2 />
                      {compare ? "Wyłącz" : "Porównaj"}
                    </button>
                    <button
                      className="btn red"
                      onClick={() => add([current], size)}
                    >
                      <Plus /> Dodaj do zestawu
                    </button>
                  </div>
                </section>
              </div>
              <div className="chatWrap" hidden={tab !== "ai"}>
                <Stylist
                  eleven={!!health?.eleven}
                  voiceContext={voiceContext}
                  execute={execute}
                  touch={touch}
                  initialCut={profile.cut}
                  sid={sid}
                  list={list}
                  selected={[current.id, ...cart.map((i) => i.id)]}
                  select={(p) => {
                    select(p);
                    category("Wszystko");
                    switchTo("shop");
                  }}
                  display={(p) => {
                    choose(p);
                    resize(sizeFor(p, preferred || "M"));
                    wear(false);
                    setLayers([]);
                    pin(undefined);
                    category("Wszystko");
                  }}
                  add={add}
                  active={tab === "ai" && !modal}
                  sound={sound}
                  piper={
                    !health?.eleven && health?.services.Piper === "CONNECTED"
                  }
                  voiceChecked={!!health}
                  whisper={health?.services.Whisper === "CONNECTED"}
                  connected={connected}
                  setConnected={status}
                  preferred={preferred}
                  setPreferred={(s) => {
                    prefer(s);
                    resize(sizeFor(current, s));
                  }}
                />
              </div>
            </aside>
          )}
        </main>
      )}
      {stage === "end" && (
        <main className="complete">
          <Check />
          <h2>Do zobaczenia!</h2>
          <p>Sesja zakończona. Dziękujemy za wspólne przymierzanie.</p>
          <button className="btn red" onClick={() => start()}>
            Rozpocznij nową sesję <ArrowRight />
          </button>
          <button className="plain" onClick={() => go("home")}>
            <ArrowLeft /> Strona główna
          </button>
        </main>
      )}
      {modal && modal !== "photo" && (
        <Modal close={() => show("")}>
          {modal === "fitChoice" && (
            <QuickFit
              ai={false}
              initial={{
                ...profile,
                size: preferred || profile.size,
                height: measurements.height?.toString() || "",
              }}
              back={() => show("")}
              advanced={() => show("measurements")}
              submit={(v) => {
                setProfile(v);
                const next = { ...measurements };
                if (v.height) next.height = Number(v.height);
                else delete next.height;
                measure(next);
                if (v.size) {
                  prefer(v.size);
                  const selected = sizeFor(current, v.size);
                  resize(selected);
                  if (selected !== v.size)
                    notify(
                      "Brak rozmiaru " +
                        v.size +
                        ". Pokazuję " +
                        selected +
                        ".",
                    );
                } else prefer("");
                show("");
              }}
            />
          )}
          {modal === "measurements" && (
            <MeasurementForm
              saved={measurements}
              product={current}
              apply={(values, selected) => {
                measure(values);
                if (selected) {
                  resize(selected);
                  prefer(selected);
                }
                show("");
                notify(
                  Object.keys(values).length
                    ? selected
                      ? "Wybrano rozmiar " + selected
                      : "Wymiary zastosowane"
                    : "Wymiary usunięte",
                );
              }}
            />
          )}
          {modal === "help" && (
            <div className="guide">
              <h2>Jak to działa?</h2>
              <p>
                <Camera />
                Wybierz produkt lub rozmowę ze stylistką. Uzupełnij opcjonalny
                formularz. Włącz kamerę lub wczytaj zdjęcie od głowy do bioder.
                „Zrób zdjęcie” uruchamia odliczanie. Tylko po wybraniu „Pokaż
                kod QR” zdjęcie trafi na serwer. Link działa do 2 minut.
              </p>
              <p>
                <ScanLine />
                Wybierz koszulkę i obróć się. „Skan 3D” pokaże plecy i pomoże
                dobrać rozmiar. W „Dobierz rozmiar” wystarczy wybrać rozmiar z
                metki i ulubiony krój.
              </p>
              <p>
                <Sparkles />
                Podaj stylistce okazję i budżet. Mikrofon włącza się tylko po
                dotknięciu jego ikony.{" "}
                {health?.eleven
                  ? "Podczas rozmowy ElevenLabs przetwarza głos, wpisane wiadomości i wybór stroju. Nie otrzymuje obrazu z kamery, wzrostu ani wagi z formularza."
                  : import.meta.env.VITE_HOSTED === "true"
                    ? "Rozpoznawanie mowy zależy od przeglądarki. Jeśli wymaga usługi zewnętrznej, najpierw poprosimy o zgodę."
                    : "Nagranie trafia do lokalnej usługi rozpoznawania mowy."}
              </p>
              <p>
                <QrCode />
                Dodaj produkty do zestawu i zeskanuj kod telefonem. Zakup jest
                demonstracyjny.
              </p>
              <button className="btn dark" onClick={() => show("")}>
                Rozumiem
              </button>
            </div>
          )}
          {modal === "end" && (
            <>
              <h2>Zakończyć sesję?</h2>
              <p>Twój zestaw i rozmowa znikną z kiosku.</p>
              <button className="btn red" onClick={end}>
                Zakończ sesję
              </button>
            </>
          )}
          {modal === "cart" && (
            <Cart
              tryOutfit={tryOutfit}
              sid={sid}
              items={cart}
              change={(items) => {
                wear(false);
                setLayers([]);
                change(items);
              }}
              close={() => {
                show("");
                go("fit");
                switchTo("shop");
              }}
              done={end}
            />
          )}
        </Modal>
      )}
      {notice && <div role="status">{notice}</div>}
    </div>
  );
}
function App() {
  const path = location.pathname;
  const [list, set] = useState<Product[]>(),
    [error, fail] = useState(false);
  const photo = path === "/photo";
  const mobile = path.startsWith("/checkout/");
  useEffect(() => {
    if (!mobile && !photo)
      api<Product[]>("products")
        .then(set)
        .catch(() => fail(true));
  }, []);
  if (photo)
    return (
      <>
        <header>
          <Brand />
        </header>
        <PhotoDownload />
      </>
    );
  if (mobile)
    return (
      <>
        <header>
          <Brand />
        </header>
        <Mobile token={path.split("/")[2]} />
      </>
    );
  if (!list)
    return (
      <div className="complete">
        <Brand />
        {error ? (
          <button className="btn dark" onClick={() => location.reload()}>
            Spróbuj ponownie
          </button>
        ) : (
          "Ładowanie kolekcji…"
        )}
      </div>
    );
  if (path === "/admin")
    return (
      <>
        <header>
          <Brand />
        </header>
        <Admin list={list} />
      </>
    );
  return <Kiosk list={list} />;
}
// Preview the real kiosk viewport on a landscape laptop without changing the app's camera coordinates.
function KioskPreview() {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    function fit() {
      const scale = Math.min(
        window.innerWidth / 1080,
        window.innerHeight / 1920,
      );
      if (frame.current) frame.current.style.transform = "scale(" + scale + ")";
    }
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  return (
    <main className="devicePreview">
      <iframe
        ref={frame}
        title="ONME · Kiosk 9:16"
        src={
          "/?" +
          new URLSearchParams(
            [...new URLSearchParams(location.search)].filter(
              ([k]) => k === "fps" || k === "msaa",
            ),
          ).toString()
        }
        allow="camera; microphone; fullscreen; autoplay"
      />
    </main>
  );
}
const emulate =
  location.pathname === "/" &&
  new URLSearchParams(location.search).get("kiosk") === "1";
createRoot(document.getElementById("root")!).render(
  emulate ? <KioskPreview /> : <App />,
);

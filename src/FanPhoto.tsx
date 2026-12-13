import { useEffect, useRef, useState, type RefObject } from "react";
import {
  Camera,
  Check,
  Clock3,
  Download,
  ImageOff,
  LoaderCircle,
  QrCode,
  RotateCcw,
  Smartphone,
  X,
} from "lucide-react";

type Ticket = { token: string; qr: string; ttl: number };
function revoke(token: string) {
  void fetch("/api/photos/revoke", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
    keepalive: true,
  }).catch(() => {
    /* Server expiry still applies if the kiosk lost its network. */
  });
}
function useImage(file?: Blob) {
  const [url, set] = useState("");
  useEffect(() => {
    if (!file) {
      set("");
      return;
    }
    const src = URL.createObjectURL(file);
    set(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return url;
}

function capture(canvas: HTMLCanvasElement) {
  // Copy the composited AR pixels before another camera frame can arrive.
  const scale = Math.min(1, 2048 / Math.max(canvas.width, canvas.height));
  const copy = document.createElement("canvas");
  copy.width = Math.round(canvas.width * scale);
  copy.height = Math.round(canvas.height * scale);
  copy.getContext("2d")!.drawImage(canvas, 0, 0, copy.width, copy.height);
  return new Promise<Blob>((resolve, reject) =>
    copy.toBlob(
      (image) => (image ? resolve(image) : reject()),
      "image/jpeg",
      0.95,
    ),
  );
}

export function FanPhoto({
  canvas,
  live,
  ready,
  close,
}: {
  canvas: RefObject<HTMLCanvasElement | null>;
  live: boolean;
  ready: boolean;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [counter, count] = useState(live ? 3 : 0);
  const [image, setImage] = useState<Blob>();
  const preview = useImage(image);
  const [error, fail] = useState("");
  const [pending, wait] = useState(false);
  const [code, setCode] = useState<Ticket>();
  const [remaining, tick] = useState(0);
  const active = useRef(true);
  const current = useRef("");
  const canCapture = useRef(ready);
  canCapture.current = ready;
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const clear = () => {
      active.current = false;
      if (current.current) revoke(current.current);
      current.current = "";
    };
    window.addEventListener("pagehide", clear);
    return () => {
      clear();
      window.removeEventListener("pagehide", clear);
      node.close();
    };
  }, []);
  useEffect(() => {
    if (counter > 0) {
      const timer = setTimeout(() => count(counter - 1), 1000);
      return () => clearTimeout(timer);
    }
    const frame = canvas.current;
    if (
      !frame ||
      !canCapture.current ||
      !["2d", "3d", "accessory"].includes(frame.dataset.mode ?? "")
    ) {
      fail("Nie widać całego stroju. Wróć do lustra i spróbuj ponownie.");
      return;
    }
    capture(frame)
      .then((file) => {
        if (active.current) setImage(file);
      })
      .catch(() => fail("Nie udało się zrobić zdjęcia."));
  }, [counter, canvas]);

  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!code) return;
    const until = Date.now() + code.ttl * 1000;
    const timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      tick(left);
      if (!left) closeRef.current();
    }, 250);
    return () => clearInterval(timer);
  }, [code]);
  async function share() {
    if (!image || pending || code) return;
    wait(true);
    fail("");
    try {
      const response = await fetch("/api/photos", {
        method: "POST",
        body: image,
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) {
        const info = await response.json();
        fail(info.detail || "Nie udało się utworzyć kodu.");
        return;
      }
      const result: Ticket = await response.json();
      if (!active.current) {
        revoke(result.token);
        return;
      }
      current.current = result.token;
      tick(result.ttl);
      setCode(result);
    } catch {
      fail("Nie udało się pobrać kodu. Sprawdź połączenie i spróbuj ponownie.");
    } finally {
      if (active.current) wait(false);
    }
  }
  const taking = counter > 0 || (!preview && !error);
  return (
    <dialog
      ref={dialog}
      aria-label="Zdjęcie kibica"
      className={"fanDialog" + (taking ? " taking" : "")}
      onCancel={close}
    >
      {taking ? (
        <div className="shutter">
          <strong aria-live="assertive">{counter || <Camera />}</strong>
          <button className="btn dark" onClick={close}>
            Anuluj
          </button>
        </div>
      ) : (
        <>
          <div className="fanHead">
            <div className="fanTag">
              <span className="flag" />
              Zdjęcie kibica
            </div>
            <button
              className="circle"
              aria-label="Zamknij zdjęcie"
              onClick={close}
            >
              <X />
            </button>
          </div>
          {code ? (
            <div className="fanContent fanTransfer">
              <img
                className="fanQR"
                src={code.qr}
                alt="Kod QR do pobrania zdjęcia"
              />
              <div className="fanInfo">
                <h2>Zeskanuj kod telefonem</h2>
                <p>Otwórz link w aparacie i wybierz „Pobierz zdjęcie”.</p>
                <div className="fanTime">
                  <Clock3 /> Kod wygaśnie za {Math.floor(remaining / 60)}:
                  {String(remaining % 60).padStart(2, "0")}
                </div>
                <small>
                  Każdy z kodem może otworzyć zdjęcie. Zamknij kod po pobraniu.
                </small>
                <button className="btn red" onClick={close}>
                  <Check />
                  Gotowe, zamknij kod
                </button>
              </div>
            </div>
          ) : (
            <div className="fanContent">
              {preview ? (
                <img
                  className="fanFrame"
                  src={preview}
                  alt="Twój kadr z przymiarki"
                />
              ) : (
                <ImageOff />
              )}
              <div className="fanInfo">
                <h2>{image ? "Twój kadr" : "Spróbuj ponownie"}</h2>
                {image && (
                  <p>
                    Po wybraniu „Pokaż kod QR” wyślemy to zdjęcie na serwer.
                    Link działa do zamknięcia kodu, maksymalnie 2 minuty.
                  </p>
                )}
                {error && <p role="alert">{error}</p>}
                {image && (
                  <button
                    className="btn red"
                    disabled={pending}
                    onClick={share}
                  >
                    {pending ? (
                      <>
                        <LoaderCircle className="fanSpinner" />
                        Tworzę kod…
                      </>
                    ) : (
                      <>
                        <QrCode />
                        Pokaż kod QR
                      </>
                    )}
                  </button>
                )}
                <button className="btn light" onClick={close}>
                  <RotateCcw />
                  Wróć do lustra
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </dialog>
  );
}

export function PhotoDownload() {
  const [image, set] = useState<Blob>();
  const [error, fail] = useState("");
  const url = useImage(image);
  useEffect(() => {
    const token = location.hash.slice(1);
    // Remove the capability from the address bar and history.
    history.replaceState(null, "", location.pathname);
    const controller = new AbortController();
    async function load() {
      const gone =
        "Kod wygasł lub został zamknięty. Zeskanuj nowy kod na stanowisku.";
      if (!/^\d{10}\.[0-9a-f]{64}$/.test(token)) {
        fail(gone);
        return;
      }
      try {
        const res = await fetch("/api/photos/read", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
          signal: controller.signal,
          cache: "no-store",
        });
        if (res.status === 410) {
          fail(gone);
          return;
        }
        if (!res.ok || res.headers.get("content-type") !== "image/jpeg")
          throw Error();
        set(await res.blob());
      } catch {
        if (!controller.signal.aborted)
          fail(
            "Nie udało się otworzyć zdjęcia. Sprawdź sieć i ponownie zeskanuj kod.",
          );
      }
    }
    void load();
    return () => controller.abort();
  }, []);
  return (
    <main className="fanPhone">
      <div className="fanTag">
        <span className="flag" />
        Zdjęcie kibica
      </div>
      {error ? (
        <>
          <ImageOff />
          <h2>Zdjęcie niedostępne</h2>
          <p role="alert">{error}</p>
        </>
      ) : url ? (
        <>
          <h2>Twój kadr z meczu</h2>
          <img
            className="fanFrame"
            src={url}
            alt="Kibic w przymierzonym stroju"
          />
          <a className="btn red" download="ONME.jpg" href={url}>
            <Download />
            Pobierz zdjęcie
          </a>
          <small>
            <Smartphone />
            Możesz też przytrzymać zdjęcie i zapisać je w galerii.
          </small>
        </>
      ) : (
        <p aria-live="polite">Ładowanie zdjęcia…</p>
      )}
    </main>
  );
}

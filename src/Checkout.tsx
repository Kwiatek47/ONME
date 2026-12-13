import { useEffect, useState } from "react";
import {
  Check,
  Trash2,
  ArrowUpRight,
  ShoppingBag,
  QrCode,
  Minus,
  Plus,
} from "lucide-react";
import { api, money, type Checkout, type Item } from "./lib";
export function Lines({
  items,
  change,
  store = false,
}: {
  items: Item[];
  change?: (items: Item[]) => void;
  store?: boolean;
}) {
  return (
    <div className="lines">
      {items.map(({ product: p, qty, size }, i) => {
        function edit(data: Partial<Item>) {
          change?.(
            items.map((item, k) => (k === i ? { ...item, ...data } : item)),
          );
        }
        return (
          <div className="line" key={i}>
            <img src={p.image} alt="" />
            <div>
              <b>{p.name}</b>
              {p.isDemo && <small>DEMO PRODUCT</small>}
              {change ? (
                <div className="adjust">
                  <select
                    aria-label={"Rozmiar " + p.name}
                    value={size}
                    onChange={(e) => edit({ size: e.target.value })}
                  >
                    {p.availableSizes.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                  <button
                    aria-label="Zmniejsz"
                    disabled={qty <= 1}
                    onClick={() => edit({ qty: qty - 1 })}
                  >
                    <Minus />
                  </button>
                  {qty}
                  <button
                    aria-label="Zwiększ"
                    disabled={qty >= 20}
                    onClick={() => edit({ qty: qty + 1 })}
                  >
                    <Plus />
                  </button>
                </div>
              ) : (
                <small>
                  Rozmiar {size} · {qty} szt.
                </small>
              )}
              {store && !p.isDemo && (
                <a href={p.productUrl} target="_blank" rel="noreferrer">
                  Zobacz w R-GOL <ArrowUpRight size={14} />
                </a>
              )}
            </div>
            <div>
              <b>{money(p.price * qty)}</b>
              {change && (
                <button
                  className="remove"
                  aria-label="Usuń"
                  onClick={() => change(items.filter((_, k) => k !== i))}
                >
                  <Trash2 size={18} />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
export function Cart({
  sid,
  items,
  change,
  close,
  done,
  tryOutfit,
}: {
  tryOutfit: () => void;
  sid: string;
  items: Item[];
  change: (it: Item[]) => void;
  close: () => void;
  done: () => void;
}) {
  const [order, set] = useState<Checkout>(),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  async function create() {
    wait(true);
    fail("");
    try {
      const payload = {
        sid,
        items: items.map(({ id, size, qty }) => ({ id, size, qty })),
      };
      await api("cart", payload);
      set(await api<Checkout>("checkout/session", payload));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (!order) return;
    let alive = true;
    const t = setInterval(
      () =>
        api<Checkout>("checkout/" + order.token)
          .then((r) => {
            if (alive && r.paid) done();
          })
          .catch(() => {
            if (alive) fail("Sprawdź połączenie lub wygeneruj nowy kod.");
          }),
      2000,
    );
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [order]);
  return (
    <div className={"cart " + (order ? "hasQR" : "")}>
      <section>
        <h2>{order ? "Twój outfit jest gotowy." : "Twój zestaw"}</h2>
        {!items.length ? (
          <div className="empty">
            <ShoppingBag />
            Twój zestaw jest pusty.
          </div>
        ) : (
          <>
            <Lines
              items={order?.items || items}
              change={order ? undefined : change}
            />
            <div className="between total">
              <span>Razem</span>
              <b>
                {money(
                  order?.total ??
                    items.reduce((a, it) => a + it.product.price * it.qty, 0),
                )}
              </b>
            </div>
            {!order && (
              <button className="btn red" onClick={create} disabled={busy}>
                <QrCode /> Przejdź do zakupu
              </button>
            )}
            {!order && items.length > 1 && (
              <button className="btn dark" onClick={tryOutfit}>
                Przymierz zestaw
              </button>
            )}
          </>
        )}
        <button
          className="btn light"
          onClick={() => {
            fail("");
            order ? set(undefined) : close();
          }}
        >
          {order ? "Edytuj zestaw" : "Wróć do kolekcji"}
        </button>
        {error && <p role="alert">{error}</p>}
      </section>
      {order && (
        <section className="qr">
          <h3>Zeskanuj kod i przejdź do zakupu.</h3>
          <a href={order.url} target="_blank" rel="noreferrer">
            <img src={order.qr} alt="Kod QR do zakupu" />
          </a>
          <small>
            Połącz telefon z tą samą siecią Wi-Fi. Zakup demonstracyjny, bez
            opłat.
          </small>
          <small>{new URL(order.url).host}</small>
          <button className="btn dark" onClick={done}>
            Zakończ sesję
          </button>
        </section>
      )}
    </div>
  );
}
export function Mobile({ token }: { token: string }) {
  const [order, set] = useState<Checkout>(),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  useEffect(() => {
    api<Checkout>("checkout/" + token + "?opened=true")
      .then(set)
      .catch((e) => fail(e.message));
  }, [token]);
  async function pay() {
    if (!order) return;
    wait(true);
    fail("");
    try {
      await api("checkout/" + token + "/complete", {});
      set({ ...order, paid: true });
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <main className="mobile">
      {order?.paid ? (
        <div className="complete">
          <Check />
          <h2>Dziękujemy!</h2>
          <p>Zamówienie demonstracyjne potwierdzone. Nie pobrano pieniędzy.</p>
        </div>
      ) : order ? (
        <>
          <h2>Twój zestaw</h2>
          <Lines items={order.items} store />
          <div className="between total">
            Razem <b>{money(order.total)}</b>
          </div>
          <p>
            To symulacja płatności. Nie pobierzemy pieniędzy ani nie wyślemy
            produktów.
          </p>
          <button disabled={busy} className="btn red" onClick={pay}>
            Potwierdź zakup demo
          </button>
          <small>
            Linki otwierają karty produktów w sklepie. Zestaw nie przenosi się
            do koszyka R-GOL. Ceny i dostępność mogą się zmienić.
          </small>
        </>
      ) : (
        !error && "Ładowanie…"
      )}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}

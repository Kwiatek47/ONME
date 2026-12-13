import { useState, useEffect } from "react";
import { cats, api, money, type Product, type Health } from "./lib";
type Stats = {
  counts: Record<string, number>;
  purchases: number;
  total: number;
  average: number;
  conversion: number;
  qrConversion: number;
  ranks: Record<string, Record<string, number>>;
  categories: Record<string, number>;
};
export default function Admin({ list }: { list: Product[] }) {
  const [stats, set] = useState<Stats>(),
    [pin, key] = useState(""),
    [error, fail] = useState(""),
    [health, check] = useState<Health>();
  async function refresh() {
    fail("");
    try {
      const r = await fetch("/api/analytics/summary", {
        headers: { "X-Admin-Pin": pin },
      });
      if (!r.ok) throw Error("Sprawdź PIN administratora.");
      set(await r.json());
      check(await api("health"));
    } catch (e) {
      fail((e as Error).message);
    }
  }
  useEffect(() => {
    if (stats) {
      const t = setInterval(refresh, 20000);
      return () => clearInterval(t);
    }
  }, [stats]);
  return (
    <main className="admin">
      <h2>Panel stanowiska</h2>
      {!stats ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void refresh();
          }}
        >
          <input
            type="password"
            placeholder="PIN administratora"
            value={pin}
            onChange={(e) => key(e.target.value)}
          />
          <button className="btn dark">Wejdź</button>
        </form>
      ) : (
        <>
          <button className="btn dark" onClick={refresh}>
            Odśwież
          </button>
          <h3>Diagnostyka</h3>
          {health?.eleven && <p>ElevenLabs · Głos dostępny dla wszystkich</p>}
          <div className="metrics">
            {Object.entries(health?.services || {}).map(([k, v]) => (
              <div key={k}>
                {k} {k === "Ollama" && health?.model}
                <b className={v === "CONNECTED" ? "ok" : ""}>{v}</b>
              </div>
            ))}
          </div>
          <p>
            Adres kiosku i QR · {health?.publicUrl || "Ustaw PUBLIC_APP_URL"}
          </p>
          <h3>Sesje i zakupy demo</h3>
          <div className="metrics">
            {Object.entries({
              Sesje: stats.counts.start,
              "Sesje przymierzalni": stats.counts.try,
              Rozmowy: stats.counts.chat,
              "Rekomendacje zestawów": stats.counts.outfit,
              "Kody QR": stats.counts.qr,
              "Otwarcia zamówień": stats.counts.open,
              Zakupy: stats.purchases,
              Wartość: money(stats.total),
              "Średnia wartość": money(stats.average),
              Konwersja: stats.conversion + "%",
              "Konwersja QR": stats.qrConversion + "%",
            }).map(([key, v]) => (
              <div key={key}>
                {key}
                <b>{v || 0}</b>
              </div>
            ))}
          </div>
          {Object.entries({ ...stats.ranks, categories: stats.categories }).map(
            ([key, rank]) => (
              <section key={key}>
                <h3>
                  {key === "try"
                    ? "Przymiarki"
                    : key === "select"
                      ? "Wybory"
                      : "Kategorie"}
                </h3>
                {Object.entries(rank)
                  .sort((a, b) => b[1] - a[1])
                  .map(([id, v]) => (
                    <div className="between" key={id}>
                      {(key === "categories"
                        ? cats[id]
                        : list.find((p) => p.id === id)?.name) || id}
                      <b>{v}</b>
                    </div>
                  ))}
              </section>
            ),
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </main>
  );
}

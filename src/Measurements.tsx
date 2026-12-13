import { useState, useRef } from "react";
import { Check, ChevronRight, Delete, LockKeyhole, Trash2 } from "lucide-react";
import type { Product } from "./lib";
import { advice, chestEase, type Measurements } from "./sizing";
import "./measurements.css";

type Field = keyof Measurements;
const fields = [
  {
    id: "chest",
    label: "Klatka piersiowa",
    min: 50,
    max: 190,
    hint: "Jeśli znasz obwód klatki lub biustu, wpisz go w centymetrach.",
  },
  {
    id: "waist",
    label: "Talia",
    min: 35,
    max: 180,
    hint: "Możesz pominąć talię, jeśli nie znasz obwodu.",
  },
  {
    id: "height",
    label: "Wzrost",
    min: 100,
    max: 230,
    hint: "Wpisz swój wzrost bez butów.",
  },
] as const;
function Figure({ part }: { part: Field }) {
  return (
    <svg
      className="measureFigure"
      aria-hidden="true"
      viewBox="0 0 174 290"
      fill="none"
    >
      <path
        d="M75 41c-5-6-8-20-4-27 4-11 25-11 30 0 4 9 2 22-4 28l2 8 24 11q6 4 7 14l5 37 10 54-3 13-6 2-4-20-11-34-8-36-5 25 4 37-12 107 8 11q2 6-4 6H89l-2-100h-3l-2 100H65q-5-1-2-6l9-11-12-107 4-37-4-25-9 36-11 34-4 20-6-2-3-13 10-54 5-37q1-9 8-14l24-11Z"
        fill="#fff"
        stroke="#bbc0ca"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="M60 91l2-12m51 12-2-12M63 56q22 22 46 0"
        stroke="#d4d7de"
        strokeWidth="1.7"
      />
      <g stroke="var(--red)" strokeLinecap="round" strokeWidth="3.3">
        {part === "height" ? (
          <path d="M12 7v270M6 7h15m-15 270h15" />
        ) : (
          <g
            transform={
              part === "chest"
                ? "translate(86,86)"
                : "translate(86,119) scale(.86,1)"
            }
          >
            <path d="M-31 0C-31 9 31 9 31 0" strokeWidth="5" />
            <path
              d="M-31 0C-31 -8 31 -8 31 0"
              strokeDasharray="3 5"
              strokeWidth="2"
            />
          </g>
        )}
      </g>
    </svg>
  );
}

type Props = {
  saved: Measurements;
  product: Product;
  apply: (value: Measurements, size?: string) => void;
};
export function MeasurementForm({ saved, product, apply }: Props) {
  const [draft, setDraft] = useState({ ...saved });
  const [index, focus] = useState(0);
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  const active = fields[index];
  const label = (field: Field) =>
    field === "chest" && product.sizeChart === "nikeWomen"
      ? "Obwód biustu"
      : fields.find((f) => f.id === field)!.label;
  const invalid = fields.find(
    ({ id, min, max }) =>
      draft[id] !== undefined && (draft[id]! < min || draft[id]! > max),
  );
  const { sizes, conflict, outside } = advice(product, draft);
  const ease = chestEase(product, draft.chest);
  const exists = Object.keys(saved).length > 0;
  const ready = !!Object.keys(draft).length && !invalid;
  function put(field: Field, value: string) {
    if (!/^\d{0,3}$/.test(value)) return;
    const next = { ...draft };
    if (!value) delete next[field];
    else next[field] = Number(value);
    setDraft(next);
  }
  function next() {
    const i = (index + 1) % fields.length;
    inputs.current[i]?.focus();
    inputs.current[i]?.select();
  }
  function key(digit: string) {
    const el = inputs.current[index]!;
    const text = el.value;
    const a = el.selectionStart ?? text.length,
      b = el.selectionEnd ?? text.length;
    const start = digit === "" && a === b ? Math.max(0, a - 1) : a;
    const value = text.slice(0, start) + digit + text.slice(b);
    put(active.id, value);
    el.focus({ preventScroll: true });
    const pos = start + digit.length;
    requestAnimationFrame(() => el.setSelectionRange(pos, pos));
  }
  return (
    <div className="measureForm">
      <h2>Znane wymiary</h2>
      <div className="measureSub">
        Wpisz znane wymiary w centymetrach. Pozostałe pola możesz pominąć.
      </div>
      <div className="measureLayout">
        <div>
          <div className="measureGrid">
            <Figure part={active.id} />
            <div className="measureFields">
              {fields.map((f, i) => (
                <label key={f.id} className={index === i ? "editing" : ""}>
                  <span>{label(f.id)}</span>
                  <input
                    ref={(el) => {
                      inputs.current[i] = el;
                    }}
                    value={draft[f.id] ?? ""}
                    maxLength={3}
                    aria-label={label(f.id) + " w cm"}
                    placeholder="—"
                    type="text"
                    inputMode="none"
                    autoComplete="off"
                    autoFocus={i === 0}
                    onFocus={(e) => {
                      focus(i);
                      e.target.select();
                    }}
                    onChange={(e) => put(f.id, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        next();
                      }
                    }}
                  />
                  cm
                </label>
              ))}
            </div>
          </div>
          <div className="measureHint">{active.hint}</div>
        </div>
        <div className="measureKeys" onPointerDown={(e) => e.preventDefault()}>
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, "delete", 0, "next"].map((digit) => (
            <button
              key={digit}
              className={digit === "next" ? "dark" : ""}
              aria-label={
                digit === "delete"
                  ? "Usuń cyfrę"
                  : digit === "next"
                    ? "Następny wymiar"
                    : String(digit)
              }
              onClick={() =>
                digit === "next"
                  ? next()
                  : key(digit === "delete" ? "" : String(digit))
              }
            >
              {digit === "delete" ? (
                <Delete />
              ) : digit === "next" ? (
                <ChevronRight />
              ) : (
                digit
              )}
            </button>
          ))}
        </div>
      </div>
      <div className="measureAdvice" aria-live="polite">
        {invalid ? (
          <span>
            {label(invalid.id)} · wpisz {invalid.min}–{invalid.max} cm lub usuń
            wartość.
          </span>
        ) : outside ? (
          <span>Wymiar poza dostępną tabelą. Sprawdź wymiary w sklepie.</span>
        ) : sizes.length ? (
          <>
            <b>
              {product.name} · {sizes.join(" lub ")}
            </b>
            <span>
              {conflict
                ? "Talia wskazuje inny zakres. Dla tego kroju Nike zaleca wybrać rozmiar według " +
                  (product.sizeChart === "nikeWomen" ? "biustu." : "klatki.")
                : draft.chest === undefined
                  ? "Sugestia według talii. Sprawdź też obwód klatki."
                  : "Orientacyjny rozmiar według tabeli Nike."}
            </span>
            {ease.length > 0 && (
              <div className="chestEase">
                <span>Obwód koszulki pod pachami minus Twój obwód</span>
                <div>
                  {ease.map(({ size, cm, estimated }) => (
                    <span
                      key={size}
                      className={sizes.includes(size) ? "suggested" : ""}
                    >
                      <strong>{size}</strong> {estimated ? "≈ " : ""}
                      {cm > 0 ? "+" : ""}
                      {cm.toLocaleString("pl-PL")} cm
                    </span>
                  ))}
                </div>
                {ease.some((e) => e.estimated) && (
                  <small>≈ Szacunek kroju bez uwzględnienia rozciągania.</small>
                )}
              </div>
            )}
          </>
        ) : product.sizeChart ? (
          "Do podpowiedzi rozmiaru wpisz obwód klatki lub talii."
        ) : (
          "Wymiary zmienią podgląd 3D. Dla tego produktu brakuje tabeli rozmiarów."
        )}
      </div>
      <div className="measureChoices">
        {ready &&
          sizes.map((s) => (
            <button key={s} onClick={() => apply(draft, s)} className="btn red">
              <Check /> Wybierz {s}
            </button>
          ))}
        <button
          className={"btn " + (sizes.length && ready ? "light" : "red")}
          disabled={!ready}
          onClick={() => apply(draft)}
        >
          {sizes.length && ready ? "Tylko wymiary" : "Zastosuj wymiary"}
        </button>
      </div>
      <div className="measurePrivacy">
        <LockKeyhole /> Tylko na tym urządzeniu, do końca sesji.
        {exists && (
          <button className="plain" onClick={() => apply({})}>
            <Trash2 /> Usuń wymiary
          </button>
        )}
      </div>
    </div>
  );
}

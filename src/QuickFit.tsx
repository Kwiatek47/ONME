import { CutGuide } from "./CutGuide";
import { useState, useRef } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Delete,
  LockKeyhole,
  Mic,
  Shirt,
  Check,
} from "lucide-react";
export type Profile = {
  height: string;
  weight: string;
  gender: string;
  size: string;
  cut: string;
};
export const emptyProfile: Profile = {
  height: "",
  weight: "",
  gender: "",
  size: "",
  cut: "",
};
export default function QuickFit({
  ai,
  initial,
  advanced,
  back,
  submit,
}: {
  ai: boolean;
  initial?: Profile;
  advanced?: () => void;
  back: () => void;
  submit: (v: Profile) => void;
}) {
  const [v, set] = useState(initial ?? emptyProfile);
  const [more, toggle] = useState(false);
  const [keypad, pad] = useState(false);
  const [active, focus] = useState<"height" | "weight">("height");
  const inputs = useRef<Partial<Record<typeof active, HTMLInputElement>>>({});
  const invalid =
    v.height && (+v.height < 100 || +v.height > 230)
      ? "Podaj wzrost od 100 do 230 cm."
      : v.weight && (+v.weight < 20 || +v.weight > 300)
        ? "Podaj wagę od 20 do 300 kg."
        : "";
  function digit(d: string) {
    const input = inputs.current[active]!;
    const old = v[active];
    const start = input.selectionStart ?? old.length;
    const end = input.selectionEnd ?? start;
    const from = d === "⌫" && start === end ? Math.max(0, start - 1) : start;
    const insert = d === "⌫" ? "" : d;
    const next = old.slice(0, from) + insert + old.slice(end);
    if (next.length > 3) return;
    const caret = from + insert.length;
    set({ ...v, [active]: next });
    input.focus({ preventScroll: true });
    input.setSelectionRange(caret, caret);
    requestAnimationFrame(() => input.setSelectionRange(caret, caret));
  }
  function choices(key: "size" | "gender" | "cut", options: string[]) {
    return (
      <div className={"options " + key}>
        {options.map((s, i) => (
          <button
            key={s}
            aria-pressed={v[key] === s}
            onClick={() => set({ ...v, [key]: v[key] === s ? "" : s })}
          >
            {key === "cut" && (
              <>
                <CutGuide index={i} />
                {v.cut === s && <Check />}
              </>
            )}
            {s}
          </button>
        ))}
      </div>
    );
  }
  return (
    <main className="quick">
      <div className="quickInner">
        <div className="between">
          <button className="plain" onClick={back}>
            <ArrowLeft /> Wróć
          </button>
          <b>
            {ai ? <Mic /> : <Shirt />}
            {ai ? "Stylistka AI" : "Kolekcja 2026"}
          </b>
        </div>
        <h1>
          <i className="slashes" />
          Dopasuj <em>koszulkę</em>
        </h1>
        <p>
          Wystarczy rozmiar z metki ulubionego T-shirtu. Możesz też pominąć ten
          krok.
        </p>
        <div className={more || keypad ? "quickBody more" : "quickBody simple"}>
          <section>
            <h3>Jaki rozmiar T-shirtu zwykle nosisz?</h3>
            {choices("size", ["XS", "S", "M", "L", "XL", "XXL", "XXXL"])}
            <h3>Który krój wolisz?</h3>
            {choices("cut", ["Dopasowany", "Regular", "Swobodny"])}
          </section>
          <section>
            <div className="metrics">
              {(["height", "weight"] as const)
                .filter((k) => more || k === "weight")
                .map((k) => {
                  const label = k === "height" ? "Wzrost" : "Waga";
                  return (
                    <label key={k}>
                      {label} {k === "weight" && <small>(opcjonalnie)</small>}
                      <span
                        className={
                          (more || keypad) && active === k ? "editing" : ""
                        }
                      >
                        <input
                          aria-label={label}
                          ref={(el) => {
                            inputs.current[k] = el ?? undefined;
                          }}
                          value={v[k]}
                          onClick={() => {
                            if (!more) pad(true);
                          }}
                          onFocus={(e) => {
                            if (!more) pad(true);
                            focus(k);
                            e.target.select();
                          }}
                          onChange={(e) => {
                            if (/^\d{0,3}$/.test(e.target.value))
                              set({ ...v, [k]: e.target.value });
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              if (k === "height")
                                inputs.current.weight?.focus();
                              else if (!invalid) submit(v);
                            }
                          }}
                          inputMode="none"
                          autoComplete="off"
                          placeholder={k === "height" ? "175" : "70"}
                        />
                        {k === "height" ? "cm" : "kg"}
                      </span>
                    </label>
                  );
                })}
            </div>
            {(more || keypad) && (
              <div className="digits">
                {[..."1234567890", "⌫", "→"].map((d) => (
                  <button
                    key={d}
                    aria-label={
                      d === "⌫"
                        ? "Usuń cyfrę"
                        : d === "→"
                          ? more
                            ? "Zmień pole"
                            : "Gotowe"
                          : d
                    }
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() =>
                      d === "→"
                        ? !more
                          ? pad(false)
                          : inputs.current[
                              active === "height" ? "weight" : "height"
                            ]?.focus()
                        : digit(d)
                    }
                  >
                    {d === "⌫" ? (
                      <Delete />
                    ) : d === "→" ? (
                      more ? (
                        <ArrowRight />
                      ) : (
                        <Check />
                      )
                    ) : (
                      d
                    )}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              className="moreFit"
              aria-expanded={more}
              onClick={() => {
                toggle(!more);
                pad(false);
                focus(!more ? "height" : "weight");
              }}
            >
              {more ? "Ukryj" : "Pokaż"} dodatkowe dane
              <span aria-hidden="true">{more ? "−" : "+"}</span>
            </button>
            {more && (
              <>
                <h3>Płeć</h3>
                {choices("gender", [
                  "Kobieta",
                  "Mężczyzna",
                  "Wolę nie podawać",
                ])}
              </>
            )}
            {advanced && (
              <button className="known" onClick={advanced}>
                Znam swoje obwody
              </button>
            )}
          </section>
        </div>
        {invalid && <div role="alert">{invalid}</div>}
        <div className="quickBottom">
          <small>
            <LockKeyhole />
            Dane usuniemy po zakończeniu sesji.
          </small>
          <button
            className="btn red"
            disabled={!!invalid}
            onClick={() => submit(v)}
          >
            {initial
              ? "Zastosuj"
              : ai
                ? "Porozmawiaj ze stylistką"
                : "Przejdź do kolekcji"}{" "}
            <ArrowRight />
          </button>
        </div>
      </div>
    </main>
  );
}

import { Delete, KeyboardOff } from "lucide-react";

type Props = { value: string; set: (s: string) => void; close: () => void };
export default function TouchKeys({ value, set, close }: Props) {
  const put = (key: string) => set((value + key).slice(0, 600));
  return (
    <div
      className="touchKeys portraitOnly"
      role="group"
      aria-label="Klawiatura ekranowa"
    >
      {["1234567890", "qwertyuiop", "asdfghjkl", "zxcvbnm", "ąćęłńóśźż"].map(
        (row) => (
          <div key={row}>
            {[...row].map((key) => (
              <button type="button" key={key} onClick={() => put(key)}>
                {key}
              </button>
            ))}
          </div>
        ),
      )}
      <div>
        <button type="button" onClick={close} aria-label="Schowaj klawiaturę">
          <KeyboardOff />
        </button>
        <button type="button" onClick={() => put(",")}>
          ,
        </button>
        <button type="button" className="space" onClick={() => put(" ")}>
          Spacja
        </button>
        <button type="button" onClick={() => put("?")}>
          ?
        </button>
        <button
          type="button"
          aria-label="Usuń znak"
          onClick={() => set(value.slice(0, -1))}
        >
          <Delete />
        </button>
      </div>
    </div>
  );
}

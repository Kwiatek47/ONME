import { useEffect, useRef, useState } from "react";
import { Box, MoveHorizontal, X } from "lucide-react";
import type { Measurements } from "./sizing";
import type { Product } from "./lib";

export function Showroom({
  product,
  size,
  measurements,
}: {
  product: Product;
  size: string;
  measurements: Measurements;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const surface = useRef<HTMLCanvasElement>(null);
  const [open, toggle] = useState(false);
  const [angle, turn] = useState(0);
  const rotation = useRef(0);
  const [notice, setNotice] = useState("");
  const drag = useRef({ x: 0, angle: 0 });
  function spin(value: number) {
    rotation.current = Math.round(((value % 360) + 360) % 360) % 360;
    turn(rotation.current);
  }
  function close() {
    toggle(false);
    dialog.current?.close();
  }
  useEffect(() => {
    if (!open || !product.model3D) return;
    const c = surface.current!,
      path = product.model3D;
    const ctx = c.getContext("2d")!;
    let disposed = false,
      frame = 0,
      last = -1,
      stop: (() => void) | undefined;
    const error = () =>
      setNotice("Widok 3D jest niedostępny w tej przeglądarce.");
    setNotice("Wczytuję model…");
    import("./garment3d")
      .then(({ createStudio }) => {
        if (disposed) return;
        const studio = createStudio(() => {
          last = -1;
        });
        stop = studio.close;
        function paint() {
          if (disposed) return;
          try {
            const m = studio.request(path);
            if (m === "error") {
              error();
              return;
            }
            if (m && last !== rotation.current) {
              last = rotation.current;
              const image = studio.preview(
                m,
                (last * Math.PI) / 180,
                c.width,
                c.height,
                product,
                size,
                measurements,
              );
              ctx.clearRect(0, 0, c.width, c.height);
              ctx.drawImage(image, 0, 0);
              setNotice("");
            }
            frame = requestAnimationFrame(paint);
          } catch {
            error();
          }
        }
        paint();
      })
      .catch(error);
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      stop?.();
    };
  }, [open, product, size, measurements]);
  if (!product.model3D) return null;
  return (
    <>
      <button
        className="view3d"
        onClick={() => {
          spin(0);
          toggle(true);
          dialog.current?.showModal();
        }}
      >
        <Box /> Obejrzyj w 3D
      </button>
      <dialog ref={dialog} className="showroom" onCancel={close}>
        {open && (
          <>
            <div className="between">
              <b>{product.name}</b>
              <button
                className="circle"
                aria-label="Zamknij model"
                onClick={close}
              >
                <X />
              </button>
            </div>
            <div className="turntable">
              <canvas
                ref={surface}
                aria-label="Model do obracania"
                width={940}
                height={940}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                    e.preventDefault();
                    spin(angle + (e.key === "ArrowLeft" ? -15 : 15));
                  }
                }}
                onPointerDown={(e) => {
                  drag.current = { x: e.clientX, angle };
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId))
                    spin(
                      drag.current.angle +
                        (360 * (e.clientX - drag.current.x)) /
                          e.currentTarget.clientWidth,
                    );
                }}
              />
              {notice && <p>{notice}</p>}
            </div>
            <div className="spinInfo">
              <MoveHorizontal /> Przesuń palcem, żeby obrócić
            </div>
            <div className="views">
              {["Przód", "Bok", "Tył", "Drugi bok"].map((s, i) => (
                <button
                  key={i}
                  className={"btn " + (angle === i * 90 ? "dark" : "light")}
                  onClick={() => spin(i * 90)}
                >
                  {s}
                </button>
              ))}
            </div>
            <button className="btn red" onClick={close}>
              Wróć do przymierzania
            </button>
          </>
        )}
      </dialog>
    </>
  );
}

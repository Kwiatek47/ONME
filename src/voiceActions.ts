import type { Product } from "./lib";

export const voiceActions = [
  "tryOnProduct",
  "changeSize",
  "createOutfit",
  "compareProducts",
  "takePhoto",
  "addToCart",
  "showCart",
] as const;
export type VoiceAction = (typeof voiceActions)[number];
export type Execute = (action: VoiceAction, params: unknown) => string;
type Plan = { products: Product[]; size: string } | { error: string };

// Treat every model argument as untrusted. A failed plan must not partially update the kiosk.
export function plan(
  action: VoiceAction,
  params: unknown,
  list: Product[],
  current: Product,
  preferred: string,
): Plan {
  if (!voiceActions.includes(action)) return { error: "Nieznana komenda." };
  if (action === "takePhoto" || action === "showCart")
    return { products: [], size: "" };
  if (!params || typeof params !== "object")
    return { error: "Brak parametrów." };
  const data = params as Record<string, unknown>;
  const raw =
    action === "changeSize"
      ? current.id
      : action === "tryOnProduct"
        ? data.productId
        : data.ids;
  if (typeof raw !== "string" || raw.length > 100)
    return { error: "Podaj produkt z katalogu." };
  const ids = raw.split(",").map((id) => id.trim());
  const min = ["compareProducts", "createOutfit"].includes(action) ? 2 : 1;
  const max =
    action === "compareProducts"
      ? 2
      : ["createOutfit", "addToCart"].includes(action)
        ? 3
        : 1;
  if (ids.length < min || ids.length > max || new Set(ids).size !== ids.length)
    return { error: "Sprawdź liczbę różnych produktów." };
  const products: Product[] = [];
  for (const id of ids) {
    const p = list.find((p) => p.id === id);
    if (!p) return { error: "Brak produktu w katalogu." };
    products.push(p);
  }
  if (action === "addToCart" && products.some((p) => p.isDemo))
    return {
      error:
        "Produkt pokazowy można wyłącznie przymierzyć. Nie dodano produktów.",
    };
  if (action === "createOutfit") {
    const layer = (p: Product) =>
      ["cap", "scarf"].includes(p.category) ? p.category : "top";
    if (new Set(products.map(layer)).size !== ids.length)
      return {
        error: "Można założyć jedną górę, jeden szalik i jedno nakrycie głowy.",
      };
    products.sort(
      (a, b) => Number(layer(b) === "top") - Number(layer(a) === "top"),
    );
  }
  const requested =
    typeof data.size === "string" ? data.size.trim().toUpperCase() : "";
  if (action === "changeSize" && !requested)
    return { error: "Zapytaj o rozmiar." };
  if (data.size != null && typeof data.size !== "string")
    return { error: "Nieprawidłowy rozmiar." };
  const tops = products.filter((p) => !p.availableSizes.includes("UNI"));
  const sizes = (tops[0]?.availableSizes ?? ["UNI"]).filter((s) =>
    tops.every((p) => p.availableSizes.includes(s)),
  );
  if (!sizes.length)
    return { error: "Te produkty nie mają wspólnego rozmiaru." };
  const size =
    requested || [preferred, "M"].find((s) => sizes.includes(s)) || sizes[0];
  if (!sizes.includes(size))
    return {
      error: "Nie zmieniono wyboru. Dostępne rozmiary: " + sizes.join(", "),
    };
  return { products, size };
}

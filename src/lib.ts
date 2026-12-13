export type Product = {
  id: string;
  name: string;
  price: number;
  description: string;
  image: string;
  tryOnImage: string;
  model3D?: string;
  colors?: string[];
  sizeChart?: "nikeMen" | "nikeWomen" | null;
  fitProfile?: "tapered" | "relaxed" | "athletic" | "regular";
  availableSizes: string[];
  // Optional measurements taken with the finished garment laid flat, cm.
  garmentCm?: Record<
    string,
    { chestFlat: number; length: number; hemFlat?: number; shoulders?: number }
  >;
  category: string;
  productUrl: string;
  isDemo: boolean;
  fit: string;
};
export type Item = { id: string; size: string; qty: number; product: Product };
export type Checkout = {
  items: Item[];
  total: number;
  paid: boolean;
  qr: string;
  token: string;
  url: string;
};
export type Health = {
  eleven?: boolean;
  services: Record<string, string>;
  model: string;
  idle: number;
  publicUrl: string;
};
export const money = (val: number) =>
  val.toLocaleString("pl-PL", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }) + " zł";
export const cats: Record<string, string> = {
  jersey: "Koszulki",
  hoodie: "Bluzy",
  tee: "T-shirty",
  scarf: "Szaliki",
  cap: "Czapki",
};
export const sizeFor = (p: Product, s = "M") =>
  p.availableSizes.includes(s)
    ? s
    : p.availableSizes.includes("M")
      ? "M"
      : p.availableSizes[0];
export async function api<T>(
  url: string,
  data?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const form = data instanceof FormData;
  const response = await fetch("/api/" + url, {
    signal,
    ...(data
      ? {
          method: "POST",
          headers: form ? {} : { "Content-Type": "application/json" },
          body: form ? data : JSON.stringify(data),
        }
      : {}),
  });
  const result = await response.json();
  if (!response.ok)
    throw Error(
      typeof result.detail === "string"
        ? result.detail
        : "Sprawdź połączenie i spróbuj ponownie.",
    );
  return result;
}
export const track = (sid: string, kind: string, product = "") =>
  api("analytics/events", { sid, kind, product }).catch(() => {});

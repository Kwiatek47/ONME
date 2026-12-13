import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { plan } from "../src/voiceActions.ts";
const products = JSON.parse(
  readFileSync(new URL("../backend/products.json", import.meta.url), "utf-8"),
);
const run = (action, args) => plan(action, args, products, products[0], "L");
test("commands respect sizes and accessory layers", () => {
  assert.equal(run("tryOnProduct", { productId: "away", size: "m" }).size, "M");
  assert.equal(run("changeSize", { size: "XL" }).size, "XL");
  assert.equal(run("tryOnProduct", { productId: "cap" }).size, "UNI");
  const look = run("createOutfit", { ids: "scarf, away,cap" });
  assert.deepEqual(
    look.products.map((p) => p.id),
    ["away", "scarf", "cap"],
  );
  assert.equal(look.size, "L");
  assert.equal(run("compareProducts", { ids: "home,away" }).products.length, 2);
  assert.equal(run("addToCart", { ids: "club,bucket" }).size, "L");
});
test("rejects unknown, unavailable, duplicate and invalid commands atomically", () => {
  for (const [command, args] of [
    ["tryOnProduct", { productId: "women", size: "XXXL" }],
    ["tryOnProduct", { productId: "home,away" }],
    ["changeSize", { size: 3 }],
    ["addToCart", { ids: "home,unlisted" }],
    ["addToCart", { ids: "home,cap" }],
    ["compareProducts", { ids: "home,home" }],
    ["createOutfit", { ids: "home,away,cap" }],
    ["createOutfit", { ids: "bucket,cap" }],
    ["createOutfit", { ids: ["away", "scarf"] }],
    ["checkout", {}],
    ["sharePhoto", {}],
  ])
    assert.ok(run(command, args).error, command);
});

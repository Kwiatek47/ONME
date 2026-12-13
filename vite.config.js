import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { copyFileSync, readdirSync } from "node:fs";
const wasm = "node_modules/@mediapipe/tasks-vision/wasm";
for (const file of readdirSync(wasm))
  copyFileSync(wasm + "/" + file, "public/vision/" + file);
export default defineConfig({ plugins: [react(), tailwindcss()] });

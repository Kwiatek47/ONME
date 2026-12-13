# ONME · Virtual fitting room for football fans

[Polska instrukcja](README.pl.md) · [Kiosk guide](KIOSK.md) · [Fitting engine](FITTING.md) · [Asset sources](NOTICE.md)

**Try the home shirt, switch to the away kit, then ask for a scarf.** ONME turns a portrait touchscreen and an RGB camera into a fitting room for a fan store. Fans see the outfit move with them, ask a Polish-speaking stylist for advice and scan a QR code to continue on their phones.

<p align="center">
  <img src="public/products/stadium.png" height="155" alt="White home shirt">
  &nbsp;&nbsp;&nbsp;
  <img src="public/products/214285.png" height="155" alt="Red away shirt">
  &nbsp;&nbsp;&nbsp;
  <img src="public/products/215020.png" height="155" alt="Burgundy hoodie">
  &nbsp;&nbsp;&nbsp;
  <img src="public/products/210162.png" height="155" alt="Poland scarf">
</p>

This hackathon prototype has a **Polish interface** and a **simulated checkout**. It uses a snapshot of the catalogue. Size suggestions are estimates. The app does not take payments or check live inventory.

## Run locally

Use **Python 3.11+** with `venv` and `pip`, **Node.js 24** with npm, and a current Chromium browser with WebGL 2. The first run needs internet access to install dependencies. You can try the mirror and text recommendations without an API key.

```bash
git clone https://github.com/Kwiatek47/ONME.git
cd ONME
python3 start.py
```

On Windows use `py -3 start.py`. The launcher creates `.venv`, installs Python dependencies, runs `npm ci` and builds the frontend if `dist/index.html` is missing. FastAPI serves the app and API together. Stop the server with Ctrl+C.

| Open | What to expect |
| --- | --- |
| [Local mirror](http://127.0.0.1:3000/) | Browse the collection, upload a photo or enable the camera |
| [Portrait preview](http://127.0.0.1:3000/?kiosk=1) | Preview a 9:16 kiosk on a laptop |
| [Health check](http://127.0.0.1:3000/api/health) | Optional services show `NOT CONFIGURED` until enabled |
| [Operator panel](http://127.0.0.1:3000/admin) | Service status and session metrics. A temporary PIN appears in the local terminal unless you set one |

## Try a session

1. Choose **Wybierz produkt** to browse or **Porozmawiaj ze stylistką** to ask Ola for help. Enter your usual size and preferred fit, or skip the form.
2. Select **Włącz kamerę** and stand still for two seconds with shoulders and hips visible. Turn slowly. Without a camera, use **Wczytaj zdjęcie** for a photo or **Obejrzyj w 3D** to rotate a garment.
3. Tap **Porównaj** to compare two shirts on the same frame. Try a scarf and a hat with the selected top.
4. In voice mode, tap **Mów** and say “Pokaż wyjazdową w rozmiarze L” (show the away shirt in L), then “Dołóż szalik” (add a scarf). Ola can change sizes, compare products, assemble outfits, take a preview photo and manage the cart.
5. Under **Mój zestaw**, select **Przejdź do zakupu** for a checkout QR. Photo sharing has a separate confirmation and code. Choose **Zakończ** to clear the kiosk before the next fan.

Phone transfers require an address reachable from the phone. The default installation listens only on this computer.

## How it works

| Component | Role |
| --- | --- |
| [React and TypeScript](src/main.tsx) | Touch controls, session state, fit preferences and cart |
| [MediaPipe worker](src/vision.worker.ts) | Estimates pose and segments the frame in the browser. The full pose model falls back to the lite model |
| [Three.js renderer](src/garment3d.ts) | Animates six rigged Blender garments. [Cloth](src/cloth.ts), [scarf motion](src/scarfPhysics.ts) and [headwear](src/cap.ts) use separate motion models |
| [Stylist](backend/stylist.py) and [voice actions](src/voiceActions.ts) | Use catalogue rules for text recommendations and validate agent commands against products and sizes |
| [FastAPI](backend/app.py) | Serves the catalogue, creates checkout links, manages photo transfers and records usage events |

A single camera can lose track of an arm or shoulder during a fast turn. Loose clothing and uneven lighting also affect the outline. The optional front and side scan refines the preview. It cannot guarantee the fit of a physical garment.

## Configuration

Copy [`.env.example`](.env.example) to `.env` only if you need custom settings. Restart the server after edits. Process variables override `.env`, which overrides the defaults. Keep keys, agent IDs and PINs on the server. Never use a `VITE_` prefix for a secret.

### Kiosk and phone

On a trusted network, set `APP_HOST` to the server's LAN address, set `KIOSK_HTTPS=true` and set `PUBLIC_APP_URL` to the full HTTPS origin reachable from the phone, including the port. Use a certificate trusted by both devices. The launcher generates a self-signed certificate for local testing. Verify `/api/health` on both devices before the event. Keep the local server off the public internet.

### Optional voice services

- **ElevenLabs** — Set `ELEVENLABS_API_KEY` and `ELEVENLABS_AGENT_ID` for a private agent. The backend issues short-lived signed connections. For a new agent, review [the setup script](backend/setup_eleven.py), set only the API key and run `.venv/bin/python -m backend.setup_eleven`. This can create an agent in your account and write its ID to `.env`. The `--update` flag overwrites the agent configuration. Use a restricted runtime key afterwards.
- **Local voice** — Run `python3 start.py --local-voice` to install Whisper and Piper and download their models. Alternatively, configure `STT_HOST` and `TTS_HOST` for existing services. `MODEL_HOST` or `LLM_BASE_URL` connects an optional Ollama-compatible server. `SENSOR_HOST` connects the stand's proximity sensor.

### Vercel

Run `npm ci`, `npm run build` and `python3 package_vercel.py` from the repository root. Deploy the generated **`deploy/` directory** as a static site with Python functions. Move any existing `deploy/` aside before packaging again. The script reuses the catalogue and shared backend modules, then adds the [serverless adapters](vercel/api/_backend).

Connect a **private Vercel Blob** store for checkout, photos and analytics. Set a strong `ADMIN_PIN` in the project environment. Add the optional voice credentials there and verify that `PUBLIC_APP_URL` or Vercel's domain resolves to the intended deployment. Local sensors and speech servers require separate network access.

**Before opening a public demo**, configure usage limits and access controls appropriate for the event. Anyone who can reach the demo can start a voice session when the agent is enabled. Voice and storage may incur charges.

## Privacy and retention

- Camera frames and fit measurements stay in the browser during try-on. Choosing to share a photo sends one rendered JPEG to the server. The server strips metadata, encrypts the image and stores the ciphertext in process memory or private Blob storage.
- The photo link expires after **120 seconds** and can be revoked early. Expired cloud objects may remain until a later cleanup. Treat the entire QR code as private.
- A checkout link holds a snapshot of the selection for **30 minutes** by default. Ending the kiosk session clears the screen and local profile. It does not erase the order history or analytics. Local data lives under `data/`.
- During an ElevenLabs conversation the provider receives audio, messages and relevant shopping context. The app does not send the live camera feed to the agent. Review provider retention and inform users before enabling the microphone.

## Development and tests

After frontend changes, run `npm run build`. Vite copies the MediaPipe runtime into `public/vision/`. To rebuild a garment with Blender 4.3, run `blender -b -t 4 --python atelier/build.py -- home`. This replaces the corresponding Blender and GLB files.

```bash
# From the project root after the first build
.venv/bin/python -m pip install -r requirements-test.txt
.venv/bin/python -m pytest -q tests
node --experimental-strip-types --test tests/*.mjs

# With the local server running and Chromium installed
TEST_ORIGIN=http://127.0.0.1:3000 .venv/bin/python tests/quick_fit.py
TEST_ORIGIN=http://127.0.0.1:3000 .venv/bin/python tests/eleven.py
```

The browser tests above use synthetic input and a simulated voice connection. Private recordings and benchmark data are excluded. The [tracking notes](TRACKING.md) and [benchmark guide](FITTING.md) describe additional tests using your own media.

## Assets and rights

See [NOTICE.md](NOTICE.md), the [catalogue](backend/products.json) and [third-party licenses](licenses/) for asset sources and usage terms. Product photographs, logos and trademarks belong to their respective owners. Verify reuse rights before redistributing assets or using them commercially.

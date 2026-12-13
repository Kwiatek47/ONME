import { createCap } from "./cap";
import { createScarf } from "./scarf";
import { shutter, motionLayer } from "./motion";
import { makeOutline } from "./outline";
import { createStudio } from "./garment3d";
import {
  makeGuide,
  type Measurements,
  type Guide,
  type Reading,
} from "./sizing";
import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
import { type Product, track } from "./lib";
import {
  type Box,
  type Mask,
  type Scan,
  type Landmarks,
  distance,
  measure,
  neckline,
  forecast,
  choose,
  overlaps,
  locate,
  region,
  frameBox,
  contourFit,
  continuousJump,
  makeCalibration,
  type BodyReference,
} from "./scan";
import { type Adjustment, garment, foreground, fabricEdges } from "./pose";

function buffer(width: number, height: number, read = false) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext("2d", { willReadFrequently: read })!;
}

function inference<T>(kind: "body" | "pose", live: boolean) {
  const thread = new Worker(new URL("./vision.worker.ts", import.meta.url));
  let reject: (e: Error) => void;
  let closed = false;
  let timeout = 0;
  function request<R>(image?: ImageBitmap) {
    return new Promise<R>((resolve, fail) => {
      reject = fail;
      timeout = window.setTimeout(
        () => fail(Error(kind)),
        image ? 8000 : 25000,
      );
      thread.onmessage = ({ data }) =>
        data === "error" ? fail(Error(kind)) : resolve(data);
      thread.onerror = () => fail(Error(kind));
      thread.postMessage(
        { kind, live, image, time: performance.now() },
        image ? [image] : [],
      );
    }).finally(() => window.clearTimeout(timeout));
  }
  const ready = request<string>();
  const temp = new OffscreenCanvas(1, 1).getContext("2d", { alpha: false })!;
  return {
    ready,
    async run(input: HTMLCanvasElement, box: Box, longest: number) {
      const k = Math.min(1, longest / Math.max(box.width, box.height));
      const w = Math.round(box.width * k),
        h = Math.round(box.height * k);
      if (temp.canvas.width !== w) temp.canvas.width = w;
      if (temp.canvas.height !== h) temp.canvas.height = h;
      temp.drawImage(input, box.x, box.y, box.width, box.height, 0, 0, w, h);
      const image = temp.canvas.transferToImageBitmap();
      if (closed) {
        image.close();
        throw Error("closed");
      }
      return request<T>(image);
    },
    close() {
      closed = true;
      window.clearTimeout(timeout);
      reject(Error("closed"));
      thread.terminate();
    },
  };
}
export type Controls = {
  groups: Product[][];
  fit: Adjustment;
  held: boolean;
  size: string;
  measurements: Measurements;
  calibration: number;
  profileRatio?: number;
  debugLayers?: (
    uncut: HTMLCanvasElement,
    shaded: HTMLCanvasElement,
    box: Box,
  ) => void;
  progress: (value: number | null, message?: string) => void;
  guide?: Guide;
  report: (r: Reading) => void;
  available: (ok: boolean) => void;
};
export function fitting(
  media: HTMLVideoElement | HTMLImageElement,
  view: HTMLCanvasElement,
  sid: string,
  controls: () => Controls,
  state: (ready: boolean, message: string, partial: boolean) => void,
  failed: () => void,
) {
  const live = media instanceof HTMLVideoElement;
  const W = live ? media.videoWidth : media.naturalWidth,
    H = live ? media.videoHeight : media.naturalHeight;
  const k = Math.min(1, 1600 / Math.max(W, H)),
    w = Math.round(W * k),
    h = Math.round(H * k);
  const raw = buffer(w, h),
    base = buffer(w, h),
    alpha = buffer(1, 1),
    ctx = view.getContext("2d")!;
  const fabric = buffer(w, h),
    patch = buffer(1, 1, true);
  const full = { x: 0, y: 0, width: w, height: h };
  const pose = inference<{
    panels?: [number, number][];
    poses: NormalizedLandmark[][];
    worlds: NormalizedLandmark[][];
  }>("pose", live);
  const body = inference<Pick<Mask, "data" | "w" | "h">>("body", live);
  let disposed = false,
    frame = 0,
    last = 0,
    painted = "",
    stable = 0,
    epoch = 0;
  let detected: Scan | undefined,
    prev: Landmarks | undefined,
    partial = false,
    busy = false,
    scanning = false;
  let crowded = false;
  let widths: number[][] | undefined,
    semantic: { mask: Mask; pose: Landmarks; time: number } | undefined;
  let poseReady = false,
    bodyReady = false;
  const longSleeve = () =>
    controls().groups.some((group) =>
      group.some((p) => p.category === "hoodie"),
    );
  const hasHat = () =>
    controls().groups.some((group) => group.some((p) => p.category === "cap"));
  const extras = new Map<
    string,
    ReturnType<typeof createScarf> | ReturnType<typeof createCap>
  >();
  function releaseExtras(groups: Product[][] = []) {
    for (const [key, item] of extras) {
      if (
        groups.some((group, index) =>
          group.some((p) => key === index + ":" + p.id),
        )
      )
        continue;
      item.reset();
      extras.delete(key);
    }
  }
  const seen = new Set<string>();
  let studio: ReturnType<typeof createStudio> | undefined;
  const outline = makeOutline(),
    calibration = makeCalibration();
  let reference: BodyReference | undefined;
  let calibrationId = controls().calibration;
  let alignment: ReturnType<typeof contourFit> | undefined;
  let quality = 1,
    slow = 0,
    lastSegment = -Infinity;
  // Count actual video callbacks separately from draws and inference.
  // Never send performance data or camera settings to analytics.
  const fast = live && new URLSearchParams(location.search).get("fps") === "60";
  let presented = 0,
    segmented = 0,
    frameHandle: number | undefined;
  let drawCost = 0,
    lastMaskMs = Infinity;
  let interpolateFast = false;
  const onVideo = () => {
    if (!live || disposed) return;
    presented++;
    frameHandle = media.requestVideoFrameCallback(onVideo);
  };
  if (
    live &&
    media.srcObject &&
    typeof media.requestVideoFrameCallback === "function"
  ) {
    frameHandle = media.requestVideoFrameCallback(onVideo);
  }
  let rendered = 0,
    tracked = 0,
    sampleTime = performance.now();
  let availability: boolean | undefined;
  function reportAvailability(ok: boolean) {
    if (availability === ok) return;
    availability = ok;
    controls().available(ok);
  }
  let neck: number | undefined, missingSince: number | undefined;
  const guideReader = makeGuide();
  try {
    studio = createStudio(() => {
      painted = "";
    }, live);
  } catch {
    /* WebGL2 not available */
  }
  let panels: [number, number][] = [];
  function commit() {
    base.setTransform(live ? -1 : 1, 0, 0, 1, live ? w : 0, 0);
    base.drawImage(raw.canvas, 0, 0);
    base.resetTransform();
    painted = "";
  }
  raw.drawImage(media, 0, 0, w, h);
  commit();
  let previous: Landmarks | undefined,
    interval = 0,
    captureTime = 0,
    displayTime = 0;
  let lastVideoFrame = -1;
  const sceneFrame = buffer(w, h);
  let motionBuffer: CanvasRenderingContext2D | undefined;
  function draw(now: number) {
    const { groups, fit, size, guide, held, measurements } = controls();
    const before = performance.now();
    const dimension = guide && guide.step !== "back";
    const models = groups.flat().filter((p) => p.model3D);
    if (models.length) {
      const loaded = models.map((p) => studio?.request(p.model3D!));
      if (loaded.some((x) => x === undefined || x === "error"))
        reportAvailability(false);
      else if (loaded.every(Boolean)) reportAvailability(true);
    }

    const key = JSON.stringify([
      held,
      groups.map((group) => group.map((p) => p.id)),
      fit,
      measurements,
      size,
      guide?.token,
    ]);
    let picture = base;
    let scan = detected;
    if (key === painted) {
      // Only draw an intermediate frame if the camera has moved on and
      // the last measurement is recent. Paused frames stay pixel-exact.
      if (
        !live ||
        held ||
        guide ||
        !scan ||
        !previous ||
        !busy ||
        missingSince !== undefined ||
        view.dataset.mode !== "3d" ||
        panels.length > 0 ||
        now - displayTime < (interpolateFast ? 14 : 32) ||
        lastVideoFrame === media.currentTime
      )
        return;
      const predicted = forecast(previous, scan, now - captureTime, interval);
      if (!predicted) return;
      scan = predicted;
      picture = sceneFrame;
      picture.setTransform(-1, 0, 0, 1, w, 0);
      picture.drawImage(media, 0, 0, w, h);
      picture.resetTransform();
      // Forecasting moves the pose, not the pixels of the last arm. Read
      // the new boundary from the frame actually displayed.
      const current = outline.infer(
        picture.canvas,
        scan,
        undefined,
        hasHat(),
        longSleeve(),
      );
      if (!current) return;
      scan = { ...scan, mask: undefined, contour: current };
    }
    if (!held) displayTime = now;
    if (live) lastVideoFrame = media.currentTime;
    painted = key;
    view.dataset.mode = "camera";
    releaseExtras(groups);
    let box = scan?.box ?? full;
    if (scan && !dimension) {
      const categories = new Set(groups.flat().map((p) => p.category));
      const { points, span, height, hip } = scan;
      let top = box.y,
        end = top + box.height;
      const center = box.x + box.width / 2;
      let width = box.width;
      if (categories.has("cap")) top = Math.min(top, points[0].y - 0.91 * span);
      if (categories.has("scarf")) end = Math.max(end, hip.y + 0.4 * height);
      if (categories.has("hoodie")) {
        for (const wrist of [points[15], points[16]]) {
          if (wrist.visibility < 0.65) continue;
          top = Math.min(top, wrist.y - 0.18 * span);
          end = Math.max(end, wrist.y + 0.18 * span);
          width = Math.max(
            width,
            2 * (Math.abs(wrist.x - center) + 0.22 * span),
          );
        }
      }
      if (top < box.y || end > box.y + box.height || width > box.width) {
        top = Math.max(0, top);
        end = Math.min(h, end);
        width = Math.min(w, Math.max(width, 0.71 * (end - top)));
        box = {
          x: Math.max(0, Math.min(w - width, center - width / 2)),
          y: top,
          width,
          height: end - top,
        };
        scan = { ...scan, box };
      }
    }
    if (dimension) {
      const width = scan ? Math.min(w, Math.max(h * 0.7, scan.span * 3.1)) : w;
      box = {
        ...full,
        width,
        x: scan
          ? Math.max(0, Math.min(w - width, scan.shoulder.x - width * 0.5))
          : 0,
      };
    }
    const cw = Math.round(box.width),
      ch = Math.round(box.height),
      n = scan && !dimension ? Math.max(1, groups.length) : 1;
    if (view.width !== cw * n) view.width = cw * n;
    if (view.height !== ch) view.height = ch;
    for (let i = 0; i < n; i++) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(i * cw, 0, cw, ch);
      ctx.clip();
      ctx.translate(i * cw - box.x, -box.y);
      ctx.drawImage(picture.canvas, 0, 0);
      if (scan && groups[i] && !dimension && (!live || reference || guide)) {
        const group = groups[i];
        const show = (p: Product, target = ctx) => {
          let ok: boolean | null;
          if (p.category === "cap" || p.category === "scarf") {
            const id = i + ":" + p.id;
            let item = extras.get(id);
            if (!item) {
              item = p.category === "cap" ? createCap() : createScarf();
              extras.set(id, item);
            }
            ok = item.draw(
              target,
              p,
              scan!,
              fit,
              live ? displayTime : undefined,
            );
            if (
              ok === false &&
              p.category === "cap" &&
              Math.cos(scan!.yaw) > 0.6
            )
              ok = garment(target, p, scan!, fit);
            if (ok && view.dataset.mode === "camera")
              view.dataset.mode = "accessory";
          } else ok = garment(target, p, scan!, fit);
          if (ok === false) painted = "";
          else if (ok && !seen.has(p.id)) {
            seen.add(p.id);
            track(sid, "try", p.id);
          }
        };
        const clothes = group.filter(
          (p) => p.category !== "cap" && p.category !== "scarf",
        );
        const m = scan.mask ?? scan.contour;
        if (clothes.length) {
          fabric.clearRect(0, 0, w, h);
          for (const p of clothes) {
            let done = false;
            if (studio && p.model3D) {
              const loaded = studio.request(p.model3D);
              if (loaded && loaded !== "error") {
                try {
                  const layer = studio.render(
                    loaded,
                    p,
                    scan,
                    fit,
                    size,
                    w,
                    h,
                    live && !held ? quality : 1,
                    measurements,
                    live && !held ? now : undefined,
                  );
                  fabric.drawImage(layer, box.x, box.y, box.width, box.height);
                  controls().debugLayers?.(studio.uncut(), fabric.canvas, box);
                  view.dataset.mode = "3d";
                  done = true;
                  if (!seen.has(p.id)) {
                    seen.add(p.id);
                    track(sid, "try", p.id);
                  }
                } catch {
                  studio.close();
                  studio = undefined;
                  reportAvailability(false);
                }
              }
            }
            if (!done) {
              view.dataset.mode = "2d";
              if (Math.cos(scan.yaw) > 0.52) show(p, fabric);
              else view.dataset.mode = "turn";
            }
          }
          const motion =
            live &&
            !held &&
            !guide &&
            previous &&
            reference &&
            !missingSince &&
            panels.length === 0 &&
            view.dataset.mode === "3d"
              ? shutter(previous, scan, interval)
              : undefined;
          const contour = m;
          if (
            contour &&
            (view.dataset.mode === "3d" || Math.cos(scan.yaw) > 0.75) &&
            fit.scale >= 0.97 &&
            Math.abs(fit.shift) < 0.045
          ) {
            fabricEdges(
              fabric.canvas,
              { ...scan, mask: contour },
              patch,
              view.dataset.mode === "3d",
              clothes[clothes.length - 1]?.colors?.[0] === "biały",
              clothes.some((p) => p.category === "hoodie"),
            );
            const target = motion ? fabric : ctx;
            target.save();
            if (motion) target.globalCompositeOperation = "destination-over";
            target.drawImage(
              patch.canvas,
              contour.x,
              contour.y,
              contour.width,
              contour.height,
            );
            target.restore();
          }
          ctx.drawImage(
            motion
              ? motionLayer(
                  (motionBuffer ??= buffer(w, h)),
                  fabric.canvas,
                  motion,
                )
              : fabric.canvas,
            0,
            0,
          );
        }
        const restoreForeground = (skinOnly = false) => {
          if (
            !m ||
            !scan ||
            !foreground(
              scan,
              clothes.some((p) => p.category === "hoodie"),
              alpha.canvas,
              skinOnly,
            )
          )
            return;
          ctx.globalCompositeOperation = "destination-out";
          ctx.drawImage(alpha.canvas, m.x, m.y, m.width, m.height);
          ctx.globalCompositeOperation = "destination-over";
          ctx.drawImage(picture.canvas, 0, 0);
          ctx.globalCompositeOperation = "source-over";
        };
        if (clothes.length) restoreForeground();
        const scarf = group.find((p) => p.category === "scarf");
        if (scarf) {
          show(scarf);
          restoreForeground(true);
        }
        const hat = group.find((p) => p.category === "cap");
        if (hat) show(hat);
      }
      // Restore real pixels over every layer (including scarf and cap).
      for (const [left, right] of panels) {
        const x = Math.max(0, Math.floor(left * w) - 1);
        const width = Math.min(w, Math.ceil(right * w) + 1) - x;
        if (width > 0)
          ctx.drawImage(picture.canvas, x, 0, width, h, x, 0, width, h);
      }
      ctx.restore();
    }
    if (!live || held || !reference) return;

    const ms = performance.now() - before;
    drawCost += ms;
    rendered++;
    slow = ms > 38 ? Math.min(5, slow + 1) : Math.max(0, slow - 1);
    if (slow === 3) quality = Math.max(0.62, quality - 0.1);
  }
  async function segment(g: Landmarks, time: number) {
    const id = epoch;
    const guide = controls().guide;
    const box =
      guide && guide.step !== "back"
        ? {
            x: Math.max(0, g.shoulder.x - g.span * 1.35),
            y: 0,
            width: Math.min(
              w - Math.max(0, g.shoulder.x - g.span * 1.35),
              2.7 * g.span,
            ),
            height: h,
          }
        : region(g, w, h, hasHat());
    scanning = true;
    lastSegment = time;
    const beginMask = performance.now();
    try {
      const classify =
        live && !guide ? outline.learn(base.canvas, box) : undefined;
      const mask = {
        ...box,
        ...(await body.run(base.canvas, box, live ? 352 : 576)),
      };
      if (disposed || id !== epoch) return;
      segmented++;
      lastMaskMs = performance.now() - beginMask;
      crowded = overlaps(mask, g);
      if (crowded) {
        semantic = undefined;
        widths = undefined;
        return;
      }
      classify?.(mask);
      semantic = { mask, pose: g, time };
      if (g.facing < 0.86 || reference) {
        widths ??= [
          [0.52, 0.5, 0.5, 0.53, 0.54],
          [0.52, 0.5, 0.5, 0.53, 0.54],
        ];
        return;
      }
      const sample = neckline(g, mask);
      if (sample !== undefined)
        neck = neck === undefined ? sample : neck + (sample - neck) * 0.4;
      const next = measure(g, mask);
      const old = widths;
      widths = old
        ? next.map((row, i) => row.map((v, j) => v * 0.39 + old[i][j] * 0.61))
        : next;
    } catch {
      crowded = false;
      partial = true;
    } finally {
      scanning = false;
    }
  }
  function reset(keepFit = false) {
    epoch++;
    studio?.resetSleeves();
    crowded = false;
    alignment = undefined;
    releaseExtras();
    outline.reset();
    calibration.reset();
    if (!keepFit) reference = undefined;
    controls().progress(null);
    prev = semantic = detected = widths = neck = undefined;
    previous = undefined;
    stable = 0;
  }
  function validMask(g: Landmarks, time: number) {
    if (!semantic || time - semantic.time > 550) return;
    const { pose, mask } = semantic;
    if (pose === g) return mask;
    // Once calibrated, delayed labels only train the colour model on
    // their own frame. Derive compositing labels from current RGB.
    if (reference && !controls().guide) return;
    const scale = g.span / pose.span;
    const x = g.shoulder.x - pose.shoulder.x * scale,
      y = g.shoulder.y - pose.shoulder.y * scale;
    if (
      scale < 0.84 ||
      scale > 1.17 ||
      [0, 11, 12, 13, 14, 15, 16, 23, 24].some((i) => {
        const p = pose.points[i];
        return (
          distance({ x: x + p.x * scale, y: y + p.y * scale }, g.points[i]) >
          g.span * 0.107
        );
      })
    )
      return;
    return {
      ...mask,
      x: x + mask.x * scale,
      y: y + mask.y * scale,
      width: mask.width * scale,
      height: mask.height * scale,
    };
  }
  let videoTime = -1;
  async function detect(now: number) {
    busy = true;
    if (live && controls().calibration !== calibrationId) {
      calibrationId = controls().calibration;
      reset();
      painted = "";
    }
    const dt = now - last;
    last = now;
    if (live) {
      videoTime = media.currentTime;
      raw.drawImage(media, 0, 0, w, h);
    }
    const {
      poses,
      worlds,
      panels: incoming = [],
    } = await pose.run(
      raw.canvas,
      full,
      live ? (quality < 0.8 ? 384 : 512) : 768,
    );
    if (disposed) return;
    if (controls().held && detected) {
      busy = false;
      return;
    }
    tracked++;
    const obscured = panels.length > 0 || incoming.length > 0;
    panels = incoming;
    const rawPose = choose(poses, live && prev ? 1 - prev.shoulder.x / w : 0.5);
    const multiple = "W kadrze są dwie osoby. Stań samodzielnie przed lustrem.";
    const g = rawPose
      ? locate(rawPose, w, h, live, dt, prev, worlds[poses.indexOf(rawPose)])
      : multiple;
    if (typeof g === "string") {
      missingSince ??= now;
      if (
        live &&
        detected &&
        (rawPose || reference) &&
        performance.now() - missingSince < 250
      ) {
        // Preserve the last reliable pose for a short dropout, but never
        // freeze the actual picture while an object moves through it.
        if (obscured) {
          commit();
          const contour = outline.infer(
            base.canvas,
            detected,
            undefined,
            hasHat(),
            longSleeve(),
          );
          detected = { ...detected, mask: undefined, contour };
        }
        busy = false;
        return;
      }
      commit();
      reset(!!reference && now - missingSince < 1200);
      state(
        false,
        live || !rawPose
          ? g
          : "Wybierz zdjęcie z widocznymi barkami i biodrami.",
        partial,
      );
    } else {
      if (missingSince !== undefined && now - missingSince > 1200) reset();
      missingSince = undefined;
      commit();
      if (
        prev &&
        distance(prev.shoulder, g.shoulder) > g.span * 0.45 &&
        !continuousJump(prev, g, dt)
      )
        reset(
          Math.abs(g.height / prev.height - 1) < 0.25 &&
            distance(prev.shoulder, g.shoulder) < g.span * 0.72,
        );
      previous = prev;
      captureTime = now;
      interval = dt;
      prev = g;
      stable++;
      const guide = controls().guide;
      if (
        !partial &&
        !scanning &&
        bodyReady &&
        (!widths ||
          guide ||
          now - lastSegment > (fast && lastMaskMs < 52 ? 60 : 90))
      ) {
        const job = segment(g, now);
        if (!live || !widths || guide) await job;
      }
      if (disposed) return;
      if (crowded) {
        detected = undefined;
        calibration.reset();
        controls().progress(null);
        state(false, multiple, false);
      } else if ((live && stable < 2) || (!widths && !partial)) {
        state(false, "Skanuję sylwetkę. Pozostań chwilę w miejscu.", false);
      } else {
        const mask = validMask(g, now);
        if (live && !reference && !guide) {
          const sample = calibration.update(g, mask, now, partial);
          if (!sample.reference) {
            controls().progress(
              Math.floor(sample.progress * 20) * 5,
              sample.message,
            );
            // Frame using the same crop during metering so the transition
            // to a dressed view does not jump from 16:9 to portrait.
            detected = {
              ...g,
              box: frameBox(g, w, h, detected?.box),
              half: widths ?? measure(g),
            };
            state(false, "", partial);
            busy = false;
            return;
          }
          reference = sample.reference;
          sampleTime = performance.now();
          drawCost = presented = segmented = rendered = tracked = 0;
          controls().progress(null);
          widths = reference.half;
          neck = reference.neck;
        }
        if (reference) {
          g.reference = reference.ratio;
          g.standing ??= reference.standing;
        }
        const contour =
          live && !guide
            ? outline.infer(base.canvas, g, mask, hasHat(), longSleeve())
            : mask;
        const fit = contourFit(g, contour);
        const ratio = controls().profileRatio;
        if (ratio) {
          const factor = 1 - g.facing ** 2;
          const measuredDepth = Math.min(
            1.9,
            Math.max(1, (ratio * 1.1) / 0.61),
          );
          fit.depthScale +=
            (measuredDepth - fit.depthScale) * (contour ? 0.35 : 0.78) * factor;
        }
        const prevFit = alignment;
        if (!prevFit || !live) alignment = fit;
        else {
          const gain = Math.min(
            1,
            0.32 + Math.abs(g.yaw - (previous?.yaw ?? g.yaw)) * 1.6,
          );
          const smooth = (f: keyof typeof fit) =>
            prevFit[f] + (fit[f] - prevFit[f]) * gain;
          alignment = {
            depthScale: smooth("depthScale"),
            centerOffset: smooth("centerOffset"),
            shoulderLift: smooth("shoulderLift"),
            napeRise: smooth("napeRise"),
          };
        }
        detected = {
          ...g,
          ...alignment,
          box: frameBox(g, w, h, detected?.box),
          neck,
          half: reference?.half ?? widths ?? measure(g),
          mask: mask ? contour : undefined,
          contour,
        };
        painted = "";
        state(true, "", partial);
        if (
          guide &&
          guide.token === controls().guide?.token &&
          (guide.step === "back" || semantic?.pose === g)
        ) {
          const reading = guideReader(guide, detected, h, now);
          controls().report(reading);
        } else if (guide && partial && guide.step !== "back") {
          controls().report({
            token: guide.token,
            message: "Brak segmentacji. Skorzystaj z tabeli rozmiarów.",
          });
        }
      }
    }
    busy = false;
  }
  function error() {
    if (!disposed) {
      close();
      failed();
    }
  }
  function loop(now: number) {
    if (disposed) return;
    try {
      if (
        live &&
        detected &&
        !controls().held &&
        missingSince !== undefined &&
        now - missingSince >= 250
      ) {
        reset(true);
        commit();
        state(false, "Pokaż barki i biodra. Stań na środku kadru.", partial);
      }
      if (
        poseReady &&
        !busy &&
        (!live
          ? !last && (bodyReady || partial)
          : !controls().held &&
            media.currentTime !== videoTime &&
            now - last >= 27)
      )
        detect(now).catch(error);
      // Preserve the contour of the displayed frame on pause. A later
      // segmentation would change its edges after the user froze it.
      draw(now);
      if (live && now - sampleTime > 2000) {
        const rate = 1000 / (now - sampleTime);
        if (frameHandle !== undefined)
          view.dataset.videoFps = (presented * rate).toFixed(1);
        view.dataset.maskFps = (segmented * rate).toFixed(1);
        const drawMs = rendered ? drawCost / rendered : 0;
        view.dataset.drawMs = drawMs.toFixed(1);
        // Use the tighter prediction cadence only on a fast live camera
        // with spare render budget. Never add catch-up frames to a queue.
        interpolateFast =
          fast &&
          presented * rate > 40 &&
          tracked * rate > 20 &&
          rendered > 0 &&
          drawMs < 12 &&
          !slow;
        view.dataset.renderFps = (rendered * rate).toFixed(1);
        view.dataset.poseFps = (tracked * rate).toFixed(1);
        if (!controls().held && view.dataset.mode === "3d" && reference) {
          if (rendered * rate < (quality === 1 ? 22 : 18))
            quality = Math.max(0.62, quality - 0.13);
          if (rendered * rate > 24 && slow === 0)
            quality = Math.min(1, quality + 0.08);
        }
        drawCost = presented = segmented = rendered = tracked = 0;
        sampleTime = now;
      }
      frame = requestAnimationFrame(loop);
    } catch {
      error();
    }
  }
  function close() {
    disposed = true;
    cancelAnimationFrame(frame);
    if (live && frameHandle !== undefined)
      media.cancelVideoFrameCallback(frameHandle);
    view.width = 1;
    view.height = 1;
    releaseExtras();
    outline.reset();
    calibration.reset();
    studio?.close();
    pose.close();
    body.close();
  }
  pose.ready
    .then(() => {
      poseReady = true;
    })
    .catch(error);
  body.ready
    .then(() => {
      bodyReady = true;
    })
    .catch(() => {
      crowded = false;
      partial = true;
    });
  frame = requestAnimationFrame(loop);
  return close;
}

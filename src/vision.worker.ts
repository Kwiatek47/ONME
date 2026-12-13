import { panelBounds } from "./occluder";
// Read only 24 rows in the pose worker. Coordinates follow the same
// horizontal reflection as the landmarks returned to the fitting view.
let stripes: OffscreenCanvasRenderingContext2D | undefined;
function panels(image: ImageBitmap) {
  const w = image.width,
    h = 24;
  stripes ??= new OffscreenCanvas(w, h).getContext("2d", {
    willReadFrequently: true,
  })!;
  if (stripes.canvas.width !== w) stripes.canvas.width = w;
  stripes.imageSmoothingEnabled = false;
  stripes.drawImage(image, 0, 0, w, h);
  return panelBounds(stripes.getImageData(0, 0, w, h).data, w, h).map(
    ([a, b]) => [1 - b / w, 1 - a / w],
  );
}
import {
  FilesetResolver,
  ImageSegmenter,
  PoseLandmarker,
} from "@mediapipe/tasks-vision";

// One instance per model. Never queue frames behind a busy detector.
let model: PoseLandmarker | ImageSegmenter;
async function load(kind: "body" | "pose", live: boolean) {
  const files = await FilesetResolver.forVisionTasks("/vision");
  if (kind === "body")
    return ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: "/vision/body.tflite", delegate: "CPU" },
      runningMode: "IMAGE",
      outputCategoryMask: true,
      outputConfidenceMasks: false,
    });
  const create = (path: string) =>
    PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: path, delegate: "CPU" },
      runningMode: live ? "VIDEO" : "IMAGE",
      numPoses: 2,
      minPoseDetectionConfidence: 0.48,
      minPosePresenceConfidence: 0.48,
    });
  try {
    return await create("/vision/full.task");
  } catch {
    return create("/vision/pose.task");
  }
}
self.onmessage = async ({ data: { kind, live, image, time } }) => {
  try {
    if (!image) {
      model = await load(kind, live);
      self.postMessage("ready");
    } else if (model instanceof PoseLandmarker) {
      const result = live
        ? model.detectForVideo(image, time)
        : model.detect(image);
      try {
        self.postMessage({
          panels: live ? panels(image) : [],
          poses: result.landmarks,
          worlds: result.worldLandmarks,
        });
      } finally {
        result.close();
      }
    } else {
      const result = model.segment(image);
      try {
        const mask = result.categoryMask!;
        const data = mask.getAsUint8Array().slice();
        self.postMessage(
          { data, w: mask.width, h: mask.height },
          { transfer: [data.buffer] },
        );
      } finally {
        result.close();
      }
    }
  } catch (e) {
    console.error("Model " + kind, e);
    self.postMessage("error");
  } finally {
    image?.close();
  }
};

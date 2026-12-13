"""Geometry check on the two known R-GOL Studio views of the home jersey.

This measures alignment in a specified photograph. It cannot verify the
wearer's size, camera calibration or dimensions in centimetres.
"""

import argparse
import base64
import hashlib
import json
import shutil
from pathlib import Path

import cv2 as cv
import numpy as np
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("front", type=Path)
parser.add_argument("back", type=Path)
parser.add_argument("output", type=Path)
parser.add_argument("--origin", default="https://localhost:3000")
parser.add_argument("--build", type=Path, default=Path(__file__).resolve().parents[1])
args = parser.parse_args()
root = args.build
for path, digest in [
    (args.front, "ca781f16d6f1b342ab7a3c0ce71c9277abc2ea52b691e4f8950bd1002da903f7"),
    (args.back, "b5341797f41e0fbe6a1d9fb429feb8227430ab49c1ae94736109972963976900"),
]:
    if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        parser.error(
            f"{path.name} differs from the original catalogue image. The fixed windows would not be valid."
        )
args.output.mkdir(exist_ok=False, parents=True)
entry = "/assets/" + next((root / "dist/assets").glob("fitting-*.js")).name
kit = next(
    p
    for p in json.loads((root / "backend/products.json").read_text())
    if p["id"] == "home"
)


def marks(frame):
    b, g, r, a = cv.split(frame.astype("int32"))
    mask = ((r > g + 57) & (r > b + 28) & (a > 100) & (g < 155)).astype("uint8")
    components = cv.connectedComponentsWithStats(mask, connectivity=8)[2][1:]

    def biggest(x0, x1):
        x, y, w, h, _n = max(
            (
                c
                for c in components
                if x0 < c[0] < x1 and 409 < c[1] < 550 and c[4] > 45
            ),
            key=lambda c: c[4],
        )
        return {
            "center_px": [float(x + w / 2), float(y + h / 2)],
            "width_px": int(w),
            "height_px": int(h),
        }

    return {"crest": biggest(550, 720), "swoosh": biggest(380, 530)}


def compare(source, mesh, front):
    if source.shape != mesh.shape or mesh.shape != (1600, 1067, 4):
        raise ValueError("Unexpected projection size")
    # Match the garment boundary at seven vertical sections, ignoring
    # the hands and the vertical stripes on the trousers.
    observed = []
    predicted = []
    for x in range(415, 680, 38):
        luma = source[:, x - 4 : x + 4, :3].mean(axis=(1, 2))
        edge = luma[4:] - luma[:-4]
        observed.append(821 + int(edge[819:893].argmin()))
        ys = np.flatnonzero(mesh[:, x, 3] > 128)
        if not len(ys):
            raise ValueError("Missing garment at sampled column")
        predicted.append(int(ys[-1]))
    report = {
        "hem_y_photo": observed,
        "hem_y_mesh": predicted,
        "mean_abs_error_px": round(
            float(np.mean(np.abs(np.subtract(observed, predicted)))), 2
        ),
    }
    if front:
        report.update({"photo": marks(source), "mesh": marks(mesh)})
    return report


scores = {}
with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=shutil.which("chromium"), args=["--enable-unsafe-swiftshader"]
    )
    p = b.new_page(ignore_https_errors=True)
    p.on("pageerror", lambda e: print(e))
    p.route("**/api/analytics/**", lambda r: r.fulfill(json={}))
    p.goto(args.origin.rstrip("/") + "/")
    for name, pic in [("front", args.front), ("back", args.back)]:
        s = p.evaluate(
            """async({entry,prod,src})=>{
   const {fitting}=await import(entry)
   const image=new Image();image.src=src;await image.decode()
   const canvas=()=>document.createElement('canvas'),view=canvas(),base=canvas()
   const context=base.getContext('2d')
   const proto=CanvasRenderingContext2D.prototype,draw=proto.drawImage,trans=proto.translate
   let fabric=null,ox,oy
   proto.drawImage=function(...args){
     let res=draw.apply(this,args)
     if(args[0]===image){base.width=this.canvas.width;base.height=this.canvas.height;draw.call(context,this.canvas,0,0)}
     if(args[0] instanceof HTMLCanvasElement && args[0].getContext("webgl2") && this.canvas!==view)fabric=this.canvas.toDataURL()
     return res
   }
   proto.translate=function(x,y){if(this.canvas===view){ox=-x;oy=-y}return trans.call(this,x,y)}
   let ctr={groups:[[prod]],fit:{scale:1,shift:0},held:false,size:'M',measurements:{},calibration:0,progress:()=>{},report:()=>{},available:()=>{}}
   const finish=fitting(image,view,'fixture',()=>ctr,()=>{},()=>{})
   const begin=performance.now()
   while((!fabric || view.dataset.mode!=='3d') && performance.now()-begin<18000)await new Promise(r=>setTimeout(r,10))
   proto.drawImage=draw;proto.translate=trans
   if(!fabric)throw Error('No garment layer')
   const input=base.toDataURL()
   context.drawImage(view,Math.round(ox),Math.round(oy))
   const result=base.toDataURL()
   finish()
   return {input,fabric,result}
  }""",
            {
                "entry": entry,
                "prod": kit,
                "src": "data:image/webp;base64,"
                + base64.b64encode(Path(pic).read_bytes()).decode(),
            },
        )
        frames = {}
        for k, v in s.items():
            data = base64.b64decode(v.split(",")[1])
            (args.output / f"{name}_{k}.png").write_bytes(data)
            frames[k] = cv.imdecode(
                np.frombuffer(data, dtype=np.uint8), cv.IMREAD_UNCHANGED
            )
        scores[name] = compare(frames["input"], frames["fabric"], name == "front")
    b.close()
report = json.dumps(scores, indent=2)
print(report)
(args.output / "score.json").write_text(report + "\n")

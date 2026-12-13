"""Frame-accurate test of the bundled live renderer. Camera frames decoded with ffmpeg."""

import argparse
import base64
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright
from pose_override import override_pose

parser = argparse.ArgumentParser(
    description="Offline test on a local 30 fps portrait clip, no audio"
)
parser.add_argument("movie", type=Path)
parser.add_argument("output", type=Path)
parser.add_argument("--origin", default="https://localhost:3000")
parser.add_argument("--build", type=Path, default=Path(__file__).resolve().parents[1])
parser.add_argument(
    "--lead-in",
    type=int,
    default=0,
    help="Repeat the first frame N times before the clip to isolate fit from startup. Omit those frames from the output.",
)
parser.add_argument(
    "--bench",
    action="store_true",
    help="KITMIRROR-Bench 468x832 mirrored source, decode without JPEG loss",
)
parser.add_argument(
    "--layers",
    action="store_true",
    help="Save lossless raw green, shaded and final passes of the same pose",
)
parser.add_argument(
    "--stride",
    type=int,
    choices=[1, 2],
    default=1,
    help="Use every frame or simulate 15 Hz tracking",
)
parser.add_argument(
    "--items",
    default="home",
    help="Catalog IDs in a single outfit, e.g. home,scarf,cap",
)
args = parser.parse_args()
suffix = "png" if args.bench or args.layers else "jpg"
if not 0 <= args.lead_in <= 180:
    parser.error("Choose between 0 and 180 extra frames")
root = args.build
catalog = {
    p["id"]: p
    for p in json.loads((root / "backend/products.json").read_text(encoding="utf-8"))
}
try:
    products = [catalog[k.strip()] for k in args.items.split(",")]
except KeyError as e:
    parser.error(f"Unknown product {e}")
out = args.output
out.mkdir(exist_ok=False, parents=True)
temp = tempfile.TemporaryDirectory()
source = Path(temp.name)
subprocess.run(
    [
        "ffmpeg",
        "-v",
        "error",
        "-i",
        str(args.movie.resolve()),
        "-an",
        "-vf",
        "hflip"
        if args.bench
        else "fps=30,scale=480:854:force_original_aspect_ratio=decrease,pad=480:854:(ow-iw)/2:(oh-ih)/2",
        "-threads",
        "4",
        "-q:v",
        "1",
        "-start_number",
        "0",
        str(source / ("%03d." + suffix)),
    ],
    check=True,
)
entry = "/assets/" + next((root / "dist/assets").glob("fitting-*.js")).name
with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=shutil.which("chromium"), args=["--enable-unsafe-swiftshader"]
    )
    p = b.new_page(ignore_https_errors=True)
    p.on("pageerror", lambda e: print(e))
    p.route("**/api/analytics/**", lambda r: r.fulfill(json={}))
    verify_pose = override_pose(p)
    p.goto(args.origin.rstrip("/") + "/")
    p.evaluate(
        """async ({entry,prod,W,H,layers,stride})=>{
   const {fitting}=await import(entry)
   const canvas=()=>document.createElement('canvas')
   const source=canvas(),view=canvas(),output=canvas()
   source.width=output.width=W;source.height=output.height=H
   const raw=source.getContext('2d'),full=output.getContext('2d')
   const feed=document.createElement('video')
   let frame=0,stamp=1000,next,ox=0,oy=0,painted=false,available=false,ready=0,pose=0,mask=0,busy=0,info='',status='',bad=false,landmarks=[],lastImage=-1
   const real=performance.now.bind(performance)
   performance.now=()=>stamp
   Object.defineProperties(feed,{videoWidth:{value:W},videoHeight:{value:H},currentTime:{get:()=>frame/30}})
   const proto=CanvasRenderingContext2D.prototype,draw=proto.drawImage,translate=proto.translate
   proto.drawImage=function(...args){
      if(args[0]===feed)args[0]=source
      return draw.apply(this,args)
   }
   proto.translate=function(x,y){if(this.canvas===view&&x<=0&&y<=0&&this.getTransform().isIdentity){ox=-x;oy=-y;painted=true}return translate.call(this,x,y)}
   window.Worker=class extends Worker{
     constructor(...args){super(...args)
       this.addEventListener('message',({data})=>{
         busy--
         if(data==='ready')ready++
         if(data==='error')bad=true
         if(data?.poses){pose++;landmarks=data.poses.map(ps=>[0,11,12,13,14,15,16,19,20,23,24].map(i=>[ps[i].x,ps[i].y,ps[i].z,ps[i].visibility]))}
         if(data?.data)mask++
       })
     }
     postMessage(...args){
       busy++
       super.postMessage(...args)
     }
   }
   let raf=window.requestAnimationFrame.bind(window)
   let capture=false
   window.requestAnimationFrame=f=>{if(capture){next=f;return 0}return raf(f)}
   let pct=null
   const ctr={groups:[prod],fit:{scale:1,shift:0},held:false,size:'M',measurements:{},calibration:0,progress:(value,text)=>{pct=value;info=text},report:()=>{},available:ok=>available=ok}
   const flat=canvas(),shade=canvas()
   if(layers){
     flat.width=shade.width=W;flat.height=shade.height=H
     ctr.debugLayers=(mesh,shaded,b)=>{
       for(const [cv,layer] of [[flat,mesh],[shade,shaded]]){
         const ctx=cv.getContext('2d')
         ctx.setTransform(-1,0,0,1,W,0);ctx.drawImage(source,0,0);ctx.resetTransform()
         if(cv===flat)ctx.drawImage(layer,b.x,b.y,b.width,b.height)
         else ctx.drawImage(layer,0,0)
       }
     }
   }
   const wait=async q=>{const start=real();while(!q()&&!bad&&real()-start<30000)await new Promise(r=>setTimeout(r,3));if(!q()||bad)throw Error('timeout '+frame+' '+[ready,pose,mask,busy,available])}
   capture=true
   window.done=fitting(feed,view,'fixture',()=>ctr,(ok,msg)=>{status=msg},()=>bad=true)
   capture=false
   const tick=t=>{capture=true;stamp=t;next(t);capture=false}
   tick(stamp)
   await wait(()=>ready===2)
   tick(stamp+1)
   await wait(()=>(available||!prod.some(p=>p.model3D))&&pose>=1&&busy===0)
   const init=pose
   window.process=async data=>{
      const im=new Image();im.src=data;await im.decode();raw.drawImage(im,0,0)
      if(layers){for(const cv of [flat,shade]){
        const ctx=cv.getContext('2d');ctx.setTransform(-1,0,0,1,W,0);ctx.drawImage(source,0,0);ctx.resetTransform()
      }}
      frame+=stride;stamp=1050+frame*1000/30
      painted=false
      const old=pose
      const started=real()
      tick(stamp)
      await wait(()=>pose>old&&busy===0)
      await new Promise(r=>setTimeout(r,0))
      await wait(()=>busy===0)
      tick(stamp+1)
      if(painted)lastImage=frame-1
      full.save();full.translate(W,0);full.scale(-1,1);full.drawImage(source,0,0);full.restore()
      const camera=layers ? output.toDataURL() : undefined
      full.drawImage(view,Math.round(ox),Math.round(oy))
      const record={frame:frame-1,pct,pose,mask,lastImage,status,mode:view.dataset.mode,ox,oy,w:view.width,h:view.height,landmarks,ms:real()-started}
      if(layers)return [record,output.toDataURL(),flat.toDataURL(),shade.toDataURL(),camera]
      return [record,output.toDataURL('image/jpeg',.97)]
   }
 }""",
        {
            "entry": entry,
            "layers": args.layers,
            "stride": args.stride,
            "W": 468 if args.bench else 480,
            "H": 832 if args.bench else 854,
            "prod": products,
        },
    )
    with (out / "track.jsonl").open("w") as f:
        for i in range(-args.lead_in, len(list(source.glob("*." + suffix)))):
            if i >= 0 and i % args.stride:
                continue
            data = (
                "data:image/png;base64,"
                if suffix == "png"
                else "data:image/jpeg;base64,"
            ) + base64.b64encode(
                (source / (f"{max(i, 0):03d}.{suffix}")).read_bytes()
            ).decode()
            rec, img, *layers = p.evaluate("data=>window.process(data)", data)
            if i < 0:
                continue
            rec["frame"] = i
            if rec["lastImage"] >= 0:
                rec["lastImage"] -= args.lead_in * args.stride + args.stride - 1
            rec["leadIn"] = args.lead_in
            if args.layers:
                for prefix, dataurl in zip(
                    ["final", "green", "shade", "camera"], [img, *layers]
                ):
                    (out / f"{prefix}-{i:03d}.png").write_bytes(
                        base64.b64decode(dataurl.split(",")[1])
                    )
            else:
                (out / f"{i:03d}.jpg").write_bytes(base64.b64decode(img.split(",")[1]))
            f.write(json.dumps(rec) + "\n")
            if i % 30 == 0:
                f.flush()
                print(
                    i,
                    rec["mode"],
                    rec["mask"],
                    rec["lastImage"],
                    rec["status"],
                    rec["pct"],
                    flush=True,
                )
    p.evaluate("window.done()")
    verify_pose()
    b.close()

temp.cleanup()

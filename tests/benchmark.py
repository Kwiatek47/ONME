"""A/B test with the same moving full-body fixture, camera and viewport."""

import base64
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from pose_override import override_pose

url = os.getenv("TEST_ORIGIN", "https://localhost:3014")
photo = Path(sys.argv[1])
seconds = int(os.getenv("MEASURE_SECONDS", "10"))
fps = int(os.getenv("CAMERA_FPS", "25"))
if not 1 <= fps <= 120:
    raise ValueError("CAMERA_FPS must be between 1 and 120")
movie = photo.suffix.lower() in [".mp4", ".mov", ".webm"]
if movie:
    import tempfile

    temp = tempfile.TemporaryDirectory()
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-i",
            str(photo),
            "-an",
            "-threads",
            "4",
            "-q:v",
            "1",
            str(Path(temp.name) / "%05d.jpg"),
        ],
        check=True,
    )
    files = sorted(Path(temp.name).glob("*.jpg"))
    source = files[0].read_bytes()
else:
    source = photo.read_bytes()
with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=shutil.which("chromium"), args=["--enable-unsafe-swiftshader"]
    )
    page = b.new_page(
        ignore_https_errors=True, viewport={"width": 1080, "height": 1920}
    )
    page.on("pageerror", lambda e: print(e))
    verify_pose = override_pose(page)
    page.goto(url)
    page.locator(".rail button").nth(1).click()
    page.locator(".quickBottom button").click()
    if movie:
        page.locator(".gridlist button").nth(0).click()
    if movie:
        page.evaluate("window.framesForTest=[]")
        for i in range(0, len(files), 20):
            page.evaluate(
                """async list=>{for(const u of list){const img=new Image();img.src=u; await img.decode();window.framesForTest.push(img)}}""",
                [
                    "data:image/jpeg;base64,"
                    + base64.b64encode(f.read_bytes()).decode()
                    for f in files[i : i + 20]
                ],
            )
    page.evaluate(
        """async ({src,profile,zoom,movie,fps})=>{
      const im=new Image(); im.src=src;await im.decode()
      const stream=document.createElement('canvas'),source=stream.getContext('2d')
      stream.width=1280;stream.height=720
      const samples={}
      const log=(key,value)=>{(samples[key]??=[]).push(value)}
      const now=()=>performance.now()
      const measure=(proto,name,label)=>{const fn=proto[name]
       proto[name]=function(...args){
        const t=now()
        const res=fn.apply(this,args)
        log(label||name,now()-t)
        return res
       }}
      if(profile) {
       measure(CanvasRenderingContext2D.prototype,'getImageData')
       measure(CanvasRenderingContext2D.prototype,'drawImage')
       measure(WebGL2RenderingContext.prototype,'drawElements')
       measure(WebGL2RenderingContext.prototype,'texSubImage2D')
       measure(CanvasRenderingContext2D.prototype,'putImageData')
      }
      // Measure dispatch to the end of the next canvas paint. This is a
      // software timing proxy, excluding camera exposure and display scanout.
      let pendingPose=0
      window.Worker=class extends Worker{
        constructor(...args){super(...args)
          this.addEventListener('message',e=>{
            if(e.data?.poses){log('pose',now()-this.t);pendingPose=this.t}
            if(e.data?.data)log('body',now()-this.t)
          })
        }
        postMessage(...args){this.t=now();super.postMessage(...args)}
      }
      let lastPaint=0,dirty=false
      const C=CanvasRenderingContext2D.prototype,draw=C.drawImage
      C.drawImage=function(...args){
        if(this.canvas.isConnected) dirty=true
        return draw.apply(this,args)
      }
      const raf=window.requestAnimationFrame.bind(window)
      window.requestAnimationFrame=cb=>raf(t=>{
        const drawStart=now()
        dirty=false
        cb(t)
        if(dirty && start){
          if(lastPaint)log('interval',t-lastPaint);lastPaint=t
          log('draw',now()-drawStart)
          if(pendingPose>=start && pendingPose)log('poseToPaint',now()-pendingPose)
          pendingPose=0
        }
      })
      if(movie){
        stream.width=im.naturalWidth;stream.height=im.naturalHeight
        window.player={currentTime:0,ended:false,play(){this.s=now()}}
        const send=()=>{
          if(window.player.s)window.player.currentTime=(now()-window.player.s)/1000
          let i=Math.floor(window.player.currentTime*30)
          if(i>=window.framesForTest.length)window.player.ended=true
          source.drawImage(window.framesForTest[Math.min(i,window.framesForTest.length-1)],0,0)
          log("input",now())
        }
        send();setInterval(send,1000/30)
        navigator.mediaDevices.getUserMedia=async()=>stream.captureStream(30)
      }else{
      const tick=()=>{
        const t=now()
        source.fillStyle='#ccc';source.fillRect(0,0,1280,720)
        const h=720*zoom, w=im.naturalWidth/im.naturalHeight*h
        source.drawImage(im,(1280-w)/2+(window.moving?72*Math.sin(t*.0018):0),zoom===1?0:-63,w,h)
        log('input',t)
      }
      tick();setInterval(tick,1000/fps)
      navigator.mediaDevices.getUserMedia=async()=>stream.captureStream(fps)
      }
      const play=HTMLVideoElement.prototype.play
      HTMLVideoElement.prototype.play=function(...args){
        if(this.srcObject && this.requestVideoFrameCallback){
          const seen=()=>{log('video',now());this.requestVideoFrameCallback(seen)}
          this.requestVideoFrameCallback(seen)
        }
        return play.apply(this,args)
      }
      let start=0
      window.begin=()=>{start=now();lastPaint=0;for(const key in samples)samples[key]=[]}
      window.summary=()=>{
        let duration=(now()-start)/1000,r={}
        for(const [k,a] of Object.entries(samples)){
          if(!a.length)continue
          if(k==='input'||k==='video'){r[k]={hz:Math.round(100*a.length/duration)/100};continue}
          const vals=a.slice().sort((a,b)=>a-b)
          const avg=a.reduce((s,n)=>s+n,0)/a.length
          const round=n=>Math.round(100*n)/100
          r[k]={hz:round(a.length/duration),avg:round(avg),p50:round(vals[vals.length>>1]),p95:round(vals[Math.floor(vals.length*.95)])}
        }
        return r
      }
    }""",
        {
            "src": ("data:image/jpeg;base64," if movie else "data:image/webp;base64,")
            + base64.b64encode(source).decode(),
            "movie": movie,
            "fps": fps,
            "profile": bool(os.getenv("PROFILE")),
            "zoom": float(os.getenv("ZOOM", "1")),
        },
    )
    page.get_by_text("Włącz kamerę").click()
    canvas = page.locator(".mirror>canvas")
    expect(canvas).to_have_attribute("data-mode", "3d", timeout=20000)
    if movie:
        canvas.evaluate("""e=>{
          window.modes=[]
          const watch=()=>{
            if(window.player.s && !window.player.ended)
              window.modes.push([window.player.currentTime,e.dataset.mode])
            requestAnimationFrame(watch)
          }
          watch()
        }""")
    recording = os.getenv("RECORD_WEBM")
    if recording:
        canvas.evaluate("""e=>{
          const chunks=[]
          const recorder=new MediaRecorder(e.captureStream(60),{mimeType:'video/webm;codecs=vp8',videoBitsPerSecond:5000000})
          recorder.ondataavailable=ev=>chunks.push(ev.data)
          window.finishRecording=()=>new Promise(resolve=>{
            recorder.onstop=()=>{
              const reader=new FileReader()
              reader.onload=()=>resolve(reader.result.split(',')[1])
              reader.readAsDataURL(new Blob(chunks))
              recorder.stream.getTracks().forEach(t=>t.stop())
            }
            recorder.stop()
          })
          recorder.start()
        }""")
    page.evaluate("window.moving=true")
    if movie:
        page.wait_for_timeout(1350)
        page.evaluate("window.player.play()")
        page.wait_for_function("window.player.currentTime>=2.2")
        page.evaluate("begin()")
        page.wait_for_function("window.player.ended", timeout=120000)
    else:
        page.wait_for_timeout(4000)
        page.evaluate("begin()")
        page.wait_for_timeout(seconds * 1000)
    print(url, canvas.evaluate("e=>({...e.dataset})"))
    summary = page.evaluate("summary()")
    print(json.dumps(summary))
    if movie:
        modes = page.evaluate("window.modes")
        print(
            "display samples",
            len(modes),
            "outside 3d",
            sum(m != "3d" for _, m in modes),
        )
        print(
            "mode transitions",
            [
                (round(t, 3), m)
                for i, (t, m) in enumerate(modes)
                if not i or m != modes[i - 1][1]
            ],
        )
    expect(canvas).to_have_attribute("data-mode", "3d")
    if os.getenv("CAPTURE_DIR"):
        page.screenshot(path=str(Path(os.getenv("CAPTURE_DIR")) / "motion.jpg"))
    if recording:
        Path(recording).write_bytes(
            base64.b64decode(page.evaluate("finishRecording()"))
        )
    verify_pose()
    b.close()

if movie:
    temp.cleanup()

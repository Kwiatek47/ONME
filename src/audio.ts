import { api } from "./lib";
let context: AudioContext | undefined,
  playing: AudioBufferSourceNode | undefined,
  generation = 0;
export function unlock() {
  if (!window.AudioContext) return;
  context ??= new AudioContext();
  if (context.state === "suspended") void context.resume();
}
export function silence() {
  generation++;
  if (localSpeech) {
    window.speechSynthesis.cancel();
    localSpeech = false;
  }
  playing?.stop();
  playing = undefined;
}
let localSpeech = false;
export function polishVoice() {
  return window.speechSynthesis
    ?.getVoices()
    .find((v) => v.localService && /^pl(-|_|$)/i.test(v.lang));
}
export async function speak(text: string, piper = true) {
  silence();
  const id = generation;
  if (!piper) {
    const voice = polishVoice();
    if (!voice) throw Error("Brak lokalnego głosu.");
    const line = new SpeechSynthesisUtterance(text);
    line.voice = voice;
    line.lang = voice.lang;
    localSpeech = true;
    await new Promise<void>((done, fail) => {
      line.onend = () => done();
      line.onerror = () =>
        generation === id ? fail(Error("Błąd głosu.")) : done();
      window.speechSynthesis.speak(line);
    });
    if (generation === id) localSpeech = false;
    return;
  }
  const ctx = context;
  if (!ctx) return;
  for (const sentence of text.match(/[^.!?]+[.!?]*/g) ?? []) {
    for (let i = 0; i < sentence.length; i += 540) {
      if (generation !== id) return;
      const res = await fetch(
        "/api/speech/synthesize?text=" +
          encodeURIComponent(sentence.slice(i, i + 540)),
      );
      if (!res.ok) throw Error("Głos jest niedostępny.");
      const pcm = new DataView(await res.arrayBuffer());
      if (generation !== id) return;
      const buffer = ctx.createBuffer(
        1,
        Math.floor(pcm.byteLength / 2),
        Number(res.headers.get("X-Sample-Rate")) || 22050,
      );
      const samples = buffer.getChannelData(0);
      for (let j = 0; j < samples.length; j++)
        samples[j] = pcm.getInt16(j * 2, true) / 32768;
      const node = ctx.createBufferSource();
      playing = node;
      node.buffer = buffer;
      node.connect(ctx.destination);
      await new Promise<void>((done) => {
        node.onended = () => done();
        node.start();
      });
    }
  }
}

function wav(blocks: Float32Array[], rate: number) {
  const n = blocks.reduce((a, b) => a + b.length, 0);
  const data = new DataView(new ArrayBuffer(44 + n * 2));
  const write = (off: number, str: string) =>
    [...str].forEach((ch, i) => data.setUint8(off + i, ch.charCodeAt(0)));
  write(0, "RIFF");
  data.setUint32(4, 36 + n * 2, true);
  write(8, "WAVEfmt ");
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, 1, true);
  data.setUint32(24, rate, true);
  data.setUint32(28, rate * 2, true);
  data.setUint16(32, 2, true);
  data.setUint16(34, 16, true);
  write(36, "data");
  data.setUint32(40, n * 2, true);
  let offset = 44;
  for (const block of blocks)
    for (const value of block) {
      data.setInt16(offset, Math.max(-1, Math.min(1, value)) * 32767, true);
      offset += 2;
    }
  const form = new FormData();
  form.append(
    "file",
    new Blob([data.buffer], { type: "audio/wav" }),
    "voice.wav",
  );
  return form;
}

export async function record(signal: AbortSignal) {
  silence();
  unlock();
  if (!context || !navigator.mediaDevices)
    throw Error("Mikrofon wymaga połączenia HTTPS.");
  const ctx = context;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const stop = () => stream.getTracks().forEach((t) => t.stop());
  if (signal.aborted) {
    stop();
    return;
  }
  try {
    await ctx.audioWorklet.addModule("/recorder.js");
    if (signal.aborted) {
      stop();
      return;
    }
    const input = ctx.createMediaStreamSource(stream),
      node = new AudioWorkletNode(ctx, "pcm-recorder");
    const blocks: Float32Array[] = [];
    node.port.onmessage = (e) => blocks.push(e.data);
    input.connect(node);
    node.connect(ctx.destination);
    const close = () => {
      stop();
      node.disconnect();
      input.disconnect();
      node.port.close();
    };
    signal.addEventListener("abort", close, { once: true });
    return async () => {
      signal.removeEventListener("abort", close);
      close();
      return (
        await api<{ text: string }>(
          "speech/transcribe",
          wav(blocks, ctx.sampleRate),
          signal,
        )
      ).text;
    };
  } catch (error) {
    stop();
    throw error;
  }
}

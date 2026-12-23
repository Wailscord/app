export async function previewCamera(_kind: "audio" | "video", signal: AbortSignal, onEnded: () => void, sound = false): Promise<MediaStream> {
  signal.throwIfAborted();
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Camera test pattern unavailable");
  const colors = ["#eaeaea", "#e2ca5a", "#56cece", "#5cbb78", "#bd6bb8", "#e66565", "#5865f2", "#18191c"];
  const stream = canvas.captureStream(24);
  stream.getVideoTracks()[0].addEventListener("ended", onEnded, { signal });
  for (const [i, color] of colors.entries()) {
    ctx.fillStyle = color;
    ctx.fillRect(i * 80, 0, 80, 230);
  }
  const draw = () => {
    ctx.fillStyle = "#111214";
    ctx.fillRect(0, 230, 640, 130);
    ctx.fillStyle = "#fff";
    ctx.fillRect(Math.floor(performance.now() / 5) % 640, 236, 5, 64);
  };
  draw();
  const timer = setInterval(draw, 1000 / 24);
  signal.addEventListener("abort", () => {
    clearInterval(timer);
    for (const track of stream.getTracks()) track.stop();
  }, { once: true });
  if (sound) {
    const context = new AudioContext({ sampleRate: 48_000 });
    signal.addEventListener("abort", () => { void context.close(); }, { once: true });
    const output = context.createMediaStreamDestination();
    const tone = context.createOscillator();
    tone.connect(output);
    tone.start();
    stream.addTrack(output.stream.getAudioTracks()[0]);
    await context.resume();
  }
  return stream;
}

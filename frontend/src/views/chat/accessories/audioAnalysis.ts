let context: AudioContext | undefined;
const analysers = new WeakMap<HTMLMediaElement, AnalyserNode>();
const START_TIMEOUT = 1000;

async function start(audio: AudioContext) {
  if (audio.state !== "running") await Promise.race([audio.resume(), new Promise((resolve) => setTimeout(resolve, START_TIMEOUT))]);
  return audio.state === "running";
}

export async function analyserOf(audio: HTMLMediaElement): Promise<AnalyserNode | undefined> {
  context ??= new AudioContext();
  if (!await start(context)) return;
  const known = analysers.get(audio);
  if (known) return known;
  const source = context.createMediaElementSource(audio);
  const analyser = context.createAnalyser();
  source.connect(context.destination);
  source.connect(analyser);
  const running = context;
  audio.addEventListener("play", () => void running.resume());
  analysers.set(audio, analyser);
  return analyser;
}

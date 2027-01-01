const SILENCE = -100;
const listeners = new Set<(db: number) => void>();
const sources = new Set<() => void>();

function report(db: number) {
  for (const listener of listeners) listener(db);
}

export function watchInputLevel(listener: (db: number) => void) {
  listeners.add(listener);
  for (const update of sources) update();
  return () => {
    listeners.delete(listener);
    for (const update of sources) update();
  };
}

export function meterInput(input: AudioNode, signal: AbortSignal) {
  if (signal.aborted) return;
  let level: AnalyserNode | undefined;
  let frame = 0;
  function start() {
    const analyser = level = input.context.createAnalyser();
    analyser.fftSize = 1024;
    input.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    function measure() {
      analyser.getFloatTimeDomainData(samples);
      let energy = 0;
      for (const sample of samples) energy += sample * sample;
      report(Math.max(SILENCE, Math.min(0, 10 * Math.log10(energy / samples.length))));
      frame = requestAnimationFrame(measure);
    }
    measure();
  }
  function stop() {
    if (!level) return;
    cancelAnimationFrame(frame);
    input.disconnect(level);
    level = undefined;
    report(SILENCE);
  }
  function update() {
    if (!listeners.size || signal.aborted) stop();
    else if (!level) start();
  }
  sources.add(update);
  signal.addEventListener("abort", () => {
    sources.delete(update);
    stop();
  }, { once: true });
  update();
}

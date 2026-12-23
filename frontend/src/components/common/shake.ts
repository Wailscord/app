export function shakeApp(duration = 200, intensity = 2) {
  if (typeof document === "undefined" || document.documentElement.classList.contains("reduce-motion")) return;
  const frames = Array.from({ length: 7 }, (_, i) => ({
    transform: `translate3d(${i % 2 ? intensity : -intensity}px, ${(Math.random() * 2 - 1) * intensity}px, 0)`,
  }));
  document.getElementById("app-mount")?.animate([{ transform: "none" }, ...frames, { transform: "none" }], { duration });
}

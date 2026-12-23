export type HourCycle = "AUTO" | "H12" | "H23";

export let hourCycle: "h12" | "h23" | undefined;

export function setHourCycle(next: HourCycle): void {
  hourCycle = next === "H12" ? "h12" : next === "H23" ? "h23" : undefined;
}

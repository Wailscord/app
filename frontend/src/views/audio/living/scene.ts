import { t, type MessageKey } from "@/i18n";

export interface Position { x: number; y: number }
export type Background = 0 | 1;
export interface Placement { seat: number; position: Position }

export const scenes = [
  {
    art: "115cd3793681c8ac2115ad228f6b572346ddfda52ca2b403fe8397554e19aed0.webp",
    height: 3208,
    plant: { x: 45.57, y: 50.62 },
    duck: { x: 67.3, y: 45, art: "d9d44ce10fed728c82dc6c0b3b5aa0fdc8123f119ce8a9ac6e41b995e4e599c4.png" },
    pad: { x: 81.5, y: 84.5 },
    seats: [
      { x: 13.6, y: 56.8 }, { x: 27.5, y: 50.5 }, { x: 40.5, y: 44.5 }, { x: 12.5, y: 69 }, { x: 23.5, y: 75 }, { x: 12.5, y: 85 },
      { x: 38, y: 63 }, { x: 45, y: 60 }, { x: 51.7, y: 57 }, { x: 58, y: 60 }, { x: 65, y: 63 },
      { x: 67.4, y: 76.5 }, { x: 79.2, y: 69.2 }, { x: 92.5, y: 76.5 }, { x: 75, y: 90 },
      { x: 85.5, y: 49 }, { x: 94.5, y: 46 }, { x: 96, y: 54 },
      { x: 39.5, y: 7 }, { x: 49.5, y: 10 }, { x: 60, y: 7 }, { x: 36, y: 53.8 },
    ],
    dim: [16, 17, 18],
    screen: [[56.8, 16.15], [75.85, 23], [75.3, 41.3], [56.95, 33.75]],
  }, {
    art: "57484075eadcb2b2e48de8d41457552634a2f8b7f280f903d9322804fbda494c.webp",
    height: 3400,
    plant: { x: 41, y: 46 },
    duck: { x: 64.6, y: 58.5, art: "e83f1cfcbc5663b3f2c813b5b2791d6c00bb23ce233efc799f3fa7c6804783c7.png" },
    pad: { x: 69, y: 78.5 },
    seats: [
      { x: 12, y: 47.8 }, { x: 24.5, y: 43 }, { x: 35.2, y: 38.5 }, { x: 9.5, y: 72 }, { x: 11, y: 87 }, { x: 74, y: 27 },
      { x: 27.5, y: 63 }, { x: 34.5, y: 60 }, { x: 41.2, y: 57 }, { x: 47.5, y: 60 }, { x: 54.5, y: 63 },
      { x: 75.4, y: 74 }, { x: 80.5, y: 88 }, { x: 91.5, y: 80 }, { x: 63, y: 24 },
      { x: 68, y: 15 }, { x: 92, y: 59 }, { x: 80, y: 18 },
      { x: 10, y: 18 }, { x: 22, y: 13 }, { x: 33, y: 9 }, { x: 84, y: 31 },
    ],
    dim: [17],
    screen: [[51.85, 33.5], [69.15, 40.5], [69.3, 57.3], [51.95, 49.1]],
  },
];

export const blurred = "8e37993ad6f8ec19df3a8b32fc1d3c7957fe1e2e8f1c81f6d9d6f7fbe6fec34b.webp";
export const variant = (bucket: number) => bucket === 3 || bucket === 5;
export const sceneName = (index: number) => t("3xb4VY", { number: index + 1 });

export function seatLabel(seat: number) {
  const numbered = (key: MessageKey, number: number) => t("crFI7e", { seatType: t(key), number });
  const directed = (key: MessageKey, position: MessageKey) => t("LFdLjz", { seatType: t(key), position: t(position) });
  if (seat <= 3 || seat === 22) return numbered("ytIYuY", seat === 22 ? 4 : seat);
  if (seat <= 6) return directed("p7JgFM", (["YpJ7QS", "wxkoLF", "Qt29nt"] as const)[seat - 4]);
  if (seat <= 11) return directed("wjBOG8", (["lQKxC5", "WMBV4i", "yG+xS0", "5ZigwU", "iVfA9i"] as const)[seat - 7]);
  if (seat <= 14) return numbered("C+LGlh", seat - 11);
  if (seat === 15) return directed("C+LGlh", "Qt29nt");
  return seat <= 18 ? numbered("lkzfot", seat - 15) : numbered("IE3e0y", seat - 18);
}

export function validPosition(value: unknown): value is Position {
  if (!value || typeof value !== "object" || !("x" in value) || !("y" in value)) return false;
  const { x, y } = value;
  return typeof x === "number" && x >= 0 && x <= 100 && typeof y === "number" && y >= 0 && y <= 100;
}

export function seatAt(background: Background, { seat, position }: Placement) {
  if (seat && scenes[background].seats[seat - 1]) return seat;
  return scenes[background].seats.findIndex(p => p.x === position.x && p.y === position.y) + 1;
}

export function avatarSize(width: number) {
  return width < 200 ? 16 : width < 300 ? 20 : width < 400 ? 32 : width < 500 ? 40 : width < 550 ? 44 : width < 770 ? 56 : 72;
}

export const postures = [
  { id: 4, name: "/4AL9E", label: "GZrfhf", art: "0950f5d9a0385d0f099ee96e70f278a05de20178ba7d06c9986bf9f55c0208bc.png" },
  { id: 1, name: "i338qh", label: "x38hbr", art: "8364adfcae75c957b365eda966967d44deaf9522c9787a423002a3c082480ecd.png" },
  { id: 5, name: "ViDycn", label: "m5tldI", art: "221daf699b1acc35c61c140b4515c123b577f828d410df56f23be5ac62821ab8.png" },
  { id: 2, name: "WsrDmY", label: "WLBG6w", art: "5d2d414857b8528b479383f04d7b7b83ad300128b16ee3224e3421b70535d351.png" },
  { id: 3, name: "kEnnV1", label: "Iq4IWe", art: "1823d9baf6d807879fbef4ca59f30d13678912c5152df22c823defbde8e6e4c0.png" },
] as const;

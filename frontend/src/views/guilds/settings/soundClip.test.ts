import { afterEach, expect, test } from "vitest";
import { emit } from "@/stores/dispatcher";
import { volumeSetting } from "@/utils/volume";
import { soundboardVolume } from "@/views/audio/soundPreview";
import { waveform } from "./soundClip";

afterEach(() => emit("LOGOUT", null));

test("an absent volume setting is audible but an empty protobuf message stays muted", () => {
  const update = (soundboardSettings?: { volume?: number }) => emit("USER_SETTINGS_PROTO_UPDATE", { decoded: { voiceAndVideo: { soundboardSettings } } });
  update();
  expect(soundboardVolume()).toBe(100);
  update({});
  expect(soundboardVolume()).toBe(0);
  update({ volume: 14.35873 });
  expect(soundboardVolume()).toBeCloseTo(50);
  expect(volumeSetting(50)).toBeCloseTo(14.35873);
});

test("silent audio has a flat waveform and no gain reduction", () => {
  const { bars, maxVolume } = waveform(new Float32Array(48));
  expect(bars.every((v) => v === 0)).toBe(true);
  expect(maxVolume).toBe(1);
});

test("sustained loud audio limits upload volume but isolated peaks do not", () => {
  const samples = new Float32Array(48_000).fill(-0.75);
  expect(waveform(samples).maxVolume).toBeCloseTo(0.4);
  samples.fill(0, 0, samples.length - 48);
  const result = waveform(samples);
  expect(result.bars.at(-1)).toBe(1);
  expect(result.maxVolume).toBe(1);
});

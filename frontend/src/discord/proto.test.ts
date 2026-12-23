import { expect, test } from "vitest";
import { decodeSettingsProto, settingsProto } from "./proto";

test("an unrelated settings edit preserves the unsigned fixed64 soundboard timestamp", () => {
  const settings = decodeSettingsProto("ggEbChkJAgAAAAAAAAASDhUAAMhCKQEAAAAAAACA");
  expect(settings.audioContextSettings).toEqual({ user: { "2": { volume: 100, soundboardMutedUntilMs: "9223372036854775809" } } });
  expect(settingsProto({ ...settings, appearance: { developerMode: true } })).toBe("agIQAYIBGwoZCQIAAAAAAAAAEg4VAADIQikBAAAAAAAAgA==");
});

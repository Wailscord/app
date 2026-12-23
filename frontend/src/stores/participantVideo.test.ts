import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { emit } from "./dispatcher";
import { cameraHidden, resetCameraVisibility, setCameraHidden, setSharePreference, setVideosOnly, useParticipantVideo, videoParticipants } from "./participantVideo";
import { getVoiceStatesForChannel } from "./voiceState";

function login(id: string) {
  emit("READY", { user: { id }, guilds: [], cached_call_voice_states: [
    { channel_id: "10", user_id: id, self_video: true },
    { channel_id: "10", user_id: "2", self_video: true },
    { channel_id: "10", user_id: "3", self_stream: true },
    { channel_id: "10", user_id: "4" },
    { channel_id: "20", user_id: "5" },
  ] });
}

function shown(channel = "10") {
  return videoParticipants(channel, getVoiceStatesForChannel(channel)).map((v) => v.user_id);
}

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", { setItem: values.set.bind(values), getItem: values.get.bind(values) });
  login("1");
});

afterEach(() => {
  emit("LOGOUT", null);
  vi.unstubAllGlobals();
});

test("hiding cameras leaves voice membership and published camera flags alone", () => {
  setCameraHidden("1", "1", true);
  setCameraHidden("1", "2", true);
  expect(shown()).toEqual(["1", "2", "3", "4"]);
  expect(getVoiceStatesForChannel("10").filter((v) => v.self_video).map((v) => v.user_id)).toEqual(["1", "2"]);
  setVideosOnly("1", "10", true);
  expect(shown()).toEqual(["3"]);
  expect(shown("20")).toEqual(["5"]);
  setCameraHidden("1", "2", false);
  expect(shown()).toEqual(["2", "3"]);
  emit("VOICE_STATE_UPDATE", { channel_id: "10", user_id: "3", self_stream: false });
  emit("VOICE_STATE_UPDATE", { channel_id: "10", user_id: "2", self_video: false });
  expect(shown()).toEqual([]);
  setVideosOnly("1", "10", false);
  expect(shown()).toEqual(["1", "2", "3", "4"]);
});

test("camera choices and the self-view warning survive reconnects without crossing accounts", () => {
  setCameraHidden("1", "1", true, true);
  setCameraHidden("1", "2", true);
  setVideosOnly("1", "10", true);
  emit("LOGOUT", null);
  login("6");
  setVideosOnly("1", "10", true);
  setCameraHidden("1", "2", true);
  expect(useParticipantVideo.getState().skipConfirmation).toBe(false);
  expect(cameraHidden("2")).toBe(false);
  expect(shown()).toEqual(["6", "2", "3", "4"]);
  login("1");
  expect(shown()).toEqual(["3"]);
  expect(useParticipantVideo.getState().skipConfirmation).toBe(true);
  setCameraHidden("1", "1", false);
  login("1");
  expect(shown()).toEqual(["1", "3"]);
});

test("a voice reset clears only the current account's hidden cameras and preserves blocks and roster filters", () => {
  setCameraHidden("1", "1", true);
  setCameraHidden("1", "2", true);
  setVideosOnly("1", "10", true);
  resetCameraVisibility("6");
  expect(shown()).toEqual(["3"]);
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "2" });
  resetCameraVisibility("1");
  expect(shown()).toEqual(["1", "3"]);
  emit("RELATIONSHIP_UNIGNORE_USER_SUCCESS", { userId: "2" });
  login("1");
  expect(shown()).toEqual(["1", "2", "3"]);
});

test("local preview focus and warning preferences survive device reset without crossing accounts", () => {
  setSharePreference("1", "pausePreviewWhenUnfocused", false);
  setSharePreference("1", "skipConfirmation", true);
  setCameraHidden("1", "1", true);
  resetCameraVisibility("1");
  login("6");
  expect(useParticipantVideo.getState()).toMatchObject({ pausePreviewWhenUnfocused: true, skipConfirmation: false });
  setSharePreference("1", "pausePreviewWhenUnfocused", true);
  login("1");
  expect(useParticipantVideo.getState()).toMatchObject({ pausePreviewWhenUnfocused: false, skipConfirmation: true });
  expect(cameraHidden("1")).toBe(false);
});

test("blocking or ignoring suppresses video without changing the saved camera choice", () => {
  setVideosOnly("1", "10", true);
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "2" });
  emit("RELATIONSHIP_ADD", { id: "3", user_id: "3", type: 2 });
  expect(cameraHidden("2")).toBe(true);
  expect(shown()).toEqual(["1"]);
  emit("RELATIONSHIP_UNIGNORE_USER_SUCCESS", { userId: "2" });
  expect(shown()).toEqual(["1", "2"]);
  setCameraHidden("1", "2", true);
  emit("RELATIONSHIP_IGNORE_USER_SUCCESS", { userId: "2" });
  emit("RELATIONSHIP_UNIGNORE_USER_SUCCESS", { userId: "2" });
  expect(cameraHidden("2")).toBe(true);
  expect(shown()).toEqual(["1"]);
});

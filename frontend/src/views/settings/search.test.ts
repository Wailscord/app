import { Fragment } from "react";
import { expect, test } from "vitest";
import { MicrophoneIcon, PaintPaletteIcon, PencilIcon } from "@/icons";
import type { SettingsGroup } from "./pages";
import { searchSettings } from "./search";

const groups: SettingsGroup[] = [
  { label: "Experience", pages: [
    { id: "appearance", label: "Appearance", icon: PaintPaletteIcon, component: Fragment, categories: [
      { id: "theme", label: "Theme", terms: ["Dark", "Light"] },
      { id: "streamer-mode", label: "Streamer Mode", controls: ["Hide personal information", "Disable sounds"] },
    ] },
    { id: "voice", label: "Voice & Video", icon: MicrophoneIcon, component: Fragment },
  ] },
  { label: "Extensions", pages: [{ id: "mcp", label: "MCP Server", icon: PencilIcon, component: Fragment, ext: "mcp" }] },
];

function results(text: string) {
  return searchSettings(groups, text).groups.flatMap((group) => group.pages);
}

test("a group or page match keeps all children, but a category match hides siblings", () => {
  expect(results(" xpRncE ").map((p) => p.id)).toEqual(["appearance", "voice"]);
  expect(results("apprnc")[0].categories?.map((c) => c.id)).toEqual(["theme", "streamer-mode"]);
  expect(results("strmr")[0].categories?.map((c) => c.id)).toEqual(["streamer-mode"]);
  expect(results("dark")[0].categories?.map((c) => c.id)).toEqual(["theme"]);
});

test("control matches narrow only the matching category and clear without changing the directory", () => {
  const match = results("HIDE prs")[0];
  expect(match.categories?.map((c) => [c.id, c.rowQuery])).toEqual([["streamer-mode", "hide prs"]]);
  expect(results("")[0].categories?.map((c) => [c.id, c.rowQuery])).toEqual([["theme", undefined], ["streamer-mode", undefined]]);
});

test("a query cannot span labels or leave a spurious Log Out result", () => {
  for (const text of ["dark light", "theme streamer", "hide sounds"]) {
    expect(searchSettings(groups, text)).toEqual({ groups: [], logout: false });
  }
  expect(searchSettings(groups, "log out")).toEqual({ groups: [], logout: true });
  expect(results("mcp srv").map((p) => p.id)).toEqual(["mcp"]);
});

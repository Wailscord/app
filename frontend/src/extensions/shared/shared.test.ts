import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import * as client from "./client";
import * as icons from "./icons";

const declared = (file: string) => [...readFileSync(`extension-api/${file}`, "utf8").matchAll(/^export declare (?:const|function) (\w+)/gm)].map(([, name]) => name);

test("the published types name exactly what extensions can import", () => {
  const names = ["components.d.ts", "context.d.ts", "discord.d.ts", "helpers.d.ts", "hooks.d.ts"].flatMap(declared).sort();
  expect(names).toEqual(Object.keys(client).sort());
  expect(declared("icons.d.ts")).toEqual(Object.keys(icons).filter((name) => name.endsWith("Icon")).sort());
});

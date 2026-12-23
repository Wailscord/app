import { expect, test } from "vitest";
import { appDestination, destination } from "@/markdown/links";
import { parseRoute } from "./index";

test("project links address a view, discarding workspace input and secrets before navigation", () => {
  for (const [source, expected] of [
    ["/conjure", "/conjure"], ["/conjure/33", "/conjure/33"], ["/conjure/app/44", "/conjure/app/44"],
    ["/channels/12/conjuring", "/channels/12/conjuring"], ["/channels/12/conjuring/33", "/channels/12/conjure/33"],
    ["/channels/12/conjure/33", "/channels/12/conjure/33"],
  ]) {
    const input = source + "/?prompt=private&ticket=private#launch";
    const target = { kind: "page", path: expected };
    expect(appDestination(input)).toEqual(target);
    for (const prefix of ["", "discord://-", "https://discord.com"]) expect(destination(prefix + input)).toEqual(target);
    expect(parseRoute(input)).toEqual(parseRoute(expected));
  }
  expect(parseRoute("/conjure/app/44")).toEqual({ name: "conjure", guildId: null, projectId: "44", pinned: true });
  expect(parseRoute("/channels/12/conjuring/33")).toEqual({ name: "conjure", guildId: "12", projectId: "33" });
});

test("non-canonical project links are neither channel IDs nor private lookup capabilities", () => {
  for (const path of ["/conjure/app", "/conjure/app/0", "/conjure/01", "/conjure/18446744073709551616", "/conjure/1/launch",
    "/channels/0/conjuring", "/channels/1/conjure", "/channels/1/conjuring/0", "/channels/@me/conjure/1", "/conjure/2/../1"]) {
    expect(parseRoute(path).name).toBe("not-found");
    expect(appDestination(path)).toBeUndefined();
    expect(destination("discord://-" + path)).toBeUndefined();
  }
});

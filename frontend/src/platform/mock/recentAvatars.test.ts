import { beforeEach, expect, test } from "vitest";
import { G } from "./fixtures/guilds";
import { ME } from "./fixtures/users";
import { request } from "./index";
import { media } from "./media";
import { recentAvatarFixture, type MockAvatar } from "./recentAvatars";
import { isRecord } from "./rest/core";
import { mockState } from "./state";

const guild = G.homelab;
const account = "/users/@me";
const server = `/guilds/${guild.id}/members/@me`;
const archive = `${account}/avatars`;
const patch = (path: string, body: unknown) => request("PATCH", path, null, body);
type Listing = Omit<MockAvatar, "data">;

function history() {
  const { body } = request("GET", archive, null, null);
  if (!isRecord(body) || !Array.isArray(body.avatars)) throw new Error("Missing avatar history");
  return body.avatars.map((row): Listing => {
    if (!isRecord(row) || "data" in row || typeof row.id !== "string" || typeof row.storage_hash !== "string" ||
        (row.description !== null && typeof row.description !== "string")) throw new Error("Invalid archived avatar");
    return { id: row.id, storage_hash: row.storage_hash, description: row.description };
  });
}

function download({ id, storage_hash }: Listing) {
  return media(new URL(`https://cdn.discordapp.com/avatars/${ME.id}/archived/${id}/${storage_hash}.webp?size=1024`));
}

beforeEach(() => {
  const member = guild.members.find((m) => m.user_id === ME.id);
  if (!member) throw new Error("Missing mock membership");
  const original = { avatar: ME.avatar, premium_type: ME.premium_type };
  const previous = member.avatar;
  const state = mockState();
  const saved = state.recentAvatars;
  state.recentAvatars = recentAvatarFixture();
  return () => {
    patch(account, { avatar: null });
    patch(server, { avatar: null });
    Object.assign(ME, original);
    member.avatar = previous;
    state.recentAvatars = saved;
  };
});

test("deleting a restored archive invalidates the download but not either active avatar", () => {
  const [png, gif] = history();
  const data = download(gif);
  expect(data).toMatch(/^data:image\/gif;base64,/);
  expect(download({ ...gif, id: png.id })).toBe("data:,");
  for (const path of [server, account]) {
    expect(patch(path, { avatar_id: gif.id }).body).toMatchObject({ avatar: gif.storage_hash });
  }
  expect(history()).toEqual([gif, png]);
  expect(request("DELETE", `${archive}/${gif.id}`, null, null).status).toBe(204);
  expect(download(gif)).toBe("data:,");
  expect(patch(account, { avatar_id: gif.id }).status).toBe(400);
  expect(history()).toEqual([png]);
  for (const path of [`avatars/${ME.id}`, `guilds/${guild.id}/users/${ME.id}/avatars`]) {
    expect(media(new URL(`https://cdn.discordapp.com/${path}/${gif.storage_hash}.gif`))).toBe(data);
  }
});

test("re-upload updates description in place and the seventh distinct upload evicts the oldest", () => {
  const [png, gif] = history();
  const avatar = download(png);
  expect(patch(account, { avatar, avatar_description: "Hills" }).status).toBe(200);
  expect(history()).toEqual([{ ...png, description: "Hills" }, gif]);
  for (let n = 0; n < 5; n++) {
    expect(patch(account, { avatar: `data:image/png;base64,${btoa(`image ${n}`)}`, avatar_description: String(n) }).status).toBe(200);
  }
  expect(history().map((entry) => entry.description)).toEqual(["4", "3", "2", "1", "0", "Hills"]);
  expect(download(gif)).toBe("data:,");
  expect(download(png)).toBe(avatar);
});

test("animated WebP uploads and archived selections respect Nitro and reject conflicting fields atomically", () => {
  const avatar = "data:image/webp;base64,UklGRoQAAABXRUJQVlA4WAoAAAACAAAAAQAAAQAAQU5JTQYAAAAAAAAAAABBTk1GKAAAAAAAAAAAAAEAAAEAAGQAAAJWUDhMDwAAAC8BQAAABxD9j/4HIqL/AQBBTk1GKAAAAAAAAAAAAAEAAAEAAGQAAAJWUDhMDwAAAC8BQAAAB9D/iP4HIqL/AQA=";
  expect(patch(server, { avatar }).status).toBe(200);
  const initial = history();
  const [webp, png, gif] = initial;
  expect(webp.storage_hash).toMatch(/^a_/);
  ME.premium_type = 3;
  expect(patch(account, { avatar }).status).toBe(403);
  for (const { id } of [webp, gif]) expect(patch(account, { avatar_id: id }).status).toBe(403);
  expect(patch(server, { avatar_id: png.id }).status).toBe(403);
  expect(patch(account, { avatar_id: png.id, avatar_description: "Replacement" }).status).toBe(400);
  expect(patch(account, { avatar_id: png.id, avatar: null }).status).toBe(400);
  expect(history()).toEqual(initial);
  expect(patch(account, { avatar_id: png.id }).body).toMatchObject({ avatar: png.storage_hash });
});

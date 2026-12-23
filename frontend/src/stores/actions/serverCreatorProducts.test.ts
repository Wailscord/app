import { afterEach, expect, test, vi } from "vitest";
import {
  creatorProduct, MAX_PRODUCT_BYTES, productChanges, productDraft, productFileError, productOrder,
  retainedAttachments, type CreatorProduct,
} from "./serverCreatorProducts";

const draft = { id: "1050000000000000000", guild_id: "10", application_id: "12", published: false, price_tier: null, attachments_count: 0 };
const file = { id: "101", filename: "print.pdf", size: 128 };
const sale = { ...draft, id: "1040000000000000000", name: "Print", description: "Artwork", price_tier: 299, role_id: "109",
  published: true, attachments_count: 1, attachments: [file] };
const preset = { name: "cool-frog", data: "data:image/png;base64,AA==" };

test("draft-only omissions never authorize cross-application, duplicate-file or malformed public records", () => {
  expect(creatorProduct(draft, "10", "12")).toBe(true);
  expect(creatorProduct({ ...draft, published: true }, "10", "12")).toBe(false);
  expect(creatorProduct(sale, "10", "13")).toBe(false);
  expect(creatorProduct({ ...sale, image_asset: { id: "15", application_id: "13" } }, "10", "12")).toBe(false);
  expect(creatorProduct({ ...sale, attachments: [file, file], attachments_count: 2 }, "10", "12")).toBe(false);
  const olderSale = { ...sale, id: "1030000000000000000" };
  expect([draft, olderSale, sale].toSorted(productOrder)).toEqual([sale, olderSale, draft]);
});

test("attachment edits strip signed data and cannot silently clear a missing file list", () => {
  const supplied = { ...file, url: "https://example.invalid/private", uploaded_filename: "wrong-upload" };
  expect(retainedAttachments(sale, [supplied])).toEqual([{ id: file.id, filename: file.filename }]);
  expect(() => retainedAttachments(sale, [{ ...file, id: "555" }])).toThrow();
  expect(() => retainedAttachments({ ...sale, attachments: undefined }, [])).toThrow();
  expect(() => retainedAttachments(sale, [file, file])).toThrow();
  const archive = new File(["data"], "images.ZIP");
  expect(productFileError([], [archive], false)).toBe("ZaXBoD");
  expect(productFileError([{ ...file, size: MAX_PRODUCT_BYTES - 4 }], [archive], true)).toBeUndefined();
  expect(productFileError([{ ...file, size: MAX_PRODUCT_BYTES - 3 }], [archive], true)).toBe("YbdEFK");
});

test("role removal is reversible until save and an existing thumbnail is never submitted implicitly", () => {
  const edit = productDraft(sale);
  expect(productChanges(sale, { ...edit, role: null }, preset).fields).toEqual({ unlink_role: true });
  expect(productChanges(sale, { ...edit, role: undefined }, preset).dirty).toBe(false);
  expect(productChanges(sale, { ...edit, description: "" }, preset).fields).toEqual({ description: "" });
  expect(productChanges(undefined, productDraft(), preset).dirty).toBe(false);
  expect(productChanges(undefined, { ...productDraft(), role: { name: "Fan", color: 123 } }, preset).fields)
    .toEqual({ image: preset.data, image_name: preset.name, create_new_role: true });
});

afterEach(() => vi.unstubAllGlobals());

test("a saved draft cannot publish another product's files, and detaching a role preserves it for role settings", async () => {
  vi.resetModules();
  vi.stubGlobal("location", new URL("http://localhost/?mock&integrations=admin&seller=1"));
  const { request } = await import("@/platform/mock");
  const { appCall } = await import("@/platform/mock/app");
  const { G } = await import("@/platform/mock/fixtures/guilds");
  const { stageProductFile } = await import("@/platform/mock/productFiles");
  appCall("Boot", []);
  const guild = G.lounge;
  const base = `/guilds/${guild.id}/products`;
  const product = request("POST", base, null, { name: "Sketchbook", description: "Prints", price_tier: 299, attachments: [] }).body as CreatorProduct;
  const path = `${base}/listings/${product.id}`;
  const patch = (body: object) => request("PATCH", path, null, body);
  expect(patch({ published: true }).body).toMatchObject({ code: 210021 });
  expect(patch({ attachments: [{ id: "1400000000000007031", filename: "Daylight-desktop.png" }] }).status).toBe(400);
  const upload = new File(["art"], "sketch.jpg");
  const staged = (id: string) => ({ id: "0", filename: upload.name, uploaded_filename: stageProductFile(id, upload) });
  expect(patch({ attachments: [staged("99")] }).status).toBe(400);
  const local = staged(guild.id);
  expect(patch({ attachments: [local, { ...local, id: "1" }] }).status).toBe(400);
  expect(patch({ attachments: [local] }).body).toMatchObject({ attachments_count: 1, attachments: [{ filename: upload.name, size: 3 }] });
  expect(patch({ attachments: [] }).status).toBe(200);
  const linked = patch({ create_new_role: true }).body as CreatorProduct;
  const rolePath = `/guilds/${guild.id}/roles/${linked.role_id}`;
  expect(request("PATCH", rolePath, null, { name: "Sketcher", color: 0x224466 }).status).toBe(200);
  expect(request("PATCH", rolePath, null, { permissions: "8" }).status).toBe(400);
  expect(patch({ published: true }).status).toBe(200);
  expect(patch({ unlink_role: true }).body).toMatchObject({ code: 210021 });
  expect(guild.roles.find((row) => row.id === linked.role_id)?.managed).toBe(true);
  expect(patch({ published: false }).status).toBe(200);
  expect(patch({ unlink_role: true }).body).toMatchObject({ role_id: null });
  expect(guild.roles.find((row) => row.id === linked.role_id)).toMatchObject({ managed: false, name: "Sketcher" });
  expect(request("DELETE", path, null, null).status).toBe(204);
  expect(request("GET", path, null, null).status).toBe(404);
});

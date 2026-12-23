import type { Role } from "@/discord/types";
import { ROLE_LIMIT, validRoleFields } from "@/stores/actions/rolePolicy";
import {
  MAX_PRODUCT_BYTES, MAX_PRODUCT_FILES, MAX_PUBLISHED_PRODUCTS, productFileError, type CreatorProduct, type ProductAttachment,
} from "@/stores/actions/serverCreatorProducts";
import { createNonce } from "@/utils/snowflake";
import { G } from "../fixtures/guilds";
import { mockProductFile, mockProductFileInfo } from "../productFiles";
import type { MockState } from "../state";
import { saveStoreAsset } from "../storeAssets";
import { fail, isRecord, noContent, notFound, ok, type Req, type Route } from "./core";
import { addMockRole, publish, rolePermission } from "./roles";
import { canEditCreator, mockCreatorApplication } from "./serverCreator";
import { mockCreatorProducts } from "./serverProducts";

const appId = "1400000000000000072";
const prices = [99, 199, 299, 399, 499, 599, 699, 799, 899, 999, 1499, 1999, 2499, 4999, 9999];
const invalid = () => fail(400, 50035, "Invalid product");
const denied = () => fail(403, 50013, "Missing Permissions");
const uploadedFiles = new WeakMap<ProductAttachment, string>();
const roleOwners = new WeakMap<MockState, Map<string, string>>();
const productKeys = ["name", "description", "price_tier", "published", "create_new_role", "unlink_role", "image", "image_name", "attachments"];

function allowed(state: MockState, id: string) {
  return id === G.lounge.id && canEditCreator(state, id) && mockCreatorApplication(state, id)?.id === appId;
}

function attachmentsFor(value: unknown, current: CreatorProduct | undefined) {
  if (value === undefined) return current?.attachments ?? [];
  if (!Array.isArray(value) || value.length > MAX_PRODUCT_FILES) return;
  const files: ProductAttachment[] = [];
  const used = new Set<string>();
  let bytes = 0, index = 0;
  for (const item of value) {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.filename !== "string" || !item.filename || used.has(item.id)) return;
    used.add(item.id);
    if (item.uploaded_filename === undefined) {
      const file = current?.attachments?.find((row) => row.id === item.id && row.filename === item.filename);
      if (!file) return;
      files.push(file);
      bytes += file.size ?? 0;
    } else {
      if (typeof item.uploaded_filename !== "string" || item.id !== String(index++) || used.has(item.uploaded_filename)) return;
      const meta = mockProductFileInfo(item.uploaded_filename);
      if (!meta || meta.guildId !== G.lounge.id || meta.filename !== item.filename ||
        productFileError([], [meta.file], G.lounge.properties.features.includes("GUILD_PRODUCTS_ALLOW_ARCHIVED_FILE"))) return;
      const file = { id: createNonce(), filename: meta.filename, size: meta.size };
      used.add(item.uploaded_filename);
      uploadedFiles.set(file, item.uploaded_filename);
      files.push(file);
      bytes += file.size;
    }
  }
  if (bytes <= MAX_PRODUCT_BYTES) return files;
}

function canDetach(row: CreatorProduct) {
  if (!row.role_id) return true;
  const role = G.lounge.roles.find((entry) => entry.id === row.role_id);
  return !!role && !!rolePermission(G.lounge)?.belowHighest(role);
}

function detach(state: MockState, row: CreatorProduct) {
  const role = G.lounge.roles.find((entry) => entry.id === row.role_id);
  const owners = roleOwners.get(state);
  if (role && owners?.get(role.id) === row.id) {
    owners.delete(role.id);
    publish(G.lounge, { ...role, managed: false, tags: undefined });
  }
}

function attach(state: MockState, row: CreatorProduct) {
  const role: Role = { id: createNonce(), name: row.name || "new role", color: 0x99aab5, position: 1,
    permissions: "0", managed: true, hoist: false, mentionable: false, tags: { available_for_purchase: null } };
  let owners = roleOwners.get(state);
  if (!owners) roleOwners.set(state, owners = new Map());
  owners.set(role.id, row.id);
  row.role_id = role.id;
  addMockRole(G.lounge, role);
}

function patchRole({ params: [id, roleId], body }: Req, state: MockState) {
  const guild = G.lounge;
  const role = guild.roles.find((item) => item.id === roleId);
  if (!allowed(state, id) || !role?.managed || !rolePermission(guild)?.belowHighest(role) ||
    !mockCreatorProducts(state).some((row) => row.id === roleOwners.get(state)?.get(roleId) && row.role_id === roleId)) return denied();
  if (!validRoleFields(body) || !body.name || body.color == null || Object.keys(body).length !== 2) return invalid();
  const updated = { ...role, name: body.name.trim(), color: body.color };
  publish(guild, updated);
  guild.role = Object.fromEntries(guild.roles.map((item) => [item.name, item.id]));
  return ok(updated);
}

function save({ method, params: [id, productId], body }: Req, state: MockState) {
  if (!allowed(state, id)) return denied();
  const rows = mockCreatorProducts(state);
  const current = rows.find((row) => row.id === productId);
  if (method === "PATCH" && !current) return notFound("Product");
  const { name, description, price_tier, published, create_new_role, unlink_role, image, image_name } = body;
  const keys = Object.keys(body);
  if (!keys.length || keys.some((key) => !productKeys.includes(key)) ||
    name !== undefined && (typeof name !== "string" || !name.trim() || name.length > 100) ||
    description !== undefined && (typeof description !== "string" || description.length > 1500) ||
    price_tier !== undefined && (typeof price_tier !== "number" || !prices.includes(price_tier)) ||
    published !== undefined && (typeof published !== "boolean" || !current) ||
    create_new_role !== undefined && (create_new_role !== true || current?.role_id || unlink_role || G.lounge.roles.length >= ROLE_LIMIT) ||
    unlink_role !== undefined && (unlink_role !== true || !current?.role_id) ||
    (image !== undefined || image_name !== undefined) && (typeof image !== "string" || typeof image_name !== "string" ||
      !["cool-frog", "cute-bunny", "custom-image"].includes(image_name) || !/^data:image\/(?:png|jpeg|gif|webp|avif);base64,[A-Za-z0-9+/]+=*$/.test(image))) return invalid();
  if (unlink_role && current && !canDetach(current)) return denied();
  const files = attachmentsFor(body.attachments, current);
  if (!files) return invalid();
  const row: CreatorProduct = {
    id: current?.id ?? createNonce(), guild_id: id, application_id: appId, ...current,
    name: typeof name === "string" ? name : current?.name ?? "",
    description: typeof description === "string" ? description : current?.description ?? "",
    price_tier: typeof price_tier === "number" ? price_tier : current?.price_tier ?? null,
    published: typeof published === "boolean" ? published : current?.published ?? false,
    attachments_count: files.length, attachments: files.length ? files : null,
  };
  if (row.published) {
    if (!current?.published && rows.filter((item) => item.published).length >= MAX_PUBLISHED_PRODUCTS) return fail(400, 30065, "Product limit");
    if (!files.length && !create_new_role && (!current?.role_id || unlink_role)) return fail(400, 210021, "Missing benefit");
    if (!row.price_tier || !row.description?.trim() || !row.name?.trim()) return invalid();
    if (!current?.published) row.published_at = new Date().toISOString();
  }
  if (row.price_tier != null) row.price = { amount: row.price_tier, currency: "usd" };
  if (typeof image === "string" && typeof image_name === "string") row.image_asset = { ...saveStoreAsset(appId, image), filename: image_name };
  if (unlink_role && current) { detach(state, current); row.role_id = null; }
  if (create_new_role) attach(state, row);
  if (current) rows[rows.indexOf(current)] = row;
  else rows.push(row);
  return ok(row);
}

const listing = /^\/guilds\/(\d+)\/products\/listings\/(\d+)$/;
export const serverCreatorProductsRoutes: Route[] = [
  { method: "GET", pattern: /^\/store\/price-tiers$/, matches: ({ query }) => query.price_tier_type?.[0] === "2",
    handler: ({ query }, state) => allowed(state, query.guild_id?.[0]) ? ok(prices) : denied() },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/products$/, handler: save },
  { method: "PATCH", pattern: listing, handler: save },
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/roles\/(\d+)$/,
    matches: ({ params: [id, roleId] }, state) => id === G.lounge.id && !!roleOwners.get(state)?.has(roleId), handler: patchRole },
  { method: "DELETE", pattern: listing, handler: ({ params: [id, productId] }, state) => {
    if (!allowed(state, id)) return denied();
    const rows = mockCreatorProducts(state);
    const index = rows.findIndex((row) => row.id === productId);
    if (index < 0) return notFound("Product");
    if (!canDetach(rows[index])) return denied();
    detach(state, rows[index]);
    rows.splice(index, 1);
    return noContent();
  } },
  { method: "POST", pattern: /^\/guilds\/(\d+)\/products\/listings\/(\d+)\/attachments\/(\d+)\/download$/,
    handler: ({ params: [id, productId, fileId] }, state) => {
      if (!allowed(state, id)) return denied();
      const product = mockCreatorProducts(state).find((row) => row.id === productId);
      const file = product?.attachments?.find((row) => row.id === fileId);
      if (!file) return notFound("Attachment");
      const upload = uploadedFiles.get(file);
      const url = upload ? mockProductFile(upload) : `https://cdn.discordapp.com/attachments/${productId}/${fileId}/${encodeURIComponent(file.filename)}`;
      return url ? ok({ url }) : notFound("Attachment");
    } },
];

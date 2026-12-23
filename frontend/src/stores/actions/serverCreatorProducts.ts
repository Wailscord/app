import { snowflake, timestampFromId } from "@/utils/snowflake";
import type { GuildProduct } from "@/views/serverShop/data";

export type CreatorProduct = Omit<GuildProduct, "name" | "description" | "price_tier" | "image_asset"> & {
  name?: string | null;
  description?: string | null;
  price_tier?: number | null;
  image_asset?: (NonNullable<GuildProduct["image_asset"]> & { filename?: string }) | null;
};
export type ProductAttachment = NonNullable<CreatorProduct["attachments"]>[number];
export interface ProductRole { name: string; color: number }
export interface ProductDraft {
  name: string;
  description: string;
  price?: number;
  image?: { name: string; data: string };
  role?: ProductRole | null;
  kept: ProductAttachment[];
  files: File[];
}

export const MAX_PRODUCT_FILES = 10;
export const MAX_PRODUCT_BYTES = 0x40000000;
export const MAX_PUBLISHED_PRODUCTS = 50;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function creatorProduct(value: unknown, guildId: string, applicationId: string): value is CreatorProduct {
  if (!record(value) || !snowflake(value.id) || !snowflake(guildId) || !snowflake(applicationId) ||
    value.guild_id !== guildId || value.application_id !== applicationId || typeof value.published !== "boolean" ||
    value.deleted || value.soft_deleted || value.deleted_at != null || value.published && value.draft || !count(value.attachments_count) ||
    value.attachments_count > MAX_PRODUCT_FILES || value.role_id != null && (!snowflake(value.role_id) || value.role_id === guildId) ||
    value.published_at != null && typeof value.published_at !== "string" ||
    value.has_entitlement !== undefined && typeof value.has_entitlement !== "boolean") return false;
  const { published, name, description, price_tier, price, image_asset: image, attachments } = value;
  if ((published || name != null) && typeof name !== "string" || (published || description != null) && typeof description !== "string" ||
    (published || price_tier != null) && !count(price_tier)) return false;
  if (price != null && (!record(price) || !count(price.amount) || typeof price.currency !== "string" || !/^[a-z]{3}$/i.test(price.currency))) return false;
  if (image != null && (!record(image) || !snowflake(image.id) || image.application_id !== undefined && image.application_id !== applicationId ||
    image.mime_type !== undefined && typeof image.mime_type !== "string" || image.filename !== undefined && typeof image.filename !== "string")) return false;
  if (attachments == null) return true;
  if (!Array.isArray(attachments) || value.attachments_count !== attachments.length) return false;
  const seen = new Set<string>();
  for (const file of attachments) {
    if (!record(file) || !snowflake(file.id) || seen.has(file.id) || typeof file.filename !== "string" || !file.filename ||
      file.size !== undefined && !count(file.size)) return false;
    seen.add(file.id);
  }
  return true;
}

export function productOrder(a: CreatorProduct, b: CreatorProduct) {
  return Number(b.published) - Number(a.published) || timestampFromId(b.id) - timestampFromId(a.id);
}

export function productDraft(product?: CreatorProduct): ProductDraft {
  return {
    name: product?.name ?? "", description: product?.description ?? "", price: product?.price_tier ?? undefined,
    kept: product?.attachments ?? [], files: [],
  };
}

export function productFileError(kept: ProductAttachment[], files: File[], archives: boolean) {
  if (kept.length + files.length > MAX_PRODUCT_FILES) return "0QDZ4J";
  let bytes = 0;
  for (const row of kept) bytes += row.size ?? 0;
  for (const file of files) {
    if (!archives && /\.(?:zip|7z|rar|tar|gz|bz2|xz|tgz|tbz2|zst)$/i.test(file.name)) return "ZaXBoD";
    bytes += file.size;
  }
  if (bytes > MAX_PRODUCT_BYTES) return "YbdEFK";
}

export function productChanges(product: CreatorProduct | undefined, draft: ProductDraft, initialImage: NonNullable<ProductDraft["image"]>) {
  const { name, description, price, role, image, kept, files } = draft;
  const fields: { name?: string; description?: string; price_tier?: number; image?: string; image_name?: string;
    create_new_role?: true; unlink_role?: true } = {};
  if (name.trim() && product?.name !== name) fields.name = name;
  if (description !== (product?.description ?? "")) fields.description = description;
  if (price != null && price !== product?.price_tier) fields.price_tier = price;
  if (role?.name.trim()) fields.create_new_role = true;
  if (role === null) fields.unlink_role = true;
  const changes = !!files.length || kept.length !== (product?.attachments_count ?? 0) || Object.keys(fields).length > 0;
  const thumbnail = image ?? (product == null && changes ? initialImage : undefined);
  if (thumbnail) {
    fields.image = thumbnail.data;
    fields.image_name = thumbnail.name;
  }
  return { fields, dirty: changes || thumbnail != null };
}

export function retainedAttachments(product: CreatorProduct | undefined, kept: ProductAttachment[]) {
  if (product && product.attachments_count !== (product.attachments?.length ?? 0)) throw new Error("Missing attachment metadata");
  const seen = new Set<string>();
  return kept.map(({ id, filename }) => {
    if (seen.has(id) || !product?.attachments?.some((row) => row.id === id && row.filename === filename)) throw new Error("Invalid attachment");
    seen.add(id);
    return { id, filename };
  });
}

import { getGuild, getRole, getRoles } from "@/stores/guild";
import { can } from "@/stores/permission";
import { Permissions } from "@/utils/permissions";
import { snowflake } from "@/utils/snowflake";
import { invalidateProductPreview } from "@/views/serverShop/embeds";
import { ROLE_LIMIT, validRoleFields } from "./rolePolicy";
import { getRoleAccess } from "./roles";
import type { CreatorPanelProps } from "./serverCreator";
import {
  creatorProduct, MAX_PUBLISHED_PRODUCTS, productChanges, productFileError, retainedAttachments,
  type CreatorProduct, type ProductDraft, type ProductRole,
} from "./serverCreatorProducts";
import { downloadProductFile, uploadProductFiles } from "./serverProductFiles";

function unavailable(): never {
  throw new DOMException("Product access changed", "NotAllowedError");
}

export async function productPrices({ guild, session }: CreatorPanelProps): Promise<number[]> {
  const prices = await session.request<unknown>("GET", "/store/price-tiers", undefined, { price_tier_type: ["2"], guild_id: [guild.id] });
  if (!Array.isArray(prices) || !prices.length || !prices.every((price) => Number.isSafeInteger(price) && price > 0) ||
    new Set(prices).size !== prices.length) throw new Error("Invalid price tiers");
  return prices;
}

function productTarget(current: () => CreatorPanelProps, product?: CreatorProduct) {
  const { guild: { id }, session, application } = current();
  const appId = application?.id;
  const base = `/guilds/${id}/products`;
  const listing = `${base}/listings/${product?.id}`;
  const attached = product?.role_id ? getRole(id, product.role_id) : undefined;
  function checkDetach() {
    check();
    if (product?.role_id && (!attached || getRole(id, product.role_id) !== attached || !getRoleAccess(id)?.belowHighest(attached))) unavailable();
  }
  function check() {
    session.assertCurrent();
    const panel = current();
    const guild = getGuild(id);
    if (!guild || !snowflake(id) || !snowflake(appId) || panel.guild.id !== id || panel.session !== session ||
      panel.application?.id !== appId || panel.application.guild_id !== id || panel.application.type !== 4 ||
      panel.readOnly || !can(Permissions.ADMINISTRATOR, guild) ||
      product && (!panel.products.includes(product) || !creatorProduct(product, id, appId))) unavailable();
    return guild;
  }
  function accepted(value: unknown) {
    check();
    if (!appId || !creatorProduct(value, id, appId) || (product ? value.id !== product.id : current().products.some((row) => row.id === value.id))) unavailable();
    return value;
  }
  function requireListing() {
    check();
    if (!product) unavailable();
    return product;
  }
  async function details() {
    requireListing();
    const row = accepted(await session.request<unknown>("GET", listing));
    if (row.attachments_count !== (row.attachments?.length ?? 0)) unavailable();
    return row;
  }
  async function remove() {
    const target = requireListing();
    await session.request("DELETE", listing, undefined, undefined, checkDetach);
    check();
    invalidateProductPreview(id, target.id);
  }
  async function unpublish() {
    const guard = () => { if (!requireListing().published) unavailable(); };
    guard();
    const row = accepted(await session.request("PATCH", listing, { published: false }, undefined, guard));
    if (row.published) unavailable();
    invalidateProductPreview(id, row.id);
    return row;
  }
  async function download(attachmentId: string) {
    const guard = () => {
      if (!requireListing().attachments?.some((file) => file.id === attachmentId)) unavailable();
    };
    guard();
    await downloadProductFile(id, requireListing().id, attachmentId, session, guard);
  }
  return { id, session, base, listing, check, checkDetach, accepted, details, download, remove, unpublish };
}

export function productActions(current: () => CreatorPanelProps, product?: CreatorProduct) {
  const { id, session, base, listing, check, checkDetach, accepted, details, download, remove, unpublish } = productTarget(current, product);
  async function renameRole(target: CreatorProduct, role: ProductRole) {
    const roleId = target.role_id;
    if (!roleId || !snowflake(roleId) || roleId === id || !validRoleFields({ name: role.name, color: role.color })) unavailable();
    const guard = () => {
      check();
      const created = getRole(id, roleId);
      if (!created?.managed || !getRoleAccess(id)?.belowHighest(created) || created.tags?.bot_id || created.tags?.integration_id ||
        created.tags?.premium_subscriber === null || created.tags?.subscription_listing_id != null && created.tags.subscription_listing_id !== target.id ||
        current().products.some((row) => row.id !== target.id && row.role_id === roleId)) unavailable();
    };
    guard();
    const result = await session.request<{ id: string }>("PATCH", `/guilds/${id}/roles/${roleId}`,
      { name: role.name, color: role.color }, undefined, guard);
    if (result?.id !== roleId) unavailable();
  }
  async function save(draft: ProductDraft, initialImage: NonNullable<ProductDraft["image"]>, prices: readonly number[],
    toggle: boolean, signal: AbortSignal, progress: (sent: number, total: number) => void) {
    const { fields, dirty } = productChanges(product, draft, initialImage);
    const { kept, files, role } = draft;
    const retained = retainedAttachments(product, kept);
    const guard = () => {
      signal.throwIfAborted();
      const guild = check();
      if (fields.unlink_role) checkDetach();
      if (toggle ? !product || dirty || !product.published && current().products.filter((item) => item.published).length >= MAX_PUBLISHED_PRODUCTS : !dirty) unavailable();
      if (fields.price_tier != null && !prices.includes(fields.price_tier) || fields.unlink_role && !product?.role_id ||
        role && (!fields.create_new_role || product?.role_id || !validRoleFields({ ...role }) || !getRoleAccess(id) || getRoles(id).size >= ROLE_LIMIT) ||
        productFileError(kept, files, guild.features.includes("GUILD_PRODUCTS_ALLOW_ARCHIVED_FILE"))) unavailable();
    };
    guard();
    const uploaded = files.length ? await uploadProductFiles(id, files, session, guard, signal, progress) : [];
    guard();
    if (files.length !== uploaded.length) unavailable();
    const attachments = [...retained, ...uploaded.map(({ filename, uploaded_filename }, index) => {
      if (!uploaded_filename || filename !== files[index].name) unavailable();
      return { id: String(index), filename, uploaded_filename };
    })];
    const body = { ...fields, ...toggle && { published: !product?.published }, attachments };
    const previousRoles = role && new Set(getRoles(id).keys());
    const row = accepted(await session.request(product ? "PATCH" : "POST", product ? listing : base, body, undefined, guard));
    if (row.published !== (toggle ? !product?.published : !!product?.published)) unavailable();
    invalidateProductPreview(id, row.id);
    if (role) {
      if (!row.role_id || previousRoles?.has(row.role_id)) unavailable();
      try { await renameRole(row, role); }
      catch {
        check();
        return { row, pendingRole: role };
      }
    }
    return { row };
  }
  return { details, download, remove, save, unpublish, renameRole };
}

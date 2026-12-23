import type { CreatorSettings } from "@/stores/actions/serverCreator";
import { promoFeature, validCreatorPatch } from "@/stores/actions/serverCreatorBasic";
import { parsePermissions, Permissions } from "@/utils/permissions";
import { dispatch } from "../emitter";
import { saveStoreAsset } from "../storeAssets";
import { fail, ok, type Route } from "./core";
import { publish } from "./roles";
import { managedGuild } from "./serverAccess";
import { canEditCreator, mockCreatorApplication } from "./serverCreator";

export const serverCreatorBasicRoutes: Route[] = [
  { method: "PATCH", pattern: /^\/guilds\/(\d+)\/role-subscriptions\/settings$/, handler: ({ params: [id], body }, state) => {
    const guild = managedGuild(id);
    const catalog = state.roleSubscriptions.catalogs.get(id);
    if (!guild || !catalog || !canEditCreator(state, id)) return fail(403, 50013, "Missing Permissions");
    const everyone = body.full_server_gate !== undefined ? guild.roles.find((role) => role.id === id) : undefined;
    if (!validCreatorPatch(body, catalog.settings, catalog.groups) || body.full_server_gate !== undefined && !everyone) {
      return fail(400, 50035, "Invalid creator settings");
    }
    const { cover_image, store_page_enabled, full_server_gate, ...fields } = body;
    const settings: CreatorSettings = { ...catalog.settings, ...fields, guild_id: id };
    if (cover_image) {
      const app = mockCreatorApplication(state, id);
      if (!app) return fail(403, 50013, "Missing creator application");
      settings.cover_image_asset = saveStoreAsset(app.id, cover_image);
    }
    catalog.settings = settings;
    if (full_server_gate !== undefined && everyone) {
      const before = parsePermissions(everyone.permissions);
      const after = full_server_gate ? before & ~Permissions.VIEW_CHANNEL : before | Permissions.VIEW_CHANNEL;
      publish(guild, { ...everyone, permissions: after.toString() });
    }
    const { features } = guild.properties;
    if (store_page_enabled !== undefined && features.includes(promoFeature) !== store_page_enabled) {
      guild.properties.features = store_page_enabled ? [...features, promoFeature] : features.filter((feature) => feature !== promoFeature);
      dispatch("GUILD_UPDATE", { id, features: guild.properties.features });
    }
    return ok(settings);
  } },
];

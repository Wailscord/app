import type { Guild } from "@/discord/types";
import { tagColor, validServerTag, type ServerTagFields } from "@/discord/serverTag";
import { t } from "@/i18n";
import { emit } from "../dispatcher";
import { getGuild } from "../guild";
import { privatePanelSession } from "./privatePanelSession";
import { canEditServerProfile } from "./serverEditor";

interface TagProfile extends ServerTagFields {
  id: string;
  badge_hash?: string | null;
  visibility?: number;
}

export function sameTag(a: ServerTagFields, b: ServerTagFields) {
  return a.tag === b.tag && a.badge === b.badge && a.badge_color_primary === b.badge_color_primary && a.badge_color_secondary === b.badge_color_secondary;
}

function fields(profile: TagProfile, id: string): ServerTagFields {
  if (profile?.id !== id || profile.tag != null && typeof profile.tag !== "string" ||
    profile.badge != null && (!Number.isInteger(profile.badge) || profile.badge < 0 || profile.badge > 40) ||
    profile.badge_hash != null && typeof profile.badge_hash !== "string" ||
    !tagColor(profile.badge_color_primary ?? null) || !tagColor(profile.badge_color_secondary ?? null)) throw new Error(t("4sILBU"));
  return { tag: profile.tag ?? null, badge: profile.badge ?? null, badge_color_primary: profile.badge_color_primary ?? null,
    badge_color_secondary: profile.badge_color_secondary ?? null };
}

function sameIdentity(a: Guild["profile"], b: Guild["profile"]) {
  return (a?.tag ?? null) === (b?.tag ?? null) && (a?.badge ?? null) === (b?.badge ?? null);
}

export function serverTagEditor(id: string, mounted: () => boolean) {
  const session = privatePanelSession(() => mounted() && canEditServerProfile(id));
  const path = `/guilds/${id}/profile`;
  const identity = () => getGuild(id)?.profile;
  let original = identity();
  const current = () => sameIdentity(identity(), original);
  return {
    current,
    async load() {
      original = identity();
      const response = await session.request<TagProfile>("GET", path);
      if (!current()) throw new Error(t("4sILBU"));
      return { value: fields(response, id), visible: response.visibility === 1 || response.visibility === 3 };
    },
    async save(before: ServerTagFields, draft: ServerTagFields) {
      const validate = () => {
        const guild = getGuild(id);
        if (!guild || !current() || !validServerTag(draft, guild.features, before)) throw new DOMException("Server tag settings changed", "AbortError");
      };
      const { tag, badge, badge_color_primary, badge_color_secondary } = draft;
      const response = await session.request<TagProfile>("PATCH", path, { tag, badge, badge_color_primary, badge_color_secondary }, undefined, validate);
      const saved = fields(response, id);
      if (saved.tag !== tag || !Object.hasOwn(response, "tag")) throw new Error(t("4sILBU"));
      const profile = saved.tag ? { tag: saved.tag, badge: response.badge_hash ?? null } : null;
      if (!current() && !sameIdentity(identity(), profile)) throw new Error(t("4sILBU"));
      original = profile;
      if (!current()) emit("GUILD_UPDATE", { id, profile });
      return saved;
    },
  };
}

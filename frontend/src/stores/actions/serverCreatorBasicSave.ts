import { getEveryoneRole, getGuild } from "@/stores/guild";
import { creatorSettings, type CreatorPanelProps } from "./serverCreator";
import { fullServerGate, promoFeature, validCreatorPatch, type CreatorChanges } from "./serverCreatorBasic";

export async function saveCreatorSettings(current: () => CreatorPanelProps, changes: CreatorChanges) {
  const { session, guild: { id }, section, settings, application } = current();
  const check = () => {
    const panel = current();
    const guild = getGuild(id);
    if (!guild || panel.guild.id !== id || panel.session !== session || panel.section !== section || panel.readOnly ||
      panel.settings !== settings || panel.application?.id !== application?.id || !validCreatorPatch(changes, settings, panel.groups)) {
      throw new Error("Creator settings changed");
    }
    if (changes.full_server_gate !== undefined) {
      const everyone = getEveryoneRole(id);
      if (!everyone || section !== "subscriptions" || fullServerGate(everyone) === changes.full_server_gate) {
        throw new Error("Server exclusivity changed");
      }
    }
    if (changes.store_page_enabled !== undefined && guild.features.includes(promoFeature) === changes.store_page_enabled) {
      throw new Error("Promo page state changed");
    }
  };
  const result = await session.request<unknown>("PATCH", `/guilds/${id}/role-subscriptions/settings`, changes, undefined, check);
  if (!creatorSettings(result, id)) throw new Error("Invalid creator settings");
  return result;
}

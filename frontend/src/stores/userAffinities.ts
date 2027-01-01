import { definePersonalizedCache } from "./actions/consent";
import { api } from "./actions/messages";

interface Affinity {
  other_user_id: string;
  dm_probability?: number;
  vc_probability?: number;
  communication_probability?: number;
}

const cache = definePersonalizedCache("wailscord-affinities", 8 * 3_600_000, { users: [] as Affinity[] }, async () => {
  const body = await api<{ user_affinities: Affinity[] }>("GET", "/users/@me/affinities/v2/users");
  if (!Array.isArray(body?.user_affinities)) return;
  return { users: body.user_affinities.map(({ other_user_id, dm_probability, vc_probability, communication_probability }) =>
    ({ other_user_id, dm_probability, vc_probability, communication_probability })) };
});

export const useUserAffinities = cache.store;
export const loadUserAffinities = cache.load;
export const getUserAffinity = (id: string) => cache.store.getState().users.find((user) => user.other_user_id === id);

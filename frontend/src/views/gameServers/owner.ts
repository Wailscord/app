import { publicServerFields } from "@/markdown/gameServers";
import { subscriptionInventory } from "@/stores/actions/billing";
import { privatePanelSession } from "@/stores/actions/privatePanelSession";
import { hostingEnabled } from "@/stores/gameServerAccess";
import type { OwnedGameServer } from "@/stores/ownedGameServers";
import { safeURL } from "@/utils/externalURL";
import { snowflake } from "@/utils/snowflake";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";

export interface HostingMembership { status: number; end: number; pending: boolean }

export async function hostingMemberships(current: () => boolean) {
  const session = privatePanelSession(() => current() && hostingEnabled() && !hidePersonalInformation(useStreamerMode.getState()));
  const rows = await subscriptionInventory(session);
  session.assertCurrent();
  const memberships = new Map<string, HostingMembership>();
  for (const row of rows) {
    if (row?.type !== 4 || row.user_id !== session.account || row.gift_subscription || !snowflake(row.id)) continue;
    if (memberships.has(row.id)) throw new Error("Duplicate game server subscription");
    const end = Date.parse(row.current_period_end);
    if (end > Date.now() && [1, 2, 3, 6, 7, 8, 9].includes(row.status)) {
      memberships.set(row.id, { status: row.status, end, pending: row.renewal_mutations != null });
    }
  }
  return memberships;
}

export function providerPanel(server: OwnedGameServer) {
  if (!server.provider_url || server.provider_type !== "shockbyte") return;
  const url = safeURL(server.provider_url);
  if (!url || url.protocol !== "https:" || url.port || url.username || url.password ||
    url.hostname !== "shockbyte.com" && !url.hostname.endsWith(".shockbyte.com")) return;
  return url.href;
}

export function ownerShare(server: OwnedGameServer) {
  if (server.provider_type != null && server.provider_type !== "shockbyte") return;
  return publicServerFields({ ...server, provider: server.provider_type });
}

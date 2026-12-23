import type { CurrentUser } from "@/discord/types";

const staffOrPartner = 3;
export const hasFreePremium = (user: CurrentUser | undefined) =>
  !!(((user?.flags ?? 0) | (user?.public_flags ?? 0)) & staffOrPartner) || user?.personal_connection_id != null;
export const onReverseTrial = (user: CurrentUser | undefined) =>
  !!user?.premium_type && (user.premium_state as { premium_source?: number } | undefined)?.premium_source === 3;

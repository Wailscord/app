import { useEffect } from "react";
import type { User } from "@/discord/types";
import { api } from "@/stores/actions/messages";
import { isBlockedOrIgnored } from "@/stores/relationship";
import { getUser, upsertUser, useUser } from "@/stores/user";
import { useNitroOffer } from "./offers";

export function useReferrer() {
  const { trial } = useNitroOffer(), id = trial?.referrer_id ?? undefined;
  const referrer = useUser(id);
  useEffect(() => {
    if (!id || getUser(id)) return;
    api<User>("GET", `/users/${id}`).then((user) => { if (user.id === id) upsertUser(user); }, () => { });
  }, [id]);
  return referrer && !isBlockedOrIgnored(referrer.id) ? referrer : undefined;
}

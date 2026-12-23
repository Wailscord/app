import { useLayoutEffect, useRef, useState } from "react";
import type { Channel } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { channelPath, navigate } from "@/router";
import { reviewSelectedGroup } from "@/stores/actions/groupWarning";
import { useLurkingStore } from "@/stores/lurking";
import { useRelationshipStore } from "@/stores/relationship";
import { useSelectedChannelId } from "@/stores/selected";
import { useUserStore } from "@/stores/user";
import { SharedSpaceWarning } from "./SharedSpaceWarning";

export function GroupWarning({ channel }: { channel: Channel }) {
  const selected = useSelectedChannelId();
  return selected === channel.id ? <SelectedGroupWarning channel={channel} /> : null;
}

function SelectedGroupWarning({ channel }: { channel: Channel }) {
  const mounted = useRef(true);
  const [review, setReview] = useState(() => reviewSelectedGroup(channel.id, () => mounted.current));
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const valid = () => !!review?.current();
  useRelationshipStore(valid);
  useUserStore(valid);
  useLurkingStore(valid);
  const active = valid();
  useLayoutEffect(() => { if (!active && review) setReview(undefined); }, [active, review]);
  if (!review || !active) return null;

  async function decide(action: "stay" | "leave") {
    if (!review || busy || !mounted.current) return;
    setBusy(true);
    try {
      if (!await review.decide(action)) return;
      if (action === "leave" && mounted.current && review.current()) navigate(channelPath(null), { replace: true });
    } catch {
      if (mounted.current && review.current() && action === "leave") showToast(t("AKajgt"), { kind: "error" });
    } finally {
      if (mounted.current) setReview(undefined);
    }
  }
  return <SharedSpaceWarning channel={channel} peers={review.peers} mode="group" busy={busy}
    stay={() => void decide("stay")} leave={() => void decide("leave")} />;
}

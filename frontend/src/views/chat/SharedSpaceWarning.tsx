import { Avatar, Button, Text } from "@/components/common";
import { IllustratedModal } from "@/components/common/IllustratedModal";
import type { Channel } from "@/discord/types";
import { t, tx } from "@/i18n";
import { CircleCheckIcon, CircleInformationIcon, WarningIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { useMember, useUser } from "@/stores";
import { getRelationship, useRelationshipStore } from "@/stores/relationship";
import type { RestrictedPeers } from "@/stores/sharedSpaces";
import { defaultAvatarURL, displayAvatarURL, displayName } from "@/utils";
import "./sharedSpaceWarning.css";

const art = "https://cdn.discordapp.com/assets/content/971d3a140aa11a3830346a83266ea28b2f4e586e9b4f02eed4315538f6a9ebbe.svg";

function usePeer(id: string | undefined, guild?: string) {
  const user = useUser(id);
  const member = useMember(guild, id);
  const relationship = useRelationshipStore(() => id ? getRelationship(id) : undefined);
  if (!id) return;
  return {
    name: <Text tag="span" variant="body-md/semibold">{displayName(user, member, relationship) || id}</Text>,
    src: user ? displayAvatarURL(user, member, guild) : defaultAvatarURL(id),
  };
}

export function SharedSpaceWarning({ channel, peers, mode, busy, stay, leave }: {
  channel: Channel; peers: RestrictedPeers; mode: "group" | "join" | "joined"; busy?: boolean; stay(): void; leave(): void;
}) {
  const joined = mode === "joined", group = mode === "group";
  let blocked = 0;
  const preview: string[] = [];
  for (const [id, kind] of peers) {
    if (kind === "blocked") {
      if (blocked < 2) preview.splice(blocked, 0, id);
      blocked++;
    } else if (preview.length < 2) preview.push(id);
  }
  const first = usePeer(preview[0], channel.guild_id);
  const second = usePeer(preview[1], channel.guild_id);
  if (!first) return null;
  const subtitle = joined ? t(blocked ? "QnTzrp" : "QsWbfY")
    : !blocked ? t(group ? "D+V4jI" : "bwibp1", { n: peers.size })
    : blocked === peers.size ? t(group ? "OpIG9d" : "WgQ12s", { n: peers.size }) : t(group ? "0dP7Fk" : "X/iIjg");
  const names = peers.size === 1 ? tx("4WHCtq", { usernameHook: () => first.name })
    : tx(peers.size === 2 ? "veV4IN" : peers.size === 3 ? "67ZE+9" : "qfo6KR", {
      usernameHook1: () => first.name, usernameHook2: () => second?.name, numberOfOtherUsers: peers.size - 2,
    });
  const close = mode === "join" ? leave : stay;
  return <IllustratedModal title={t(group ? "mwJJ+f" : joined ? "1/gpFh" : "zPUmzZ")} subtitle={subtitle} graphic={proxied(art)}
    className="sharedSpaceWarning" dismissable={!busy} onClosing={close} onClose={close} footer={<>
      <Button fullWidth variant="secondary" disabled={busy} onClick={stay}>{t(group ? "SW3lpH" : joined ? "Z+/hfb" : "VJlc0S")}</Button>
      <Button fullWidth submitting={busy} onClick={leave}>{t(mode === "join" ? "rOXspL" : "Hi1/aQ")}</Button>
    </>}>
    <div className="spaceWarningRows">
      <div className="spaceWarningRow">
        <div className="spaceWarningIcon">
          <Avatar src={first.src} size={second ? 24 : 32} aria-hidden />
          {second && <Avatar src={second.src} size={24} aria-hidden />}
        </div>
        <Text variant="body-md/medium">{names}</Text>
      </div>
      {group ? <>
        <div className="spaceWarningRow"><div className="spaceWarningIcon"><CircleCheckIcon size="md" /></div>
          <Text variant="body-md/medium">{t("RIMw54")}</Text>
        </div>
        <div className="spaceWarningRow"><div className="spaceWarningIcon"><CircleInformationIcon size="md" /></div>
          <Text variant="body-md/medium">{t("bejNWN")}</Text>
        </div>
      </> : <div className="spaceWarningRow"><div className="spaceWarningIcon"><WarningIcon size="md" /></div>
        <Text variant="body-md/medium">{t(joined ? "+4O9nX" : "7jN3FC")}</Text>
      </div>}
    </div>
  </IllustratedModal>;
}

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Text } from "@/components/common";
import type { SubscriberServer } from "@/discord/connections";
import { t } from "@/i18n";
import { contentLink } from "@/markdown/links";
import { joinSubscriberServer, type SettingsConnection } from "@/stores/actions/connections";
import { getGuild, isUnavailable, useGuildStore } from "@/stores/guild";
import { guildIconURL } from "@/utils/cdn";
import { guildAcronym } from "@/views/guilds/ordering";
import { publicConnection } from "@/views/profile/publicConnection";
import { containsInvite, hideInstantInvites, redactInvites, useStreamerMode } from "./streamerMode";

function JoinServer({ account, server }: { account: SettingsConnection; server: SubscriberServer }) {
  const request = useRef<object | undefined>(undefined);
  const [status, setStatus] = useState<"idle" | "pending" | "waiting" | "failed">("idle");
  useLayoutEffect(() => {
    setStatus("idle");
    return () => { request.current = undefined; };
  }, [account, server]);
  useEffect(() => {
    if (status !== "waiting") return;
    const timer = window.setTimeout(() => setStatus("failed"), 15_000);
    return () => window.clearTimeout(timer);
  }, [status]);
  const busy = status === "pending" || status === "waiting";
  async function join() {
    if (busy || request.current) return;
    const attempt = request.current = {};
    const active = () => request.current === attempt;
    setStatus("pending");
    try {
      await joinSubscriberServer(account, server, active);
      if (active()) setStatus("waiting");
    } catch {
      if (active()) setStatus("failed");
    } finally { if (active()) request.current = undefined; }
  }
  return <div className="subscriberJoin">
    <Button size="small" disabled={busy} onClick={() => void join()}>{t(busy ? "RXvQQu" : "XpeFYr")}</Button>
    {status === "failed" && <Text variant="body-xs/normal" color="text-feedback-critical" role="alert">{t("u/xsK9")}</Text>}
  </div>;
}

function SubscriberRow({ account, server }: { account: SettingsConnection; server: SubscriberServer }) {
  const { guild, type, account: creator } = server;
  const known = useGuildStore(() => !!getGuild(guild.id) || isUnavailable(guild.id));
  const hideInvites = useStreamerMode(hideInstantInvites);
  const hidden = hideInvites && (containsInvite(guild.name) || containsInvite(creator.name) || containsInvite(creator.id));
  const href = !hidden && publicConnection({ ...creator, type })?.href;
  const icon = guildIconURL(guild, 32);
  const name = hidden ? redactInvites(guild.name) : guild.name;
  return <div className="subscriberServer">
    <div className="subscriberIcon" aria-hidden>
      {icon ? <img alt="" width={32} height={32} src={icon} /> : Array.from(guildAcronym(name)).slice(0, 2).join("")}
    </div>
    <div className="subscriberName">
      <Text variant="body-md/semibold" color="text-strong"><bdi>{name}</bdi></Text>
      <Text variant="body-xs/normal">{href ? <a {...contentLink(href)}><bdi>{creator.name}</bdi></a> : <bdi>{redactInvites(creator.name)}</bdi>}</Text>
    </div>
    {!known && !hidden && <JoinServer account={account} server={server} />}
  </div>;
}

export function SubscriberServers({ account }: { account: SettingsConnection }) {
  return <div className="subscriberServers">
    <Text variant="body-md/semibold" color="text-strong">{t("fOe3fZ")}</Text>
    {account.servers.map((server) => <SubscriberRow key={server.id} account={account} server={server} />)}
  </div>;
}

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { Button, Heading, Text } from "@/components/common";
import type { User } from "@/discord/types";
import { t, type MessageKey } from "@/i18n";
import { ChatIcon } from "@/icons";
import { openPrivateChannel } from "@/stores/actions";
import { hasProviderMark, ProviderMark } from "@/views/connections/ProviderMark";
import { providers } from "@/views/settings/connectionProviders";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import { openSettings } from "@/views/settings/store";
import "./activity.css";

const friends: MessageKey[] = ["madJdE", "NYmfoP", "R2PaCg", "laSR8h", "DnsJE8"];
const servers: MessageKey[] = ["nFSbeE", "gTcxOz", "8T0wYj", "BIHl1g", "jhBm0+"];
const quiet: MessageKey[] = ["AyMGXA", "aAFW7V", "h2g0cM", "rrYh58", "HX3K+F", "/yW3aY", "PmL/v0", "IALa3h", "HRcTFL", "NuCqPt", "M1tw+4", "UBm1y2", "Cu95PQ", "R/wFuh", "HQPAVT", "YolGh4"];
const platforms = ["steam", "playstation", "xbox", "twitch", "battlenet", "leagueoflegends", "epicgames", "riotgames", "roblox", "spotify", "youtube", "crunchyroll", "bungie"];

export function EmptyTab({ heading, body, children }: { heading: ReactNode; body?: ReactNode; children?: ReactNode }) {
  return <div className="pa-empty">
    <div className="pa-emptyText">
      <Heading variant="heading-sm/medium" color="text-strong">{heading}</Heading>
      {body && <Text variant="body-sm/normal">{body}</Text>}
    </div>
    {children}
  </div>;
}

const pick = (keys: readonly MessageKey[]) => keys[Math.floor(Math.random() * keys.length)];

export function NoMutuals({ kind }: { kind: "servers" | "friends" }) {
  const [line] = useState(() => pick(kind === "servers" ? servers : friends));
  return <EmptyTab heading={t(kind === "servers" ? "bFgqYJ" : "RnD2yZ")} body={t(line)} />;
}

export function NoActivity({ user, name, onClose }: { user: User; name: string; onClose?: () => void }) {
  const [line] = useState(() => pick(quiet));
  return <EmptyTab heading={t("sjSitP", { name })} body={t(line, { name })}>
    <Button variant="secondary" icon={ChatIcon} onClick={() => { onClose?.(); void openPrivateChannel(user.id, true, "User Profile"); }}>{t("g33r/P")}</Button>
  </EmptyTab>;
}

export function NoOwnActivity({ onClose }: { onClose?: () => void }) {
  const light = useSyncExternalStore(subscribeAppearance, getEffectiveTheme, () => "dark") === "light";
  const open = (page: string) => { onClose?.(); openSettings(page); };
  return <EmptyTab heading={t("VB6LWY")} body={t("KpjsU9")}>
    <div className="pa-platforms">{platforms.map((type) => hasProviderMark(type) && <span key={type} role="img" aria-label={providers[type][0]}>
      <ProviderMark provider={type} light={light} size={36} />
    </span>)}</div>
    <div className="pa-buttons">
      <Button variant="secondary" onClick={() => open("connections")}>{t("/Hl24U")}</Button>
      <Button variant="secondary" onClick={() => open("connected-games")}>{t("GTCx0p")}</Button>
    </div>
  </EmptyTab>;
}

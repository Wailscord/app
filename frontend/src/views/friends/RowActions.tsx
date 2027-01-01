import { useState, type ReactNode } from "react";
import { Button, Clickable, ConfirmModal, Text, Tooltip, cx } from "@/components/common";
import { showToast } from "@/extensions/registry";
import { t, tx, type MessageKey } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallUpIcon, CircleInformationIcon, EyeIcon, QuoteIcon, XSmallIcon } from "@/icons";
import { clearIncomingRequests } from "@/stores/actions";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { getPendingIncomingCount, isIgnored, useRelationships } from "@/stores/relationship";
import { TextButton } from "@/components/common/TextButton";
import type { User } from "@/discord/types";
import { userTag } from "@/utils/names";
import { UserServerTag } from "@/views/guilds/ServerTag";
import { StyledName } from "@/views/profile/StyledName";
import { openModal } from "@/views/menus/shared";
import { openSettings } from "@/views/settings/store";
import type { FriendsTab } from "./filter";

export function run(action: Promise<unknown>) {
  void action.catch((err: unknown) => {
    if (!(err instanceof DOMException && err.name === "AbortError")) showToast(err instanceof Error ? err.message : String(err), { kind: "error" });
  });
}

interface ActionProps {
  label: string;
  spoken?: MessageKey;
  name?: string;
  kind?: "accept" | "deny";
  children: ReactNode;
  onClick(event: React.MouseEvent): void;
}

export function ActionButton({ label, spoken, name = "", kind, children, onClick }: ActionProps) {
  return <Tooltip text={label}><button className={cx("fp-actionButton", kind === "accept" && "fp-actionAccept", kind === "deny" && "fp-actionDeny")}
    aria-label={spoken ? t(spoken, { action: label, name }) : label} onClick={(event) => { event.stopPropagation(); onClick(event); }}>{children}</button></Tooltip>;
}

export function FriendName({ user, name, identifier = false }: { user: User; name: string; identifier?: boolean }) {
  return <div className="fp-discordTag">
    <StyledName className="fp-username body-md/semibold" name={name} styles={user.display_name_styles} effects={false} />
    <span className="fp-guildTag"><UserServerTag user={user} /></span>
    {identifier && <span className="fp-accountIdentifier">{userTag(user)}</span>}
  </div>;
}

export function RequestNote({ note }: { note: string }) {
  const [covered, setCovered] = useState(true);
  if (covered) return <button className="fp-noteReveal wc-focus-ring" onClick={(event) => { event.stopPropagation(); setCovered(false); }}>
    <EyeIcon size="sm" color="currentColor" /><Text variant="body-sm/medium" color="none">{t("sB0q4C")}</Text>
  </button>;
  return <div className="fp-noteText"><QuoteIcon size="xxs" color="var(--icon-subtle)" />
    <Text variant="body-sm/normal" color="text-subtle" dir="auto">{note}</Text>
  </div>;
}

export function RestrictedNotice() {
  const relationships = useRelationships();
  const restricted = relationships.some((row) => row.type === 2 || isIgnored(row.id));
  if (!useDiscoveryContent(DiscoveryContent.RESTRICTED_ACCOUNTS_SETTING_NOTICE, restricted)) return null;
  return <div className="fp-restrictedNotice">
    <CircleInformationIcon size="md" />
    <Text variant="body-sm/medium" color="interactive-text-active">{tx("zqv4nV", { hook: (children, key) =>
      <button key={key} className="fp-noticeLink wc-focus-ring" onClick={() => openSettings("ignore-block")}>{children}</button> })}</Text>
    <Clickable className="fp-noticeClose" aria-label={t("WAI6xu")} onClick={() => run(dismissDiscoveryContent(DiscoveryContent.RESTRICTED_ACCOUNTS_SETTING_NOTICE))}><XSmallIcon size="md" /></Clickable>
  </div>;
}

function confirmClear() {
  const incomingRequestCount = getPendingIncomingCount();
  openModal((close) => <ConfirmModal title={t("z2pFjo")} subtitle={t("0nTvEw", { incomingRequestCount })} confirmText={t("cY+Oob")} cancelText={t("ETE/oC")}
    variant="danger" onConfirm={() => run(clearIncomingRequests())} onClose={close} />);
}

export function SectionTitle({ tab, index, count, anniversaries }: { tab: FriendsTab; index: number; count: number; anniversaries: boolean }) {
  const values = { count: count.toString() };
  const title = tab === "pending" ? t(index === 0 ? "g+3FIa" : "npJsRl", values) : tab === "online" ? t("BagU2U", { online: values.count })
    : tab === "suggestions" ? t("DYMZ/p", values) : t(anniversaries && index === 0 ? "rrZTqK" : "rHRrhC", values);
  return <div className="fp-sectionTitle"><Text tag="h2" variant="body-sm/medium">{title}</Text>
    {tab === "pending" && index === 0 && count >= 5 && <TextButton textVariant="body-sm/medium" onClick={confirmClear}>{t("O8k7O4")}</TextButton>}
  </div>;
}

export function ShowAll({ expanded, toggle }: { expanded: boolean; toggle(): void }) {
  return <div className="fp-showAll"><Button size="small" variant="secondary" icon={expanded ? ChevronSmallUpIcon : ChevronSmallDownIcon} onClick={toggle}>{t(expanded ? "6MwJo/" : "37C26f")}</Button></div>;
}

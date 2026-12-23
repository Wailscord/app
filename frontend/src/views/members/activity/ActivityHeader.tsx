import type { MouseEvent } from "react";
import { Anchor, ContextMenu, Modal, Popout, Text, openContextMenu, type MenuEntry } from "@/components/common";
import { getLocale, t, tx } from "@/i18n";
import { ChatIcon, ChevronSmallDownIcon, ChevronSmallRightIcon, ChevronSmallUpIcon, CircleInformationIcon, FriendsIcon, SettingsIcon, UserCircleIcon } from "@/icons";
import { openModal } from "@/views/menus/shared";
import { openSettings } from "@/views/settings/store";

function About({ close }: { close(): void }) {
  const link = `https://support.discord.com/hc/${getLocale().toLowerCase()}/articles/22045487931799`;
  const points = [
    { Icon: FriendsIcon, text: t("vXBrdg") }, { Icon: ChatIcon, text: t("i7/QHN") }, { Icon: UserCircleIcon, text: t("ZmBfKJ") },
    { Icon: SettingsIcon, text: tx("wBlJCr", { recentActivityURL: link, handleActivityPrivacyClick: "settings",
      $link: (children, key, href) => href === "settings" ?
        <button key={key} className="maPrivacy" onClick={() => { close(); openSettings("activity-privacy"); }}>{children}</button> :
        <Anchor key={key} href={link}>{children}</Anchor>,
    }) },
  ];
  return <Modal title={t("pWLGnF")} subtitle={t("WKxo8n")} onClose={close}>
    <div className="maAbout">
      <Text variant="body-sm/semibold" color="text-strong">{t("YjqBbg")}</Text>
      {points.map(({ Icon, text }, index) => <div key={index} className="maPoint"><Icon size="sm" />
        <Text variant="body-sm/medium" color="text-muted">{text}</Text></div>)}
    </div>
  </Modal>;
}

interface HeaderProps { count: number; hidden: boolean; expanded: boolean; expand(): void; toggle(): void }

export function ActivityHeader({ count, hidden, expanded, expand, toggle }: HeaderProps) {
  const title = t("6gwSFY");
  const label = t("w2jvOf");
  const items: MenuEntry[] = [
    { type: "item", id: "about", icon: CircleInformationIcon, label: t("pWLGnF"), action: () => openModal((close) => <About close={close} />) },
    { type: "checkbox", id: "hide", label: t("AhNYuY"), checked: hidden, action: toggle },
  ];
  const context = (e: MouseEvent) => {
    if (e.currentTarget.contains(e.target as Node)) openContextMenu(e, (close) => <ContextMenu items={items} onClose={close} aria-label={label} />);
  };
  const Chevron = hidden ? ChevronSmallUpIcon : expanded ? ChevronSmallDownIcon : ChevronSmallRightIcon;
  const clickable = hidden || count > 3;
  const caption = <span className="ml-membersGroupName">{title}{" \u2014 "}{count}</span>;
  return <div onContextMenu={context} role="listitem" className="ml-membersGroup body-sm/medium maHeader">
    {clickable ? <button className="maExpand" data-member-activity-item aria-label={t("Uaqbke", { title, count })}
      aria-expanded={!hidden && expanded} onClick={hidden ? toggle : expand}>
      {caption}<Chevron size="xs" /></button> : caption}
    <Popout position="bottom" align="right" animation="none" renderPopout={({ closePopout }) =>
      <ContextMenu inline items={items} onClose={closePopout} aria-label={label} />}>
      <button className="maSettings" data-member-activity-item aria-haspopup="menu" aria-label={label}><SettingsIcon size="xxs" /></button>
    </Popout>
  </div>;
}

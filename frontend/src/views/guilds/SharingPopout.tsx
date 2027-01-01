import { useState, type ReactNode, type RefObject } from "react";
import { Button, DiscoveryCoachmark, Heading, Popout, Switch, Text, TextButton } from "@/components/common";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallRightIcon, ChevronSmallUpIcon, StatusIndicator } from "@/icons";
import { proxied } from "@/platform/native";
import { updateUserSettings } from "@/stores/actions";
import { refreshed } from "@/stores/copyRefresh";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { getGuilds, useGuildStore } from "@/stores/guild";
import { getStatusSetting, setting, useUserSetting } from "@/stores/userSettings";
import { useQuestBarEmpty } from "@/views/quests/QuestBar";
import { settingError } from "@/views/settings/prefs";
import { openSettings } from "@/views/settings/store";

const ART = "https://cdn.discordapp.com/assets/content/355f009edf130bbd113eb59339cf96fbf3ec337388a7da2dd296fb3b6e7b4b7c.png";

function useSharingBlock() {
  const off = useUserSetting(() => setting("status", "showCurrentGame") !== true);
  const invisible = useUserSetting(() => getStatusSetting() === "invisible");
  return { off, invisible };
}

function change(patch: { share?: boolean; status?: "online" | "invisible" }) {
  const { share, status } = patch;
  void updateUserSettings({ status: {
    ...(share === undefined ? {} : { showCurrentGame: share }),
    ...(status ? { status, statusExpiresAtMs: "0", statusCreatedAtMs: String(Date.now()) } : {}),
  } }).catch(settingError);
}

const online = () => change({ status: "online" });

function OnlineRow({ children }: { children: string }) {
  return <span className="gp-online"><StatusIndicator status="online" size={8} /><Text tag="span" variant="body-xs/normal" color="text-subtle">{children}</Text></span>;
}

function SharingServers({ close }: { close(): void }) {
  const { off } = useSharingBlock();
  const servers = useGuildStore(() => getGuilds().length);
  if (!servers) return null;
  return <><hr /><button type="button" className="gp-servers wc-focus-ring" onClick={() => { close(); openSettings("activity-privacy"); }}>
    <Text tag="span" variant="body-sm/semibold">{t(off ? "54ycKJ" : "3GrhnF")}</Text><ChevronSmallRightIcon size="xs" color="var(--text-subtle)" />
  </button></>;
}

function SharingControls({ close }: { close(): void }) {
  const { off, invisible } = useSharingBlock();
  const [opened] = useState({ off, invisible });
  if (!opened.off && opened.invisible) return <div className="gp-sharing">
    <Heading variant="heading-xs/semibold">{t("5YsmGI")}</Heading>
    <OnlineRow>{t("U8MFdR")}</OnlineRow>
    <Text variant="body-sm/normal" color="text-subtle">{t("Yl0mh4")}</Text>
    <Button size="small" fullWidth onClick={() => { close(); online(); }}>{t("Poezn1")}</Button>
  </div>;
  return <div className="gp-sharing">
    <div className="gp-toggle">
      <span><Text tag="span" variant="body-sm/medium" color="text-strong">{t(refreshed("WhdCGP", "UnjCH+"))}</Text>
        {opened.invisible && <OnlineRow>{t(invisible ? "a3AofS" : "WbGtnH")}</OnlineRow>}</span>
      <Switch checked={!off} aria-label={t(refreshed("WhdCGP", "UnjCH+"))}
        onChange={(share) => change({ share, status: opened.invisible ? share ? "online" : "invisible" : undefined })} />
    </div>
    <Text variant="body-sm/normal" color="text-subtle">{t("7cfFob")}</Text>
    <SharingServers close={close} />
  </div>;
}

function SharingTip({ target, hidden }: { target: RefObject<HTMLElement | null>; hidden: boolean }) {
  const { off, invisible } = useSharingBlock();
  const empty = useQuestBarEmpty();
  const shown = useDiscoveryContent(DiscoveryContent.SHARE_ACTIVITY_COACHMARK_V2, empty && !hidden && (off || invisible));
  const dismiss = () => void dismissDiscoveryContent(DiscoveryContent.SHARE_ACTIVITY_COACHMARK_V2).catch(settingError);
  const action = () => { change({ share: off || undefined, status: invisible ? "online" : undefined }); dismiss(); };
  return <DiscoveryCoachmark shown={shown} target={target} position="top" gradient="purple" onClose={dismiss}
    title={t(!off ? "qKDqet" : invisible ? "6cA8HZ" : "vxVbGP")} body={t(off ? "7cfFob" : "Yl0mh4")}
    graphic={<img src={proxied(ART)} alt="" />} actions={<>
      {off && <TextButton textVariant="body-sm/medium" onClick={() => { dismiss(); openSettings("activity-privacy"); }}>{t("ZrN+DT")}</TextButton>}
      <Button size="small" onClick={action}>{t(off ? "k4tCg2" : "Poezn1")}</Button></>} />;
}

export function NotSharing({ target, tip, children }: { target: RefObject<HTMLElement | null>; tip: boolean; children?: ReactNode }) {
  const { off, invisible } = useSharingBlock();
  const [open, setOpen] = useState(false);
  const blocked = off || invisible;
  const Chevron = open ? ChevronSmallUpIcon : ChevronSmallDownIcon;
  return <>
    {blocked || open ? <Popout position="top" align="left" spacing={10} shouldShow={open} onRequestOpen={() => setOpen(true)}
      onRequestClose={() => setOpen(false)} renderPopout={({ closePopout }) => <SharingControls close={closePopout} />}>
      <button type="button" className="gp-notSharing body-xs/medium wc-focus-ring" aria-haspopup="dialog" aria-expanded={open}>
        <span>{t("jfrLLb")}</span><Chevron size="xxs" />
      </button>
    </Popout> : children}
    <SharingTip target={target} hidden={open || !tip} />
  </>;
}

import { useEffect, useState, type ReactNode } from "react";
import { Heading, Text, Tooltip } from "@/components/common";
import type { User } from "@/discord/types";
import { CheckmarkLargeIcon, ClockIcon, CreditCardIcon, FlagIcon, ForumIcon, GiftIcon, PhoneIcon, PiggyBankIcon, ServerIcon, SettingsIcon, UserPlusIcon, XSmallIcon } from "@/icons";
import { getLocale, t, tx, type MessageKey } from "@/i18n";
import { useExperimentBucket } from "@/stores/experiments";
import { proxied } from "@/platform/native";
import { useUserStore } from "@/stores/user";
import { api } from "@/stores/actions/messages";
import { canChangeFamilyConnection, familyConnectionLimit, familyIsParent, familyLinkTimestamp, fetchFamilyLinkedUsers, useFamilyCenter, type FamilyLinkAction } from "@/stores/familyCenter";
import { formatDate } from "@/utils";
import { openUserProfileModal } from "@/views/profile";
import { ConnectionConfirmation } from "./ConnectionConfirmation";
import { FamilyInviteActions } from "./FamilyInviteActions";
import { FAMILY_HELP, FamilyAvatar, FamilyError, FamilyName } from "./shared";
import { LinkStatus, type FamilyLink } from "./types";

function DisclosureRow({ icon: Icon, title, detail }: { icon: typeof UserPlusIcon; title: MessageKey; detail: MessageKey }) {
  return <div className="familyDisclosureRow">
    <Icon size="custom" width={20} height={20} color={Icon === XSmallIcon ? "var(--text-feedback-critical)" : "var(--text-strong)"} />
    <div><Text variant="body-sm/medium" color="text-strong">{t(title)}</Text><Text variant="body-xs/medium" color="text-muted">{t(detail)}</Text></div>
  </div>;
}

export function FamilyDisclosure({ descriptions = false }: { descriptions?: boolean }) {
  const parent = useFamilyCenter(familyIsParent);
  const extended = useExperimentBucket("2026-12-family-center-subscription-parental-consent") === 1;
  const gifts = extended ? parent ? "2JzvO4" : "kV1E48" : parent ? "yFnKIg" : "GWPcQg";
  const section = (title: MessageKey, description: MessageKey | null, children: ReactNode) =>
    <section className="familySection">
      <div className="familyDisclosureHeading">
        <Text variant={descriptions ? "body-sm/medium" : "body-xs/medium"} color={descriptions ? "text-strong" : "text-muted"}>{t(title)}</Text>
        {descriptions && description && <Text variant="body-xs/medium" color="text-muted">{t(description)}</Text>}
      </div>
      <div className="familyDisclosureGroup">{children}</div>
    </section>;
  return <div className="familyDisclosure">
    {section("CI1Env", parent ? "4C8u97" : "zzgr9Q", <>
      <DisclosureRow icon={UserPlusIcon} title="/zMYZX" detail={parent ? "WZwGFX" : "5x3taM"} />
      <DisclosureRow icon={ServerIcon} title="44NEx6" detail={parent ? "PQtDFk" : "FcKkcr"} />
      <DisclosureRow icon={ForumIcon} title="Z3G+8h" detail="KBgArX" />
      <DisclosureRow icon={PhoneIcon} title="GNs2ZH" detail="Ief2xc" />
      <DisclosureRow icon={CreditCardIcon} title="PjM3r5" detail={parent ? "ep6mdN" : "dES/2r"} />
      <DisclosureRow icon={GiftIcon} title="Fv3n8L" detail={gifts} />
      <DisclosureRow icon={FlagIcon} title={parent ? "0cuLn1" : "30+sih"} detail={parent ? "TeNlMb" : "tHTyRh"} />
    </>)}
    {section("ksze+o", "8m2ROd", <>
      <DisclosureRow icon={ClockIcon} title="kyT6pZ" detail={parent ? "f7ofm/" : "PfveQ6"} />
      <DisclosureRow icon={PiggyBankIcon} title="52ld7c" detail={parent ? "HdcGGl" : "MKeCj3"} />
      <DisclosureRow icon={SettingsIcon} title="UCuHM8" detail={parent ? "tdgcf1" : "wZejZr"} />
    </>)}
    {section("n73g+V", null, <DisclosureRow icon={XSmallIcon} title={parent ? "82y87X" : "ASf7XN"} detail={parent ? "1xBHHV" : "0QDVFN"} />)}
  </div>;
}

export function familyLinkTime(link: FamilyLink, now = Date.now()) {
  const when = familyLinkTimestamp(link), seconds = Math.floor((now - when) / 1000);
  if (!Number.isFinite(when)) return null;
  const pending = link.link_status === LinkStatus.Pending;
  if (seconds < 60) return t(pending ? "CJdoee" : "Bqsamd");
  if (seconds < 3600) return t(pending ? "InzMn3" : "kX3wJg", { count: Math.floor(seconds / 60) });
  if (seconds < 86400) return t(pending ? "ErkYCI" : "J18GbG", { count: Math.floor(seconds / 3600) });
  if (seconds < 172800) return t(pending ? "GvfssA" : "Ln9zMn");
  if (seconds < 604800) return t(pending ? "pWig18" : "WRtySz", { count: Math.floor(seconds / 86400) });
  return t(pending ? "MP3khg" : "Y3ZYtM", { date: formatDate(when, "LL") });
}

const labels = { cancel: "e5iHmZ", accept: "krWQZK", decline: "bBDeNI", disconnect: "l20ZZp" } as const;

function ConnectionRow({ link, user, onAction }: { link: FamilyLink; user: User; onAction(action: FamilyLinkAction): void }) {
  const [hover, setHover] = useState(false);
  const control = (action: FamilyLinkAction) => {
    if (!canChangeFamilyConnection(link, action)) return null;
    const label = t(labels[action]), Icon = action === "accept" ? CheckmarkLargeIcon : XSmallIcon;
    return <Tooltip text={label}><button type="button" className="familyRowAction" aria-label={label} onClick={() => onAction(action)}>
      <Icon size="custom" width={20} height={20} />
    </button></Tooltip>;
  };
  return <div className="familyConnectionRow" role="listitem">
    <button className="familyUser" type="button" onClick={() => openUserProfileModal(user.id)}
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <FamilyAvatar user={user} size={40} animate={hover} />
      <span><FamilyName user={user} /><Text tag="span" variant="body-xs/normal" color="text-muted">{familyLinkTime(link)}</Text></span>
    </button>
    <div className="familyActions">{link.link_status === LinkStatus.Active ? control("disconnect") :
      <>{control("cancel")}{control("accept")}{control("decline")}</>}</div>
  </div>;
}

function LinkBanner({ parent }: { parent: boolean }) {
  const step = (number: number, title: MessageKey, detail: MessageKey) => <li>
    <Heading variant="heading-sm/semibold" color="text-brand">{number}</Heading>
    <div><Heading variant="heading-xs/semibold">{t(title)}</Heading><Text variant="body-sm/medium" color="text-muted">{t(detail)}</Text></div>
  </li>;
  return <section className="familyConnectBanner">
    <div className="familyConnectUpper"><div>
      <Heading variant="heading-xl/medium">{t(parent ? "pHEnV5" : "zUCWEL")}</Heading>
      <Text variant="body-sm/medium" color="text-muted">{parent ? t("1J/gZ4") : tx("yMnoDl", { link: FAMILY_HELP })}</Text>
      {!parent && <FamilyInviteActions />}
    </div><img alt="" src={proxied("https://cdn.discordapp.com/assets/content/bb4093f4ae937ad09bc359b162988c3cbb7d49d924073fee7d66a763e738fc67.svg")} width={224} /></div>
    {parent && <ol className="familyConnectSteps">
      {step(1, "7xxAni", "1M9So2")}{step(2, "AXgx+a", "GzMFnb")}{step(3, "MZn1tG", "8rLBxD")}
    </ol>}
  </section>;
}

function TeenSupport() {
  const auth = useUserStore((state) => state.authSession);
  const locale = getLocale(), localized = locale === "en-US" || locale === "es-ES";
  const [usSession, setUSSession] = useState<typeof auth>(null);
  useEffect(() => {
    if (!auth || !localized) return;
    let active = true;
    void api<{ country_code?: string }>("GET", "/auth/location-metadata").then(({ country_code }) => {
      if (active) setUSSession(country_code === "US" ? auth : null);
    }).catch(() => { if (active) setUSSession(null); });
    return () => { active = false; };
  }, [auth, localized]);
  return <section className="familySupport">
    <Heading variant="heading-xs/semibold">{t("7/tVhv")}</Heading>
    <Text variant="body-xs/medium" color="text-muted">{localized && auth && usSession === auth
      ? tx("KOwsf/", { helpLink: "https://support.discord.com/hc/articles/7925648993943-Crisis-Text-Line" })
      : tx("6tsC8u", { helpLink: "https://discord.findahelpline.com/" })}</Text>
  </section>;
}

export function FamilyConnections({ locked = false }: { locked?: boolean }) {
  const state = useFamilyCenter(), parent = familyIsParent(state), limit = familyConnectionLimit(state);
  const [confirm, setConfirm] = useState<{ link: FamilyLink; action: FamilyLinkAction } | null>(null);
  const links = state.links.filter((link) => link.link_status === LinkStatus.Active);
  const pending = state.links.filter((link) => link.link_status === LinkStatus.Pending);
  const section = (title: string, items: FamilyLink[]) => <section className="familySection">
    <Text variant="body-sm/medium">{title}</Text>
    {items.length > 0 ? <div role="list" aria-label={title}>{items.map((link) => {
      const user = state.users.get(link.user_id);
      return user && <ConnectionRow key={link.user_id} link={link} user={user} onAction={(action) => setConfirm({ link, action })} />;
    })}</div> : <Text className="familyEmptyLinks" variant="body-sm/medium" color="text-muted">{t("C4ScLD")}</Text>}
  </section>;
  return <>
    {!locked && <LinkBanner parent={parent} />}
    {section(t(parent ? "pu6/U0" : "+tnO34", { count: links.length, max: limit }), links)}
    {pending.length > 0 && section(t(parent ? "Q8XnAa" : "IkAgkG", { count: pending.length }), pending)}
    {!state.linksLoading && state.users.size < links.length + pending.length &&
      <FamilyError retry={() => void fetchFamilyLinkedUsers().catch(() => undefined)} />}
    {links.length >= limit && <Text variant="footnote/medium" className="familyConnectionLimit" color="text-muted">{t(parent ? "RcTgiE" : "1/PzIj", { maxConnections: limit })}</Text>}
    {!parent && <TeenSupport />}
    {confirm && <ConnectionConfirmation {...confirm} onClose={() => setConfirm(null)}><FamilyDisclosure /></ConnectionConfirmation>}
  </>;
}

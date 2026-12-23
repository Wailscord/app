import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from "react";
import { Button, ContextMenu, Popout, Scroller, Spinner, TabBar, Text, Tooltip, type MenuEntry } from "@/components/common";
import { ApplicationFlag, applicationFlags } from "@/discord/applicationFlags";
import { t, useLocale, type MessageKey } from "@/i18n";
import { useTabScroller } from "@/router/tabScroll";
import { ArrowLargeLeftIcon, FileIcon, FlagIcon, LinkIcon, LockIcon, MoreHorizontalIcon, PlayIcon, PlusLargeIcon, ServerIcon, UserIcon } from "@/icons";
import { contentLink } from "@/markdown/links";
import { backFromApps, getAppDirectoryGuildId, openApps, type DirectoryView } from "@/router";
import { useAppInstallState } from "@/stores/actions/appInstall";
import { useDirectoryApplication, useDirectoryGuildIds, useSimilarApplications, type DirectoryApplication } from "@/stores/appDirectory";
import { isApplicationRestricted, useApplications } from "@/stores/applications";
import { getGuild, isJoinedGuild, isUnavailable, useGuildStore } from "@/stores/guild";
import { getCurrentUser, useUserStore } from "@/stores/user";
import { isDeveloperMode, useUserSetting } from "@/stores/userSettings";
import { guildIconURL } from "@/utils/cdn";
import { ReportApp } from "@/views/chat/message/ReportMessage";
import { linkProvider, ProviderMark } from "@/views/connections/ProviderMark";
import { CommunityBadge, GuildArt } from "@/views/guilds/Community";
import { guildAcronym } from "@/views/guilds/ordering";
import { visitDiscoveredServer } from "../guilds/visitDiscoveredServer";
import { copyText, openModal } from "@/views/menus/shared";
import locales from "@/views/settings/locales.json";
import { getEffectiveTheme, subscribeAppearance } from "@/views/settings/prefs";
import { AppBanner } from "./AppBanner";
import { AppIcon, DirectoryError, Loading } from "./AppCard";
import { AppOverview } from "./AppOverview";
import { AppStore } from "./AppStore";
import { openAppInstall, useActivityLaunch } from "./actions";
import { useDirectoryAccess, usePublicApp } from "./usePublicApp";
import "./profile.css";

interface AppProps { app: DirectoryApplication }
type AppView = Extract<DirectoryView, { type: "application" }>;

function Actions({ app, small }: AppProps & { small?: boolean }) {
  const developer = useUserSetting(isDeveloperMode);
  const owner = useUserStore((s) => s.authSession);
  const size = small ? "small" : "medium";
  const install = useAppInstallState(app);
  const play = useActivityLaunch(app);
  const copy = () => copyText(`https://discord.com/discovery/applications/${app.id}`, t("L/PwZf"));
  const report = () => { if (owner) openModal((close) => <ReportApp app={app} owner={owner} source={{ entrypoint: "app_directory" }} onClose={close} />); };
  const add = () => openAppInstall(app, getAppDirectoryGuildId());
  const actions = useRef<HTMLDivElement>(null);
  function menu() {
    const items: MenuEntry[] = [];
    if (!actions.current?.querySelector<HTMLElement>(".apps-copy")?.offsetWidth) {
      items.push({ type: "item", id: "copy", label: t("z4sP5J"), icon: LinkIcon, action: copy });
    }
    items.push({ type: "item", id: "report", label: t("NgA5vp"), icon: FlagIcon, color: "danger", disabled: !owner, action: report });
    if (developer) items.push({ type: "item", id: "id", label: t("FfCL+6"), action: () => copyText(app.id, t("eNjAah")) });
    return items;
  }
  return <div className="apps-actions" ref={actions}>
    {play && <Button size={size} aria-label={t("QO7rO6")} onClick={play}>
      <span className="apps-play">{t("QO7rO6")}</span><PlayIcon className="apps-tiny" size="sm" />
    </Button>}
    {install !== "project" && <Button size={size} variant={play ? "secondary" : "brand"} aria-label={t("NgXl3C")} onClick={add} disabled={!owner || install !== "available"}>
      <span className="apps-wide">{t("NgXl3C")}</span><span className="apps-small">{t("qRZ35t")}</span><PlusLargeIcon className="apps-tiny" size="sm" />
    </Button>}
    <Button className="apps-wide apps-copy" size={size} variant="secondary" icon={LinkIcon} aria-label={t("z4sP5J")} onClick={copy} />
    <Popout align="right" renderPopout={({ closePopout }) => <ContextMenu inline aria-label={t("/7I4/C")} onClose={closePopout} items={menu()} />}>
      <Button size={size} variant="secondary" icon={MoreHorizontalIcon} aria-label={t("UKOtz+")} />
    </Popout>
  </div>;
}

function ProfileHeading({ app, onVisible }: AppProps & { onVisible: (visible: boolean) => void }) {
  const actions = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => onVisible(entry.isIntersecting));
    if (actions.current) observer.observe(actions.current);
    return () => observer.disconnect();
  }, [onVisible]);
  const metadata = [];
  if (applicationFlags(app) & ApplicationFlag.Partner) metadata.push(t("LO4f0P"));
  if (app.is_monetized) metadata.push(t("8z5B2U"));
  if (app.embedded_surfaces?.includes(0) && app.embedded_activity_config?.displays_advertisements) metadata.push(t("5khEk8"));
  return <>
    <AppBanner app={app} mode="profile" />
    <div className="apps-avatar"><AppIcon app={app} size={96} /></div>
    <div className="apps-heading"><div>
      <Text variant="heading-xxl/semibold" lineClamp={1} color="text-strong">{app.name}</Text>
      <Text variant="body-xs/normal" color="text-muted">{metadata.join(" \u2022 ")}</Text>
    </div><div ref={actions}><Actions app={app} /></div></div>
  </>;
}

function ServerCount({ app, ids, title }: AppProps & { ids: readonly string[]; title?: boolean }) {
  const locale = useLocale();
  const revision = useGuildStore((s) => s.v);
  const shared = useMemo(() => {
    const guilds = [];
    for (const id of ids) {
      const guild = getGuild(id);
      if (guild && isJoinedGuild(id) && !isUnavailable(id)) guilds.push(guild);
    }
    return guilds;
  }, [ids, revision]);
  const count = app.directory_entry?.guild_count ?? 0;
  if (!count && !shared.length) return null;
  const number = new Intl.NumberFormat(locale, { notation: "compact" });
  const label = shared.length ? t(count > shared.length ? "YR8PSL" : "pnzE1t", { mutualGuildCount: shared.length,
    nonMutualGuildCount: number.format(count - shared.length) }) : t("GQjq6c", { guildCount: number.format(count) });
  return <div>
    {title && <Text variant="heading-xs/semibold" color="text-strong">{t("3NxHC4")}</Text>}
    <div className="apps-mutual"><span>{shared.length ? shared.slice(0, 3).map((guild, i) => {
      const overflow = i === 2 && shared.length > 3 ? shared.length - 2 : 0;
      const hint = overflow ? t("m6oRrA", { appNames: new Intl.ListFormat(locale).format(shared.slice(2).map((g) => g.name)) }) : guild.name;
      const src = !overflow && guildIconURL(guild, 16);
      return <Tooltip key={guild.id} text={hint}><span role="img" tabIndex={title ? 0 : undefined}
        className={overflow ? "apps-overflow" : "apps-guildIcon"}>
        {overflow ? overflow > 99 ? ">99" : `+${overflow}` : src ? <img width={16} height={16} src={src} alt="" /> : guildAcronym(guild.name)}
      </span></Tooltip>;
    }) : <ServerIcon size="xs" />}</span><Text variant={title ? "body-sm/normal" : "body-xs/medium"}>{label}</Text></div>
  </div>;
}

function ProfileLinks({ app }: AppProps) {
  const light = useSyncExternalStore(subscribeAppearance, getEffectiveTheme, () => "dark") === "light";
  const links: ReactElement[] = [];
  function add(name: string, url?: string | null, Icon?: typeof LinkIcon) {
    if (!url) return;
    const props = contentLink(url);
    if (!props.href) return;
    const provider = !Icon && linkProvider(props.href);
    const Fallback = Icon ?? LinkIcon;
    links.push(<a key={links.length} {...props}>
      {provider ? <ProviderMark provider={provider} size={20} light={light} /> : <Fallback size="custom" width={20} height={20} />}
      <Text tag="bdi" variant="body-sm/medium" selectable color="none">{name}</Text>
    </a>);
  }
  for (const link of app.directory_entry?.external_urls ?? []) add(link.name, link.url);
  add(t("s7STcY"), app.terms_of_service_url, FileIcon);
  add(t("kH3JR5"), app.privacy_policy_url, LockIcon);
  return links.length ? <section className="apps-links">
    <Text variant="heading-xs/semibold" color="text-strong">{t("l6DP2n")}</Text>
    <div>{links}</div>
  </section> : null;
}

function Information({ app, mutual }: AppProps & { mutual: readonly string[] }) {
  const locale = useLocale();
  const languages = locales.filter((row) => app.directory_entry?.supported_locales?.includes(row.code));
  languages.sort((a, b) => Number(b.code === locale) - Number(a.code === locale));
  const support = app.support_guild_id == null || app.support_guild_id === app.guild?.id ? app.guild : undefined;
  return <aside className="apps-infoPanel">
    <Text className="apps-panelTitle" variant="heading-lg/semibold" color="text-strong">{t("mD+J/i")}</Text>
    <div><ServerCount app={app} ids={mutual} title />
      {!!app.categories?.length && <section><Text variant="heading-xs/semibold" color="text-strong">{t("s7iald")}</Text>
        <div className="apps-tags">{app.categories.map((row) => <Button key={row.id} size="small" variant="secondary"
          onClick={() => openApps({ type: "search", query: "", categoryId: row.id, page: 1 })}>{row.name}</Button>)}</div></section>}
      {!!languages.length && <section><Text variant="heading-xs/semibold" color="text-strong">{t("Fbjlu3")}</Text>
        <ul className="apps-languages">{languages.map((row) => <li key={row.code}>
          <Text variant={locale === row.code ? "body-sm/semibold" : "body-sm/normal"}>{t(row.label as MessageKey)}</Text>
        </li>)}</ul>
      </section>}
    </div>
    <div><ProfileLinks app={app} />
    {support?.features?.includes("DISCOVERABLE") && <section>
      <Text variant="heading-xs/semibold" color="text-strong">{t("KJEO27")}</Text>
      <button className="apps-support" aria-label={t("RB4L2x")} onClick={() => visitDiscoveredServer(support.id)}>
        <GuildArt guild={support} discovery="support" />
        <div className="apps-supportDetails">
          <div className="apps-supportName"><CommunityBadge guild={support} />
            <Text variant="heading-sm/semibold" color="text-strong" lineClamp={1}>{support.name}</Text>
          </div>
          <Text variant="body-sm/normal" lineClamp={2}>{support.description}</Text>
          <Text className="apps-supportCount" variant="body-xs/normal"><UserIcon size="xs" />{t("zRl6XR", { count: support.approximate_member_count })}</Text>
        </div>
      </button>
    </section>}</div>
  </aside>;
}

function SimilarCard({ app }: AppProps) {
  const ids = useDirectoryGuildIds(app.id);
  return <button className="apps-similar" onClick={() => openApps({ type: "application", applicationId: app.id, section: "about" })}>
    <span><AppIcon app={app} size={48} /><span><Text variant="heading-sm/semibold" lineClamp={1} color="text-strong">{app.name}</Text>
      <Text variant="body-xs/medium" color="text-muted">{app.categories?.[0]?.name}</Text></span></span>
    <Text variant="body-sm/medium" lineClamp={2}>{app.directory_entry?.short_description ?? app.description}</Text>
    <ServerCount app={app} ids={ids} />
  </button>;
}

export default function ApplicationProfile({ view, mutual }: { view: AppView; mutual: readonly string[] }) {
  const { applicationId, skuId } = view;
  const { data: source, loading } = useDirectoryApplication(applicationId, view.preview);
  const adult = useUserStore(() => getCurrentUser()?.nsfw_allowed === true);
  const restricted = useApplications(() => !!source && isApplicationRestricted(source, adult));
  const checkPublic = !!source && !adult && !restricted && source.content_classification == null;
  const record = usePublicApp(checkPublic ? source : undefined);
  const app = restricted || checkPublic && !record ? undefined : source;
  const similar = useSimilarApplications(applicationId);
  const access = useDirectoryAccess(app ? similar.data : undefined);
  const related = access.visible(similar.data);
  const [visible, setVisible] = useState(true);
  const section = app?.storefront_available ? view.section : "about";
  const scroller = useTabScroller(app ? section : null);
  return <div className="apps-directory">
    <header className="discovery-header apps-profileHeader" data-search="true">
      <button className="discovery-back" aria-label={t("13/7kX")} onClick={backFromApps}><ArrowLargeLeftIcon size="sm" /></button>
      <Text variant="heading-lg/semibold" color="text-strong" lineClamp={1}>{app?.name}</Text>
      {app && !visible && <Actions app={app} small />}
    </header>
    <Scroller ref={scroller} type="auto" className="discovery-scroller apps-content">
      {restricted ? <div className="apps-empty" role="status"><Text>{t("LPOzxB")}</Text></div>
        : loading || checkPublic && record === undefined ? <Spinner /> : !app ? <DirectoryError /> : <div className="discovery-content apps-profile">
        <ProfileHeading app={app} onVisible={setVisible} />
        <div className="apps-columns" data-section={section}><div className="apps-main">
          {app.storefront_available && <TabBar type="top-pill" selected={section} aria-label={app.name}
            items={[{ id: "about", label: t("DkyHMK") }, { id: "store", label: t("jgEXGB") }]}
            onSelect={(id) => openApps({ type: "application", applicationId, section: id === "store" ? "store" : "about", preview: view.preview }, { replace: true })} />}
          {section === "store" ? <AppStore app={app} skuId={skuId} preview={view.preview} /> : <AppOverview app={app} />}
        </div>
        {section === "about" && <Information app={app} mutual={mutual} />}
        {(similar.loading || access.loading || !!related?.length) && <section className="apps-related">
          <Text variant="heading-xs/semibold" color="text-strong">{t("E8wCnk")}</Text>
          <Loading busy={similar.loading || access.loading}>{related?.slice(0, 3).map((row) => <SimilarCard key={row.id} app={row} />)}</Loading>
        </section>}</div>
      </div>}
    </Scroller>
  </div>;
}

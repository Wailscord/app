import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Heading, Modal, NewBadge, SearchBar, Spinner, TabBar, Text, Tooltip, cx } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { showToast } from "@/extensions/registry";
import { t, tx, useLocale } from "@/i18n";
import { CheckmarkSmallIcon, ClipsIcon, ChevronSmallLeftIcon, ChevronSmallRightIcon, CirclePlusIcon, ExperimentalGameControllerLinkIcon, LinkIcon, MagicWandIcon, PlusSmallIcon, XSmallIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { useGameRecord } from "@/stores/actions/statusGames";
import { loadApplication } from "@/stores/applications";
import { readJSON, writeJSON } from "@/stores/core";
import { DiscoveryContent, dismissDiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useGameApplicationCommands } from "@/stores/gameApplications";
import { useGuild } from "@/stores/guild";
import { canCreateProject } from "@/stores/projectAccess";
import { useCurrentUser } from "@/stores/user";
import { setting, useUserSetting } from "@/stores/userSettings";
import { applicationIconURL, cdnSize } from "@/utils";
import { snowflake } from "@/utils/snowflake";
import { useClipCapture } from "@/views/clips/capture";
import { ClipStill } from "@/views/clips/ClipStill";
import { clipSession, useClipLibrary, type LocalClip } from "@/views/clips/library";
import { MakeYourOwn } from "@/views/conjure/ContextComposer";
import { useProjectAccess, useProjectSessionKey } from "@/views/conjure/projects";
import { openSettings } from "@/views/settings/store";
import { hideInstantInvites, hidePersonalInformation, redactInvites, useStreamerMode } from "@/views/settings/streamerMode";
import { boardChoices, choiceKey, useApplicationChoices, type AppChoice, type BoardOptions, type Choice } from "./boardChoicesData";
import { boardKey, canAddBoardGame } from "./boardDraft";
import type { ProfileWidget } from "./contentTypes";
import { CoverArt } from "./ProfileBoard";
import { BoardApplication, useBoardIdentities } from "./ProfileBoardApplication";
import { CustomBoardCard } from "./CustomBoardCard";
import { useServerWidgets, type ServerWidget } from "./serverBoardWidgets";
import { ReviewServerWidget, ServerOffers, useOfferGroups, useWidgetLabel } from "./ServerWidgetOffers";
import "./boardChoices.css";

interface Props {
  widgets: ProfileWidget[];
  offerClips: boolean;
  highlights?: ReadonlySet<string>;
  onAdd: (data: ProfileWidget["data"], fromPicker: boolean) => void;
  closeBoard: () => void | false;
  disabled: boolean;
  children?: ReactNode;
}
interface Actions { disabled: boolean; add: (choice: Choice) => void }
type Size = "default" | "small" | "compact";
const clipArt = "https://cdn.discordapp.com/assets/content/6cc055e03471551fd9f2adb7929f6dbfb04ef4acd6923662ab7797742136dd2d.webp";
const suggestionsId = DiscoveryContent.USER_PROFILE_WIDGET_SUGGESTIONS;
const offerId = DiscoveryContent.APP_WIDGET_V2_PROFILE_UPSELL_SUGGESTED;
const clipsBadge = DiscoveryContent.CLIPS_PROFILE_WIDGET_NUX_BADGE;
const limit = 10;

const tiles = {
  favorite_games: { name: "Rpf6Ak", label: "xJtdIm", covers: ["1402418696126992445"] },
  current_games: { name: "zs6NsE", label: "Ae8tRi", covers: ["700136079562375258"] },
  played_games: { name: "QTq6Pf", label: "pBR+4j", covers: ["1384276457596911676", "1402692356343599254", "1344368447928401961", "1137125502985961543"] },
  want_to_play_games: { name: "I509Dl", label: "NtoBi1", covers: ["1314395942253756416", "356875762940379136", "1402418594532298837", "1413176957381771337"] },
} as const;

function dismiss(id: typeof suggestionsId | typeof offerId) {
  void dismissDiscoveryContent(id).catch(() => showToast(t("F8FvUy"), { kind: "error" }));
}

function PreviewCover({ id }: { id: string }) {
  const game = useGameRecord(id);
  return <span className="up-boardCover">{game && canAddBoardGame(game) && <CoverArt game={game} />}</span>;
}

function AppArt({ choice }: { choice: Pick<AppChoice, "app" | "config"> }) {
  const { config, app } = choice;
  const preview = config.surfaces.add_widget_preview;
  const hero = preview?.layout === "add_widget_preview_hero";
  const image = preview?.components?.[hero ? "hero_image" : "contained_image"]?.fields?.image;
  const field = image?.value_type === "data" ? image.fallback : image;
  const asset = field?.value_type === "application_asset" && field.presentation_type === "image" && Array.isArray(config.resolved_assets)
    ? config.resolved_assets.find((entry) => entry.key === field.value) : undefined;
  const src = asset && snowflake(asset.asset_id) && proxied(`https://cdn.discordapp.com/app-assets/${app.id}/${asset.asset_id}.webp?size=${cdnSize(asset.metadata?.width ?? 256)}${asset.metadata?.is_animated ? "&animated=true" : ""}`);
  return <span className="up-choiceAppArt" aria-hidden>
    <span><i /><span><i /><i /><i /><i /><i /><i /></span></span>
    <span className={hero ? "is-hero" : undefined}>{src && <img src={src} alt="" draggable={false} />}</span>
  </span>;
}

function Tile({ name, label, size, disabled, busy, onClick, icon, link, children, footer, footerIcon: FooterIcon = ExperimentalGameControllerLinkIcon, highlighted, fresh }: {
  highlighted?: boolean; fresh?: boolean; footerIcon?: typeof LinkIcon;
  name: string; label: string; size: Size; disabled: boolean; busy?: boolean; onClick: () => void;
  icon?: string; link?: boolean; children: ReactNode; footer?: ReactNode;
}) {
  const Icon = link ? LinkIcon : CirclePlusIcon;
  const image = icon && <img src={icon} width={16} height={16} alt="" draggable={false} />;
  const compact = size === "compact";
  return <div className={cx("up-choiceTile", size !== "default" && "is-small", compact && "is-compact")}>
    <button type="button" className="up-choiceButton wc-focus-ring" disabled={disabled || busy} aria-label={label} aria-busy={!!busy} onClick={onClick}>
      {children}
      <span className="up-choiceOverlay">
        {busy ? <Spinner /> : fresh ? <NewBadge /> : <Icon size="md" color="currentColor" />}
        <span>{!compact && image}<Text tag="span" variant={compact && icon ? "body-sm/semibold" : "body-md/medium"} lineClamp={2} color={compact ? "text-default" : "text-strong"}>{name}</Text>{compact && image}{highlighted && <NewBadge />}</span>
      </span>
    </button>
    {size === "default" && footer && <div className="up-choiceFooter"><FooterIcon size="xs" color="currentColor" />
      <Text variant="body-sm/medium" color="text-subtle">{footer}</Text></div>}
  </div>;
}

function ClipArt() {
  const { available, clips } = useClipLibrary();
  const owner = available ? clipSession() : undefined;
  const latest = clips.reduce<LocalClip | undefined>((newest, clip) => newest && newest.createdAt > clip.createdAt ? newest : clip, undefined);
  return <span className="up-choiceArt" aria-hidden>
    <span className="up-boardGrid"><span className="up-boardCover" /></span>
    <span className="up-choiceClip"><span style={{ backgroundImage: `url(${JSON.stringify(proxied(clipArt) ?? clipArt)})` }}>
      {owner && latest && <ClipStill owner={owner} clip={latest} />}</span></span>
  </span>;
}

function ClipsTile({ size, disabled, add }: { size: Size; disabled: boolean; add(): void }) {
  const fresh = useDiscoveryContent(clipsBadge);
  const { available } = useClipLibrary();
  const off = useClipCapture((state) => state.phase === "off");
  const footer = available && off && tx("iw6BvM", {
    $link: (children, key) => <button key={key} type="button" className="wc-focus-ring" onClick={() => openSettings("clips")}>{children}</button>,
  });
  return <Tile name={t("zY8Ghg")} label={t("7AVpta")} size={size} disabled={disabled} fresh={fresh} footer={footer} footerIcon={ClipsIcon}
    onClick={() => { if (fresh) void dismissDiscoveryContent(clipsBadge).catch(() => undefined); add(); }}><ClipArt /></Tile>;
}

type OptionProps<T> = Actions & { choice: T; size: Size };
function InterestTile({ choice, size, add, disabled }: OptionProps<BoardOptions["interests"][number]>) {
  if (choice === "clips_gallery") return <ClipsTile size={size} disabled={disabled} add={() => add(choice)} />;
  const tile = tiles[choice];
  return <Tile name={t(tile.name)} label={t(tile.label)} size={size} disabled={disabled} onClick={() => add(choice)}>
    <span className="up-choiceArt" aria-hidden>
      <span className="up-boardGrid">{tile.covers.map((id) => <PreviewCover key={id} id={id} />)}
        {tile.covers.length === 1 && <span className="up-choiceBars"><i /><i /></span>}
      </span>
    </span>
  </Tile>;
}

function AppTile({ choice, size, disabled, add, highlighted }: OptionProps<AppChoice> & { highlighted?: boolean }) {
  const { app } = choice;
  const hidden = useStreamerMode(hideInstantInvites);
  const name = hidden ? redactInvites(app.name) : app.name;
  const icon = app.icon && /^[\w-]+$/.test(app.icon) ? applicationIconURL(app.id, app.icon, 16) : undefined;
  const commands = useGameApplicationCommands(app.id);
  const [busy, setBusy] = useState(false);
  const linked = choice.linked || commands.hasAlreadyLinked;
  const canLink = !linked && commands.fetched && commands.canStartAuthorization;
  async function connect() {
    if (disabled || busy || !canLink) return;
    setBusy(true);
    try {
      const flow = await commands.startAuthorization();
      if (flow === "rpc") showToast(t("HJJDr+"));
    } catch (reason) {
      if (!(reason instanceof DOMException && reason.name === "AbortError")) showToast(t("+XstB0"), { kind: "error" });
    } finally { setBusy(false); }
  }
  const footer = !commands.fetched ? <span className="up-choiceFooterLoading" /> : linked ? t("wiyuG9", { applicationName: name }) : !canLink ? t("9TX4UT") : tx("RNWFOQ", {
    $link: (children, key) => <button key={key} type="button" className="wc-focus-ring" disabled={disabled || busy} onClick={connect}>{children}</button>,
  });
  return <Tile size={size} name={name} icon={icon} highlighted={highlighted} label={t(canLink ? "ATS0FK" : "KfGahB", { applicationName: name })}
    disabled={disabled} busy={busy} link={canLink} onClick={canLink ? connect : () => add(choice)} footer={footer}>
    <AppArt choice={choice} />
  </Tile>;
}

function Options({ choices, size, className, label, custom, highlights, ...actions }: Actions & {
  highlights?: ReadonlySet<string>;
  choices: Choice[]; size: Size; className: string; label: string; custom?: () => void;
}) {
  return <ul className={className} aria-label={label}>{choices.map((choice) => <li key={choiceKey(choice)}>
    {typeof choice === "string" ? <InterestTile choice={choice} size={size} {...actions} /> :
      <AppTile choice={choice} size={size} highlighted={highlights?.has(choice.app.id)} {...actions} />}
  </li>)}{custom && <li><button type="button" className="up-choiceTile up-customOption wc-focus-ring" disabled={actions.disabled} onClick={custom}>
    <MagicWandIcon size="md" color="var(--icon-subtle)" /><Text variant="body-md/medium" color="text-strong">{t("5WHmVU")}</Text>
  </button></li>}</ul>;
}

type Review = (offer: ServerWidget) => void;
function ServerGroup({ guildId, offers, review, disabled }: { guildId: string; offers: ServerWidget[]; review: Review; disabled: boolean }) {
  const guild = useGuild(guildId);
  const text = useWidgetLabel();
  if (!guild) return null;
  const name = text(guild.name);
  return <section className="up-choiceGroup">
    <Text variant="body-sm/semibold" color="text-subtle">{name}</Text>
    <ul className="up-choiceList" aria-label={name}>{offers.map(offer => {
      const { app } = offer;
      const label = text(app.name);
      return <li key={app.id}>
        <Tile name={label} size="default" label={t("KfGahB", { applicationName: label })} disabled={disabled} onClick={() => review(offer)}
          icon={app.icon && /^[\w-]+$/.test(app.icon) ? applicationIconURL(app.id, app.icon, 16) : undefined}>
          <AppArt choice={offer} />
        </Tile>
      </li>;
    })}</ul>
  </section>;
}

function Picker({ options, loading, error, hidden, close, offers, review, custom, highlights, ...actions }: Actions & {
  highlights?: ReadonlySet<string>;
  options: BoardOptions; loading: boolean; error: boolean; hidden: boolean; close: () => void;
  offers: ServerWidget[]; review: Review; custom?: () => void;
}) {
  const groups = useOfferGroups(offers);
  const [selected, select] = useState<string | undefined>(highlights?.size ? "gameStats" : undefined);
  const fallback = options.interests.length ? "interests" : options.apps.length ? "gameStats" : groups.length ? "fromYourServers" : "interests";
  const category = hidden ? "interests" : selected === "fromYourServers" && !groups.length ? fallback : selected ?? fallback;
  const [query, search] = useState("");
  const stats = category === "gameStats";
  const dense = stats && options.apps.length >= 20;
  const term = query.trim().toLowerCase();
  const choices = !stats ? options.interests : dense && term ? options.apps.filter(({ app }) => app.name.toLowerCase().includes(term)) : options.apps;
  const servers = category === "fromYourServers";
  const name = t(servers ? "OUrOHL" : stats ? "EKR8Ps" : "NpchGq");
  const empty = !options.interests.length && !options.apps.length && !groups.length;
  return <Modal title={t("grUgR+")} size="large" onClose={close} className="up-choicePicker">
    <div className="up-choiceBody">
      <TabBar className="up-choiceTabs" type="side" aria-label={t("bKOzux")} selected={category} onSelect={select}
        items={[{ id: "interests", label: t("NpchGq") }, { id: "gameStats", "aria-label": t("EKR8Ps"), disabled: hidden,
          label: highlights?.size ? <>{t("EKR8Ps")} <NewBadge /></> : t("EKR8Ps") },
          ...groups.length ? [{ id: "fromYourServers", label: t("OUrOHL") }] : []]} />
      <div role="tabpanel" aria-label={name} key={category} className="up-choicePane">
        {dense && <><SearchBar query={query} onChange={search} placeholder={t("fBRUk1")} />
          <span className="up-choiceCount" role="status">{t("r/EUap", { count: choices.length })}</span></>}
        {servers ? groups.map(([id, entries]) => <ServerGroup key={id} guildId={id} offers={entries} review={review} disabled={actions.disabled} />) :
          choices.length > 0 ? <Options choices={choices} size={dense ? "small" : "default"} className={cx("up-choiceList", dense && "is-dense")}
          label={t(stats ? "mW75GT" : "+EIBSA")} custom={stats ? undefined : custom} highlights={highlights} {...actions} /> : stats && loading ? <Spinner /> :
          <Text variant="body-md/medium" color="text-subtle" className="up-choiceNone">
            {dense ? t("+p0UgM") : stats && error ? t("+XstB0") : empty ? t("1nkDOs") : t("mcdIFp", { tabName: name })}
          </Text>}
      </div>
    </div>
  </Modal>;
}

function Suggestions({ choices, ...actions }: Actions & { choices: Choice[] }) {
  const title = useId();
  const reduced = useReducedMotion();
  const container = useRef<HTMLDivElement>(null);
  const scrollLeft = useRef(0);
  const [arrows, setArrows] = useState({ left: false, right: false });
  useLayoutEffect(() => {
    const list = container.current?.querySelector("ul");
    if (!list) return;
    list.scrollLeft = scrollLeft.current;
    const measure = () => {
      scrollLeft.current = list.scrollLeft;
      const offset = Math.abs(list.scrollLeft);
      const left = offset > 1, right = offset + list.clientWidth < list.scrollWidth - 1;
      setArrows((old) => old.left === left && old.right === right ? old : { left, right });
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(list);
    list.addEventListener("scroll", measure);
    return () => { resize.disconnect(); list.removeEventListener("scroll", measure); };
  }, [choices.length]);
  function scroll(direction: number) {
    const list = container.current?.querySelector("ul");
    const item = list?.firstElementChild;
    if (!list || !item) return;
    const sign = getComputedStyle(list).direction === "rtl" ? -1 : 1;
    list.scrollBy({ left: sign * direction * (item.clientWidth + 8), behavior: reduced ? "instant" : "smooth" });
  }
  return <aside className="up-choiceSuggestions" aria-labelledby={title}>
    <div><Text id={title} variant="body-xs/medium" color="text-subtle">{t("zMUr6Z")}</Text>
      <button type="button" className="up-choiceDismiss wc-focus-ring" aria-label={t("pUR+3g")} disabled={actions.disabled} onClick={() => dismiss(suggestionsId)}><XSmallIcon size="sm" color="currentColor" /></button>
    </div>
    <div ref={container} className="up-choiceCarousel" onKeyDown={(event) => {
      if (!(event.target instanceof HTMLButtonElement) || event.altKey || event.ctrlKey || event.metaKey) return;
      const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(".up-choiceButton:enabled")];
      const index = items.indexOf(event.target);
      if (index < 0) return;
      const step = getComputedStyle(event.currentTarget).direction === "rtl" ? -1 : 1;
      const next = event.key === "ArrowRight" ? index + step : event.key === "ArrowLeft" ? index - step :
        event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : undefined;
      if (next == null) return;
      event.preventDefault();
      items[next]?.focus();
    }}>
      <Options choices={choices} size="compact" className={cx("up-choiceStrip", arrows.left && "can-previous", arrows.right && "can-next")} label={t("+EIBSA")} {...actions} />
      {arrows.left && <Button variant="overlay-secondary" size="small" icon={ChevronSmallLeftIcon} aria-label={t("FQx1Ru")} onClick={() => scroll(-1)} />}
      {arrows.right && <Button variant="overlay-secondary" size="small" icon={ChevronSmallRightIcon} aria-label={t("H4hwjn")} className="is-next" onClick={() => scroll(1)} />}
    </div>
  </aside>;
}

function LinkedPreview({ account, id }: { account: string; id: string }) {
  const widgets = useMemo(() => {
    const data = { type: "application", application_id: id } as const;
    return [{ id: boardKey(data), data }];
  }, [id]);
  const identities = useBoardIdentities(account, widgets, false);
  useEffect(() => { void loadApplication(id).catch(() => undefined); }, [id]);
  const profile = identities?.get(id);
  if (!profile) return null;
  return <BoardApplication widget={widgets[0]} applicationId={id} profile={profile}
    title={(name) => <Heading variant="heading-xs/medium" className="up-boardHeading">{name}</Heading>} />;
}

function LinkedOffer({ account, apps, linked, add, disabled }: Actions & { account: string; apps: AppChoice[]; linked: ReadonlySet<string> }) {
  const key = `GameUpsellStore:${account}:${offerId}`;
  const [dismissed, setDismissed] = useState(() => readJSON<string[]>(key, []));
  const last = useUserSetting(() => Number(setting("userContent", "recurringDismissibleContentStates", String(offerId), "lastDismissedAtMs") ?? 0));
  const choice = apps.find(({ app, featured }) => featured && linked.has(app.id) && !dismissed.includes(app.id));
  const visible = useDiscoveryContent(offerId, !!choice && Date.now() >= last + 7 * 86_400_000);
  const hideInvites = useStreamerMode(hideInstantInvites);
  if (!visible || !choice) return null;
  const applicationName = hideInvites ? redactInvites(choice.app.name) : choice.app.name;
  function finish(id: string) {
    const next = [...dismissed, id];
    writeJSON(key, next);
    setDismissed(next);
    dismiss(offerId);
  }
  return <aside className="up-choiceLinked">
    <LinkedPreview key={choice.app.id} account={account} id={choice.app.id} />
    <div className="up-choiceOffer">
      <div><Text variant="body-xs/medium">{t("zMUr6Z")}</Text>
        <Heading variant="heading-xs/medium">{t("OIzLCy", { applicationName })}</Heading>
        <Text variant="body-xs/normal" color="text-subtle">{t("BQySru")}</Text></div>
      <Tooltip text={t("WAI6xu")} labelChild={false}><Button size="small" variant="secondary" icon={XSmallIcon} disabled={disabled} aria-label={t("WAI6xu")} onClick={() => finish(choice.app.id)} /></Tooltip>
      <Tooltip text={t("lBG2s/")} labelChild={false}><Button size="small" icon={CheckmarkSmallIcon} disabled={disabled} aria-label={t("KfGahB", { applicationName })} onClick={() => { add(choice); finish(choice.app.id); }} /></Tooltip>
    </div>
  </aside>;
}

function Choices({ account, widgets, offerClips, onAdd, closeBoard, disabled, highlights, children }: Props & { account: string }) {
  const hidden = useStreamerMode(hidePersonalInformation);
  const [open, setOpen] = useState<boolean | "suggested">(!hidden && highlights?.size ? "suggested" : false);
  const promoted = !hidden && open === "suggested" ? highlights : undefined;
  useLayoutEffect(() => {
    if (open === "suggested" && !promoted) setOpen(false);
  }, [open, promoted]);
  const full = widgets.length >= limit;
  const empty = !widgets.length;
  const offers = useServerWidgets(widgets, !hidden && !full);
  const create = useProjectAccess();
  const hideInvites = useStreamerMode(hideInstantInvites);
  const [target, setTarget] = useState<ServerWidget>();
  const [custom, setCustom] = useState(false);
  const { applications, linked, loading, error } = useApplicationChoices(!hidden && !full, !empty);
  useLayoutEffect(() => {
    if (!create || disabled || full) setCustom(false);
    if (target && (disabled || !offers.includes(target))) setTarget(undefined);
  }, [create, disabled, full, offers, target]);
  function review(offer: ServerWidget) {
    if (!disabled && offers.includes(offer) && offer.current()) { setOpen(false); setTarget(offer); }
  }
  function makeCard() {
    if (!disabled && !full && canCreateProject()) { setOpen(false); setCustom(true); }
  }
  const serverOffers = offers.length > 0 && <ServerOffers offers={offers} review={review} disabled={disabled} closeBoard={closeBoard} />;
  const options = useMemo(() => boardChoices(widgets, applications, offerClips, promoted), [widgets, applications, offerClips, promoted]);
  const showSuggestions = useDiscoveryContent(suggestionsId, !full && !empty && options.suggestions.length >= 2);
  const actions: Actions = {
    disabled: disabled || full,
    add(choice) {
      if (disabled || full || widgets.some(({ data }) => boardKey(data) === choiceKey(choice))) return;
      const fromPicker = !!open;
      setOpen(false);
      if (typeof choice !== "string") onAdd({ type: "application", application_id: choice.app.id }, fromPicker);
      else if (choice === "clips_gallery") {
        if (offerClips) onAdd({ type: choice, clips: [] }, fromPicker);
      } else onAdd({ type: choice, games: [] }, fromPicker);
    },
  };
  return <>
    {empty ? <div className="up-choiceEmpty">
      <div><Heading variant="heading-sm/medium" color="text-strong">{t("oqalC+")}</Heading>
        <Text variant="body-sm/normal">{t("O9SQ1c")}</Text></div>
      <Options choices={options.suggestions} label={t("+EIBSA")} className="up-choiceGrid" size="small" {...actions} />
      <Button variant="secondary" size="small" disabled={disabled} aria-haspopup="dialog" onClick={() => setOpen(true)}>{t("/NKLK5")}</Button>
    </div> : <>
      <div className="up-choiceHeader">
        <Text tag="h3" variant="body-md/medium" color="text-default">{t("OYlggR")}</Text>
        <div className="up-choiceHeaderActions">
          <Button variant="secondary" icon={PlusSmallIcon} size="small" disabled={actions.disabled} aria-haspopup="dialog" onClick={() => setOpen(true)}>{t("lBG2s/")}</Button>
          <MakeYourOwn closeSurface={closeBoard} disabled={disabled} />
        </div>
        {full && <Text variant="body-xs/normal" color="text-subtle" role="status">{t("PnKwcR", { maxWidgets: limit })}</Text>}
      </div>
      {!full && !hidden && <LinkedOffer account={account} apps={options.apps} linked={linked} {...actions} />}
      {showSuggestions && <Suggestions choices={options.suggestions} {...actions} />}
      {children}
    </>}
    {serverOffers}
    {open && !full && <Picker options={options} loading={loading} error={error} hidden={hidden} highlights={promoted} close={() => setOpen(false)} {...actions}
      offers={offers} review={review} custom={create ? makeCard : undefined} />}
    {target && !disabled && offers.includes(target) && <ReviewServerWidget offer={target} close={() => setTarget(undefined)} />}
    {custom && create && !actions.disabled && <CustomBoardCard key={String(hideInvites)} close={() => setCustom(false)} />}
  </>;
}

export function BoardChoices(props: Props) {
  useLocale();
  const account = useCurrentUser()?.id;
  const session = useProjectSessionKey();
  return account ? <Choices key={session} {...props} account={account} /> : null;
}

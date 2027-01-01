import { useState, type ReactNode } from "react";
import { Button, Modal, Spinner, Text, Tooltip } from "@/components/common";
import { BoostGemIcon, DragIcon, GameControllerIcon, MaximizeIcon, PencilIcon, SpotifyNeutralIcon, TrashIcon, TrophyIcon, WarningIcon } from "@/icons";
import { t } from "@/i18n";
import { Markdown, parseMessage } from "@/markdown";
import { errorText, isMock } from "@/platform/native";
import { useCan, useChannel, useCurrentUser, useGuild } from "@/stores";
import { hydrateGuildSpace, useGuildSpace } from "@/stores/guildSpace";
import { Permissions } from "@/utils/permissions";
import { assetURL } from "@/utils/cdn";
import { GuildWhiteboardFrame } from "@/views/activities";
import type { GuildSpaceWidgetProps } from "../widgetProps";
import { ImageTextEditor, LeaderboardEditor, WhiteboardEditor, imageTextImage } from "./editors";
import { LeaderboardBadge, LeaderboardWidget, PopularGamesWidget, leaderboardTitle } from "./activityWidgets";
import { MusicControls, MusicWidget } from "./MusicWidget";
import { filterLeaderboard, gamesData, leaderboardData, musicData, musicEmpty, type MusicTab } from "./model";
import { useContribution } from "./privacy";
import "./widgets.css";

const SUPPORTED: Record<string, true> = { leaderboard: true, whiteboard: true, popular_music: true, popular_games: true, image_text: true };
export function isSupportedGuildSpaceWidget(type: string): boolean { return Object.hasOwn(SUPPORTED, type); }

function ImageTextWidget({ props, onEdit }: { props: GuildSpaceWidgetProps; onEdit?: () => void }) {
  const text = typeof props.widget.config.text === "string" ? props.widget.config.text : null;
  const image = imageTextImage(props);
  const [failed, setFailed] = useState<string>();
  if (!text?.length && image == null) return <div className="hubWidgetState"><img className="hubEmptyIllustration" src="https://cdn.discordapp.com/assets/content/1c5d5dd760fa15de3c2ad23c6b191aa9fd5eefde3c29367503b5d90af485a3e3.svg" alt="" /><Text variant="heading-sm/semibold">{t("rl3fNQ")}</Text><Text variant="body-sm/medium" color="text-subtle">{t("a/oDbC")}</Text>{onEdit && <Button variant="secondary" size="small" icon={PencilIcon} disabled={props.disabled} onClick={onEdit}>{t("bt75uw")}</Button>}</div>;
  return <div className="hubImageText">{image && (failed === image ? <Text role="alert">{t("azO1Pe")}</Text> : <img src={image} alt="" onError={() => setFailed(image)} />)}{text != null && <div className="markup hubImageTextBody"><Markdown nodes={parseMessage(text)} guildId={props.guildId} /></div>}</div>;
}

function WhiteboardWidget({ props, channelId }: { props: GuildSpaceWidgetProps; channelId?: string }) {
  const channel = useChannel(channelId);
  const allowed = useCan(Permissions.VIEW_CHANNEL | Permissions.USE_EMBEDDED_ACTIVITIES, channel);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function launch() {
    if (!allowed || pending || props.disabled) return;
    setPending(true); setError("");
    try { await props.launchWhiteboard(); }
    catch (err) { setError(errorText(err)); }
    finally { setPending(false); }
  }
  const illustration = <img src={assetURL("content/b501ac4c5a78c462100d3870ce7ab50a78ea7d9b2af6b8ee7a08b11bab82fb01.svg")} alt="" />;
  if (!channelId) return <div className="hubWhiteboard">{illustration}</div>;
  const denied = <Text variant="body-sm/normal" color="text-muted">{t("nXc/MQ")}</Text>;
  if (channel && !allowed) return <div className="hubWhiteboard">{denied}</div>;
  if (isMock) return <div className="hubWhiteboard">{illustration}<Text color="text-subtle">Connect to Discord to use Whiteboard.</Text></div>;
  return <div className="hubWhiteboard">
    <GuildWhiteboardFrame key={channelId} guildId={props.guildId} channelId={channelId} onError={setError}>
      {allowed ? <Button variant="secondary" disabled={props.disabled || pending} submitting={pending} onClick={() => void launch()}>{t("PSuly6")}</Button> : denied}
    </GuildWhiteboardFrame>
    {error && <Text role="alert" color="text-feedback-critical">{error}</Text>}
  </div>;
}

function WidgetFrame(props: GuildSpaceWidgetProps) {
  const { widget, guildId, mode, hydration, lock, disabled } = props;
  const guild = useGuild(guildId);
  const user = useCurrentUser();
  const contribution = useContribution(guildId, widget.type === "leaderboard");
  const manager = useCan(Permissions.MANAGE_GUILD, guild);
  const space = useGuildSpace(guildId);
  const [editor, setEditor] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [tab, setTab] = useState<MusicTab>("top_songs");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  if (!isSupportedGuildSpaceWidget(widget.type) || lock && !manager) return null;
  const editable = mode === "edit" && !lock && ["image_text", "leaderboard", "whiteboard"].includes(widget.type) && props.onCommitConfig != null;
  const rawLeaderboard = hydration?.status === "success" && widget.type === "leaderboard" ? leaderboardData(hydration.data) : undefined;
  const leaderboard = rawLeaderboard && contribution.fetched ? filterLeaderboard(rawLeaderboard, user?.id ?? null, contribution.games) : rawLeaderboard;
  const games = hydration?.status === "success" && widget.type === "popular_games" ? gamesData(hydration.data) : undefined;
  const music = hydration?.status === "success" && widget.type === "popular_music" ? musicData(hydration.data) : undefined;
  const title = !lock && widget.type === "image_text" && typeof widget.config.title === "string" ? widget.config.title : !lock && leaderboard ? leaderboardTitle(leaderboard) : widget.default_title ?? (widget.type === "popular_music" ? t("ZdPp2q") : widget.type === "popular_games" ? t("GZsvDx") : "");
  const Icon = widget.type === "leaderboard" ? TrophyIcon : widget.type === "popular_games" ? GameControllerIcon : widget.type === "popular_music" ? SpotifyNeutralIcon : undefined;
  async function run(action: () => Promise<void>) {
    if (pending) return;
    setPending(true); setError("");
    try { await action(); }
    catch (err) { setError(errorText(err)); }
    finally { setPending(false); }
  }
  let content: ReactNode;
  if (lock) content = <div className="hubWidgetLocked"><BoostGemIcon size="lg" /><Text variant="body-md/semibold">{t("G5zCGV", { widgetName: title })}</Text>{lock.boostPrice != null && lock.boostPrice > 0 && <Text variant="body-sm/normal" color="text-muted">{t("8wD0Un", { boostPrice: lock.boostPrice })}</Text>}<Button size="small" icon={BoostGemIcon} variant="expressive" disabled={disabled} submitting={pending} onClick={() => void run(() => props.openWidgetBoost(lock.powerupSkuId))}>{t("+7XY31")}</Button></div>;
  else if (widget.type === "image_text") content = <ImageTextWidget props={props} onEdit={editable ? () => setEditor(true) : undefined} />;
  else if (widget.type === "whiteboard") content = <WhiteboardWidget props={props} channelId={space?.channel_id} />;
  else if (hydration?.status === "error" || hydration?.status === "success" && !leaderboard && !games && !music) content = <div className="hubWidgetState"><WarningIcon size="md" color="var(--icon-muted)" aria-hidden /><Text role="alert" variant="body-sm/normal" color="text-muted">{hydration.status === "error" && hydration.error || t("F8FvUy")}</Text><Button variant="secondary" size="small" disabled={pending} onClick={() => void run(() => hydrateGuildSpace(guildId, true))}>{t("w3ND8L")}</Button></div>;
  else if (mode === "edit" && !hydration && !widget.requires_hydration) content = <div className="hubWidgetState"><Text variant="heading-sm/semibold">{t(widget.type === "leaderboard" ? "wqHke4" : widget.type === "popular_games" ? "v59XPT" : "ZdPp2q")}</Text><Text color="text-subtle">{t(widget.type === "leaderboard" ? "n1sscC" : "Bayri1")}</Text></div>;
  else if (leaderboard) content = <LeaderboardWidget guildId={guildId} data={leaderboard} />;
  else if (games) content = <PopularGamesWidget guildId={guildId} data={games} />;
  else if (music) content = <MusicWidget guildId={guildId} widgetId={widget.id} widgetName={widget.default_title ?? undefined} data={music} tab={tab} mode={mode} />;
  else content = <div className="hubWidgetState" role="status" aria-label={t("ZTNur7")}><Spinner /></div>;
  return <section className="hubWidget" data-guild-space-widget={widget.type} aria-label={title}>
    <header className="hubWidgetHeader"><div className="hubWidgetHeading">
      {mode === "edit" && !lock && props.dragHandleRef && <button {...props.dragHandleProps} ref={props.dragHandleRef} className="hubWidgetDrag" type="button" disabled={disabled} aria-label={t("NV85DR", { widgetName: widget.default_title ?? title })}><DragIcon size="xs" /></button>}
      {Icon && <Icon size="xs" color="var(--icon-strong)" aria-hidden />}<Text tag="h2" variant="heading-sm/semibold" color="text-strong">{title}</Text>
      {!lock && leaderboard && leaderboard.entries.length >= 3 && <LeaderboardBadge data={leaderboard} />}
    </div><div className="hubWidgetActions">
      {!lock && mode === "view" && widget.type === "popular_music" && (!music || !musicEmpty(music)) && <MusicControls widgetId={widget.id} value={tab} onChange={setTab} />}
      {!lock && mode === "view" && leaderboard && leaderboard.entries.length >= 3 && widget.position.column === 1 && <Tooltip text={t("dcl9MQ")}><Button variant="icon-only" size="small" icon={MaximizeIcon} aria-label={t("dcl9MQ")} onClick={() => setExpanded(true)} /></Tooltip>}
      {editable && <Button variant="icon-only" size="small" icon={PencilIcon} disabled={disabled} aria-label={t("bt75uw")} onClick={() => setEditor(true)} />}
      {mode === "edit" && !lock && props.onRemove && <Button variant="icon-only" size="small" icon={TrashIcon} disabled={disabled} aria-label={t("hmNYxk", { widgetName: widget.default_title ?? title })} onClick={props.onRemove} />}
    </div></header>
    <div className="hubWidgetBody">{content}{error && <Text className="hubWidgetError" role="alert" color="text-feedback-critical">{error}</Text>}</div>
    {editor && editable && (widget.type === "image_text" ? <ImageTextEditor props={props} onClose={() => setEditor(false)} /> : widget.type === "leaderboard" ? <LeaderboardEditor guildId={guildId} onClose={() => setEditor(false)} /> : <WhiteboardEditor title={widget.default_title ?? undefined} guildId={guildId} channelId={space?.channel_id} onClose={() => setEditor(false)} />)}
    {expanded && leaderboard && <Modal title={leaderboardTitle(leaderboard)} onClose={() => setExpanded(false)} size="large"><LeaderboardBadge data={leaderboard} /><LeaderboardWidget guildId={guildId} data={leaderboard} expanded /></Modal>}
  </section>;
}

export function GuildSpaceWidgetPanel(props: GuildSpaceWidgetProps) {
  const user = useCurrentUser();
  return <WidgetFrame key={`${user?.id ?? ""}:${props.guildId}:${props.widget.id}`} {...props} />;
}

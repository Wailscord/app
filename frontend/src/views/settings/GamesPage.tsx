import { useCallback, useEffect, useRef, useState } from "react";
import { Anchor, Button, ContextMenu, MenuItem, Popout, Select, Switch, Text, Tooltip, cx, useEscapeLayer, useFocusLock } from "@/components/common";
import { t, tx } from "@/i18n";
import { CheckmarkSmallBoldIcon, MoreHorizontalIcon, UserPlatformIcon } from "@/icons";
import { AppService } from "@/platform/native";
import type { GameCandidate, GameEdit, RegisteredGame, RegisteredGames } from "@/platform/types";
import { useCurrentUser } from "@/stores";
import { refreshed } from "@/stores/copyRefresh";
import { relativeTime } from "@/utils/dates";
import { useSettingsNavigation } from "./navigation";
import { useProto } from "./prefs";
import { hidePersonalInformation, useStreamerMode } from "./streamerMode";
import { Card, Category, FieldSet, NavigatorSetting, Panel } from "./ui";
import "./games.css";

function gameSaveError(err: unknown) {
  switch (err instanceof Error ? err.message : "") {
    case "that app is no longer running": return "That app quit. Open it again before adding it.";
    case "select a running app from the list": return "Reopen the list and choose a running app.";
    case "game is no longer registered": return "This game is no longer on your list.";
    case "enter a game name of 1 to 128 characters": return "Use 1 to 128 characters without line breaks or control characters.";
    default: return "Wailscord couldn't save this change on this device.";
  }
}

function useGameLibrary(accountId: string) {
  const [snapshot, setSnapshot] = useState<RegisteredGames>();
  const [known, setKnown] = useState<ReadonlySet<string>>(new Set());
  const [loadFailed, setLoadFailed] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState<GameEdit["kind"]>();
  const pending = useRef<Promise<void> | null>(null);

  const request = useCallback((edit?: GameEdit) => {
    if (!edit && pending.current) return;
    if (edit) {
      setSaving(edit.kind);
      setSaveError("");
    }
    const job: Promise<void> = (pending.current ?? Promise.resolve()).then(async () => {
      if (!pending.current || (!edit && pending.current !== job)) return;
      try {
        const next = await AppService.registeredGames(accountId, edit);
        if (pending.current !== job) return;
        setSnapshot(next);
        const recognized = await AppService.recognizedGames(accountId).catch(() => []);
        if (pending.current !== job) return;
        setKnown(new Set(recognized.map(({ id }) => id)));
        setLoadFailed(false);
      } catch (err) {
        if (edit) setSaveError(gameSaveError(err));
        else if (pending.current === job) setLoadFailed(true);
      } finally {
        if (pending.current === job) {
          pending.current = null;
          setSaving(undefined);
        }
      }
    });
    pending.current = job;
  }, [accountId]);

  useEffect(() => {
    request();
    const timer = window.setInterval(request, 5_000);
    return () => {
      window.clearInterval(timer);
      pending.current = null;
    };
  }, [request]);

  return { snapshot, known, request, saving, loadFailed, saveError };
}

type EditGame = (edit: GameEdit) => void;

interface GameRowProps {
  game: RegisteredGame;
  playing: boolean;
  verified: boolean;
  highlighted?: boolean;
  busy: boolean;
  edit: EditGame;
  onEditing: (editing: boolean) => void;
}

function GameRow({ game, playing, verified, highlighted, busy, edit, onEditing }: GameRowProps) {
  const [draft, setDraft] = useState<string>();
  const { id, name, enabled, lastPlayed } = game;
  useEscapeLayer((event) => {
    if (event.isComposing || !(event.target instanceof HTMLInputElement)) return;
    event.target.value = name;
    event.target.blur();
  }, draft != null);

  return <div className={cx("registeredGame", highlighted && "registeredGameCurrent")} role="group" aria-label={name}>
    <div className="registeredGameDetails">
      <div className="registeredGameTitle">
        <input className="registeredGameName wc-focus-ring" type="text" maxLength={128} aria-label={`${t("7asiR3")} ${name}`}
          value={draft ?? name} onChange={(e) => setDraft(e.currentTarget.value)}
          onFocus={() => { setDraft(name); onEditing(true); }}
          onBlur={(e) => {
            const next = e.currentTarget.value.trim();
            setDraft(undefined);
            onEditing(false);
            if (next && next !== name) edit({ kind: "rename", id, name: next });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }} />
        {verified && <Tooltip text={t("4PJP5p")}><span className="registeredGameVerified" role="img" aria-label={t("4PJP5p")}><CheckmarkSmallBoldIcon size="custom" width={14} height={14} /></span></Tooltip>}
      </div>
      {(playing || lastPlayed > 0) && <Text variant="body-sm/normal" color="text-subtle">
        {playing ? t("VbV5dv") : tx("gGeOE+", { when: relativeTime(lastPlayed) })}
      </Text>}
    </div>
    {!playing && <Popout align="right" spacing={4} renderPopout={({ closePopout }) => (
      <ContextMenu inline onClose={closePopout} aria-label={t("UKOtz+")}>
        <MenuItem id="remove" label={t("N86XcP")} color="danger" disabled={busy} action={() => edit({ kind: "remove", id })} />
      </ContextMenu>
    )}>
      <Button className="registeredGameMore" size="small" variant="icon-only" icon={MoreHorizontalIcon} disabled={busy}
        aria-haspopup="menu" aria-label={`${t("UKOtz+")} ${name}`} title={t("UKOtz+")} />
    </Popout>}
    <Tooltip text={t("QmitzM")} labelChild={false}>
      <div><Switch aria-label={`${t("QmitzM")} ${name}`} checked={enabled} disabled={busy}
        onChange={(value) => edit({ kind: "detect", id, enabled: value })} /></div>
    </Tooltip>
  </div>;
}

interface AddGameProps {
  accountId: string;
  sharing: boolean;
  edit: EditGame;
  close: () => void;
}

function AddGame({ accountId, sharing, edit, close }: AddGameProps) {
  const [candidates, setCandidates] = useState<GameCandidate[]>();
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string>();
  const dialog = useRef<HTMLDivElement>(null);
  const game = candidates?.find((candidate) => candidate.id === selected);
  useFocusLock(dialog);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) dialog.current?.focus({ preventScroll: true }); });
    AppService.gameCandidates(accountId).then(
      (list) => { if (active) setCandidates(list); },
      (err: unknown) => {
        if (!active) return;
        setError(err instanceof Error && err.message === "games: app discovery requires macOS with cgo"
          ? "You can only add running apps in the macOS desktop client."
          : "Wailscord couldn't list running apps. Reopen this menu to try again.");
      },
    );
    return () => { active = false; };
  }, [accountId]);
  useEffect(() => {
    if (candidates?.length && document.activeElement === dialog.current) dialog.current?.querySelector<HTMLButtonElement>('[role="combobox"]')?.focus();
  }, [candidates]);

  return <div className="registeredGamePopout" role="dialog" aria-label={t("GTCx0p")} ref={dialog} tabIndex={-1}>
    {error ? <Text role="alert" color="text-feedback-critical">{error}</Text>
      : !candidates ? <Text role="status">{t("MKDeyL")}</Text>
      : !candidates.length ? <Text role="status">{t("Lw8X2j")}</Text>
      : <Select aria-label={t("XqMe3N")} placeholder={t("XqMe3N")} value={selected} onChange={setSelected}
          options={candidates.map(({ id, name }) => ({ value: id, label: <bdi>{name}</bdi> }))} />}
    {!!candidates?.length && <Text variant="body-sm/normal" color="text-subtle">
      {sharing
        ? "Wailscord will share the game's name and start time while you're visible."
        : `Wailscord will detect this game locally. Sharing is off in ${t("Cq98yL")}.`}
    </Text>}
    <div className="registeredGameActions">
      <Button variant="link" onClick={close}>{t("ETE/oC")}</Button>
      <Button disabled={!game} onClick={() => {
        if (!game) return;
        edit({ kind: "add", id: game.id, name: game.name });
        close();
      }}>{t("GTCx0p")}</Button>
    </div>
  </div>;
}

function RelatedSettings() {
  const { navigate } = useSettingsNavigation();
  return <FieldSet title={t("rPREPG")}>
    <NavigatorSetting icon={UserPlatformIcon} title={t(refreshed("Cq98yL", "rcMVXp"))} subtitle={t("OYYY6q")} onClick={() => navigate("activity-privacy")} />
  </FieldSet>;
}

function GameLibrary({ accountId, sharing }: { accountId: string; sharing: boolean }) {
  const { snapshot, known, request, saving, loadFailed, saveError } = useGameLibrary(accountId);
  const [editing, setEditing] = useState<RegisteredGames>();
  const library = editing ?? snapshot;
  const current = library?.games.find((game) => game.id === library.current);
  const controls = {
    edit: request,
    busy: saving != null && saving !== "rename",
    onEditing: (active: boolean) => setEditing(active ? snapshot : undefined),
  };
  return <Panel>
    <Category title={t("MY9/Oe")} id="current-game">
      {loadFailed && <div className="settingsTrailingRow">
        <Text role="alert" color="text-feedback-critical">Couldn't load registered games.</Text>
        <Button size="small" variant="secondary" onClick={() => request()}>{t("w3ND8L")}</Button>
      </div>}
      {!library && !loadFailed && <Text role="status">{t("MKDeyL")}</Text>}
      {library && <div className={cx("registeredGameStack", !current && "registeredGameCurrent")}>
        {current ? <GameRow key={current.id} game={current} playing verified={known.has(current.id)} highlighted {...controls} />
          : <div className="registeredGameName">{t("H68X9x")}</div>}
        <Text className="registeredGamePrompt" variant="body-sm/normal" color="text-subtle">
          <span>{t("xwhoqM")}</span>
          <Popout renderPopout={({ closePopout }) => <AddGame accountId={accountId} sharing={sharing} edit={request} close={closePopout} />}>
            <Button size="small" variant="link" aria-haspopup="dialog" disabled={controls.busy}>{t("GjgdXe")}</Button>
          </Popout>
        </Text>
      </div>}
      {saveError && <Text role="alert" color="text-feedback-critical">{saveError}</Text>}
    </Category>
    <Category title={t("jCOdvx")} id="added-games" subtitle={!library ? undefined : library.games.length === 0 ? t("1yiJwn") : tx("KPA3m9", { igdbLink: "https://www.igdb.com/about", $link: (children, key, url) => <Anchor key={key} href={url}>{children}</Anchor> })}>
      {library && library.games.length > 0 && <div className="registeredGameHistory"><Card>
        <div>{library.games.map((game) => <GameRow key={game.id} game={game} playing={game.id === library.current} verified={known.has(game.id)} {...controls} />)}</div>
      </Card></div>}
      <RelatedSettings />
    </Category>
  </Panel>;
}

export function GamesPage() {
  const accountId = useCurrentUser()?.id;
  const hidden = useStreamerMode(hidePersonalInformation);
  const [sharing] = useProto(["status", "showCurrentGame"], false);
  if (!accountId || hidden) return <Panel>
    <Category id="current-game" title={t("MY9/Oe")} subtitle={hidden ? t("q9K7jp") : t("MKDeyL")} />
    <Category id="added-games" title={t("jCOdvx")} subtitle={hidden ? t("FDIKss") : undefined}><RelatedSettings /></Category>
  </Panel>;
  return <GameLibrary key={`${accountId}:${sharing}`} accountId={accountId} sharing={sharing} />;
}

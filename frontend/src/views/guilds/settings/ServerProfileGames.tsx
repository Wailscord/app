import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { AnchoredLayer, Button, Spinner, Text, TextInput, useEscapeLayer } from "@/components/common";
import { t } from "@/i18n";
import { CheckmarkSmallBoldIcon, ChevronSmallDownIcon, UnknownGameIcon } from "@/icons";
import type { PrivatePanelSession } from "@/stores/actions/privatePanelSession";
import { serverTopGames } from "@/stores/actions/serverProfile";
import { MAX_PROFILE_GAMES } from "@/stores/actions/serverProfileData";
import { useGameRecord } from "@/stores/actions/statusGames";
import { GamePlatforms } from "@/views/gameProfile/GamePlatforms";
import { canAddBoardGame } from "@/views/profile/boardDraft";
import { useGamePickerSearch } from "@/views/profile/boardGameSearch";
import { boardGameAsset } from "@/views/profile/boardMedia";
import "@/views/profile/boardGamesEditor.css";

interface Selection {
  ids: string[];
  disabled: boolean;
  change(ids: string[]): void;
}

function GameSearch({ ids, disabled, change }: Selection) {
  const list = useId();
  const field = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [focused, setFocused] = useState<string>();
  const open = query != null && !disabled;
  const { games, failed, loading, retry } = useGamePickerSearch(open ? query : null);
  const options = games.filter(({ id }) => !ids.includes(id));
  const current = options.findIndex(({ id }) => id === focused);
  const active = Math.max(0, current);
  const optionId = open && options[active] ? `${list}-${options[active].id}` : undefined;
  const close = () => { setFocused(undefined); setQuery(null); };
  useEscapeLayer(close, open);
  useLayoutEffect(() => {
    if (optionId) document.getElementById(optionId)?.scrollIntoView({ block: "nearest" });
  }, [optionId]);
  function pick(id: string) {
    if (disabled || ids.includes(id)) return;
    change([...ids, id]);
    close();
  }
  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !["ArrowUp", "ArrowDown", "Enter"].includes(event.key)) return;
    event.preventDefault();
    if (!open) return setQuery("");
    if (event.key === "Enter") {
      if (failed) retry();
      else if (options[active]) pick(options[active].id);
    } else if (options.length) {
      const step = event.key === "ArrowUp" ? -1 : 1;
      setFocused(options[(active + step + options.length) % options.length].id);
    }
  }
  return <div ref={field}>
    <TextInput autoComplete="off" role="combobox" aria-expanded={open} aria-controls={open ? list : undefined}
      aria-autocomplete="list" aria-activedescendant={optionId} aria-label={t("JTLolO")} placeholder={t("JTLolO")}
      trailing={<ChevronSmallDownIcon size="sm" />} value={query ?? ""} disabled={disabled} onKeyDown={navigate}
      onFocus={() => setQuery("")} onClick={() => { if (!open) setQuery(""); }} onBlur={close}
      onChange={(value) => { setFocused(undefined); setQuery(value); }} />
    {open && <AnchoredLayer target={field} layerRef={layer} position="bottom" align="start" spacing={4} clampHeight>
      {() => <div className="serverProfileGameSearch" style={{ width: field.current?.offsetWidth }} onMouseDown={(event) => event.preventDefault()}>
        <div className="up-gameOptions scroller-base scroller-thin" role="listbox" id={list} aria-label={t("BR68vK")} aria-busy={loading}>
          {options.map((game, index) => {
            const icon = boardGameAsset(game.id, game.media?.icon, 32);
            return <div role="option" key={game.id} id={`${list}-${game.id}`} aria-selected={active === index}
              onMouseMove={() => setFocused(game.id)} onClick={() => pick(game.id)}>
              {icon ? <img src={icon} alt="" loading="lazy" /> : <UnknownGameIcon size="sm" />}
              <Text variant="body-md/medium" color="currentColor" lineClamp={1}>{game.name}</Text>
              <GamePlatforms available={game.platform_availability} />
            </div>;
          })}
        </div>
        {failed ? <Button size="small" variant="secondary" onClick={retry}>{t("w3ND8L")}</Button> : !options.length &&
          <div className="up-gameNoResults" role="status">{loading ? <Spinner /> : t("FVJt+8")}</div>}
      </div>}
    </AnchoredLayer>}
  </div>;
}

function ProfileGame({ id, selected, disabled, onClick }: { id: string; selected: boolean; disabled: boolean; onClick(): void }) {
  const game = useGameRecord(id);
  const available = game && canAddBoardGame(game);
  if (!selected && !available) return null;
  const cover = available && boardGameAsset(id, game.media?.cover, 256);
  const name = available ? game.name : id;
  return <button type="button" className="serverProfileGame wc-focus-ring" disabled={disabled} aria-pressed={selected} title={name} onClick={onClick}>
    <span>
      {cover ? <img alt="" loading="lazy" src={cover} /> : <UnknownGameIcon size="lg" />}
      {selected && <span className="serverProfileGameCheck"><CheckmarkSmallBoldIcon size="xs" /></span>}
    </span>
    <Text variant="body-xs/medium" color="text-strong" lineClamp={1}>{name}</Text>
  </button>;
}

export function ServerProfileGames({ session, guildId, ids, change, disabled }: Selection & { session: PrivatePanelSession; guildId: string }) {
  const [top, setTop] = useState<string[]>();
  useEffect(() => {
    let active = true;
    void serverTopGames(session, guildId).then((games) => { if (active) setTop(games); }, () => { if (active) setTop([]); });
    return () => { active = false; };
  }, [session, guildId]);
  const full = ids.length >= MAX_PROFILE_GAMES;
  const others = top?.filter((id) => !ids.includes(id));
  return <div className="serverProfileField">
    <Text variant="body-md/medium" color="text-strong">{t("BR68vK")}</Text>
    <Text variant="body-sm/normal" color="text-subtle">{t("MobxiB")}</Text>
    <GameSearch ids={ids} disabled={disabled || full} change={change} />
    {ids.length > 0 && <div className="serverProfileGameGrid">{ids.map((id) =>
      <ProfileGame key={id} id={id} selected disabled={disabled} onClick={() => change(ids.filter((game) => game !== id))} />)}</div>}
    {!others ? <Spinner /> : others.length > 0 && <div className="serverProfileTopGames">
      <Text variant="body-xs/semibold" color="text-muted">{t("bFGpua")}</Text>
      <div className="serverProfileGameGrid">{others.map((id) =>
        <ProfileGame key={id} id={id} selected={false} disabled={disabled || full} onClick={() => change([...ids, id])} />)}</div>
    </div>}
  </div>;
}

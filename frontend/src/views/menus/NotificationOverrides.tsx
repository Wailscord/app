import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { AnchoredLayer, Checkbox, Text, TextInput, Tooltip, useEscapeLayer } from "@/components/common";
import { t } from "@/i18n";
import { ChevronSmallDownIcon, CircleXIcon, FolderIcon } from "@/icons";
import {
  MessageNotifications, UnreadSetting, guildMessageNotifications, isMuteActive, resolveUnreadSetting,
  useChannelStore, useGuildStore, useMemberStore, useUserStore, type GuildSettings,
} from "@/stores";
import { muteSettings, updateChannelOverrideSettings } from "@/stores/actions/channels";
import { canViewGuildContent } from "@/stores/channelAccess";
import { ChannelIcon } from "@/views/guilds/ChannelIcon";
import { browsableChannel } from "@/views/guilds/browseChannels";
import { settingError } from "@/views/settings/prefs";
import {
  hasOverride, levelPatch, notificationLevels, overrideTargets, selectedLevel, supportsHybrid, type NotificationLevel, type OverrideTarget,
} from "./notificationLevels";

function TargetName({ target, faded }: { target: OverrideTarget; faded?: boolean }) {
  const { channel, category, count } = target;
  return <div className="overrideName">
    {count == null ? <ChannelIcon channel={channel} /> : <FolderIcon size="sm" />}
    <div>
      <Text variant="body-md/semibold" color="text-strong" lineClamp={1}>{channel.name}</Text>
      <Text variant="body-xs/normal" color={faded ? "text-default" : "text-subtle"} lineClamp={1}>
        {count != null ? t("2KzH89", { num: count }) : category ? t("L1zJgb", { categoryName: category }) : t("uIzfCE")}
      </Text>
    </div>
  </div>;
}

function OverridePicker({ targets, add }: { targets: OverrideTarget[]; add(id: string): void }) {
  const id = useId();
  const anchor = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [query, setQuery] = useState("");
  const term = query.trim().replace(/^#/, "").toLowerCase();
  const results = term ? targets.filter(({ channel }) => channel.name?.toLowerCase().includes(term)) : targets;
  const active = results[index] ?? results[0];
  const optionId = open && active ? `${id}-${active.channel.id}` : undefined;
  useLayoutEffect(() => {
    if (optionId) document.getElementById(optionId)?.scrollIntoView({ block: "nearest" });
  }, [optionId]);

  function close() {
    setOpen(false);
    setIndex(0);
    setQuery("");
  }
  useEscapeLayer(close, open);
  function pick(target: OverrideTarget) {
    close();
    add(target.channel.id);
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (!open) setOpen(true);
      else if (active) pick(active);
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) return setOpen(true);
      if (!results.length) return;
      const step = event.key === "ArrowUp" ? -1 : 1;
      setIndex(((results[index] ? index : 0) + step + results.length) % results.length);
    }
  }

  return <div ref={anchor}>
    <TextInput label={t("Z+oF8h")} description={t("2Y9ZfA")} placeholder={t("Z+oF8h")} trailing={<ChevronSmallDownIcon size="sm" />}
      role="combobox" aria-expanded={open} aria-controls={open ? id : undefined} aria-autocomplete="list" aria-activedescendant={optionId}
      autoComplete="off" spellCheck={false} value={query} onChange={(v) => { setOpen(true); setQuery(v); setIndex(0); }}
      onClick={() => setOpen(true)} onKeyDown={onKeyDown} onBlur={close} />
    {open && <AnchoredLayer target={anchor} position="bottom" align="start" spacing={4} clampHeight>
      {() => <div className="selectDropdown" style={{ width: anchor.current?.offsetWidth }} onMouseDown={(e) => e.preventDefault()}>
        <div className="listBox scroller-base scroller-thin" role="listbox" id={id} aria-label={t("uShwWv")}>
          {results.map((target, i) => <div className="listBoxItem" key={target.channel.id} role="option" id={`${id}-${target.channel.id}`}
            aria-selected={target === active} data-focus-visible={target === active || undefined}
            onMouseMove={() => setIndex(i)} onClick={() => pick(target)}>
            <TargetName target={target} />
          </div>)}
          {!results.length && <Text variant="body-md/normal" color="text-muted" role="status">{t("FVJt+8")}</Text>}
        </div>
      </div>}
    </AnchoredLayer>}
  </div>;
}

interface OverridesProps {
  guildId: string;
  settings: GuildSettings;
  modern: boolean;
}

function levelLabel(level: NotificationLevel, channelName: string) {
  if (level.allUnreads) return t("VGLEq/", { channelName });
  if (level.setting === MessageNotifications.ALL_MESSAGES) return t("TjtVTh", { channelName });
  if (level.setting === MessageNotifications.ONLY_MENTIONS) return t("3oPQOG", { channelName });
  return t("BvQ24S", { channelName });
}

export function NotificationOverrides({ guildId, settings, modern }: OverridesProps) {
  const channels = useChannelStore((s) => s.v);
  const members = useMemberStore((s) => s.v);
  const guilds = useGuildStore((s) => s.v);
  const account = useUserStore((s) => s.currentUserId);
  const targets = useMemo(() => overrideTargets(guildId), [guildId, channels, members, guilds, account]);
  const [added, setAdded] = useState(() => new Set<string>());
  const [latest, setLatest] = useState<{ id: string }>();
  const highlighted = useRef<HTMLTableRowElement>(null);
  useLayoutEffect(() => {
    if (!latest) return;
    highlighted.current?.scrollIntoView({ block: "nearest" });
    highlighted.current?.focus({ preventScroll: true });
    const timer = setTimeout(() => setLatest(undefined), 1000);
    return () => clearTimeout(timer);
  }, [latest]);
  const rows = targets.filter(({ channel }) => added.has(channel.id) || hasOverride(settings.channel_overrides[channel.id], modern));
  const muted = isMuteActive(settings);
  const levels = notificationLevels(modern).slice(0, 3);

  function add(id: string) {
    setAdded((ids) => new Set(ids).add(id));
    setLatest({ id });
  }
  function change(id: string, patch: Parameters<typeof updateChannelOverrideSettings>[2]) {
    if (!canViewGuildContent(guildId) || !browsableChannel(guildId, id)) return;
    updateChannelOverrideSettings(guildId, id, patch).catch(settingError);
  }
  function remove(id: string) {
    setAdded((ids) => {
      const next = new Set(ids);
      next.delete(id);
      return next;
    });
    change(id, (flags) => ({ ...levelPatch(flags, { setting: MessageNotifications.NULL }, modern, true), muted: false, mute_config: null }));
  }

  return <section>
    <OverridePicker targets={targets} add={add} />
    <div className="overrideTableScroller scroller-base scroller-thin">
      <table className="overrideTable" aria-label={t("O4TIvi")}>
        <thead><tr>
          <th>{t("uShwWv")}</th><th>{t("e29Z12")}</th>
          {modern && <th>{t("SCAPTL")}</th>}
          <th>{t("DD6gNd")}</th>{!modern && <th>{t("CtVGyQ")}</th>}
          <th><Tooltip text={t("8wbTQ6")} position="bottom"><span>{t("sWmtI6")}</span></Tooltip></th>
          <th aria-hidden />
        </tr></thead>
        <tbody>
          {!rows.length && <tr><td colSpan={6}><Text variant="body-sm/semibold" color="none">{t("2Y9ZfA")}</Text></td></tr>}
          {rows.map((target) => {
            const { channel } = target;
            const { id } = channel;
            const name = channel.name ?? "";
            const override = settings.channel_overrides[id];
            const own = override?.message_notifications ?? MessageNotifications.NULL;
            const level = own === MessageNotifications.NULL ? guildMessageNotifications(settings) : own;
            const hybrid = modern && supportsHybrid(channel);
            const selected = selectedLevel(level, hybrid, hybrid && resolveUnreadSetting(channel) === UnreadSetting.ALL_MESSAGES);
            const highlight = latest?.id === id;
            return <tr key={id} ref={highlight ? highlighted : undefined} data-highlight={highlight || undefined} tabIndex={-1}>
              <th scope="row"><TargetName faded target={target} /></th>
              {levels.map((choice, index) => <td key={index}>
                {(!choice.allUnreads || hybrid) && <Checkbox checked={!muted && selected === choice} disabled={muted}
                  aria-label={levelLabel(choice, name)} onChange={() => change(id, (flags) => ({
                    ...levelPatch(flags, choice, hybrid, true), muted: false, mute_config: null,
                  }))} />}
              </td>)}
              <td><Checkbox checked={isMuteActive(override)} aria-label={t("UovZPr", { channelName: name })}
                onChange={(v) => change(id, v ? muteSettings(-1) : { muted: false, mute_config: null })} /></td>
              <td><button type="button" className="overrideRemove wc-focus-ring" aria-label={t("Gd4bTU", { name })} onClick={() => remove(id)}><CircleXIcon size="xs" /></button></td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>
  </section>;
}

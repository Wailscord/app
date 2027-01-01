import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Button, Field, Modal, Scroller, Text, TextInput, useFieldIds } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { t } from "@/i18n";
import { MagnifyingGlassIcon, StageIcon, VoiceNormalIcon } from "@/icons";
import { getGuild, useChannelStore, useGuildStore, useMemberStore, useSelectedGuildId, useUserStore } from "@/stores";
import { useAccess } from "@/stores/channelAccess";
import { voiceCategory, voiceDestination, voiceDestinations } from "../audio/voiceTargets";

type ChooseChannel = (id?: string) => void;

function ChannelName({ channel }: { channel: Channel }) {
  const Icon = channel.type === ChannelType.GUILD_STAGE_VOICE ? StageIcon : VoiceNormalIcon;
  const category = voiceCategory(channel);
  return <div className="keybindChannelName">
    <Icon size="sm" />
    <Text variant="body-md/medium" color="text-strong" lineClamp={1}>{channel.name}</Text>
    {category && <Text variant="body-xs/normal" color="text-subtle" lineClamp={1}>{category}</Text>}
    <Text variant="body-xs/normal" color="text-subtle" lineClamp={1}>{getGuild(channel.guild_id)?.name}</Text>
  </div>;
}

function ChannelPicker({ choose, close }: { choose: ChooseChannel; close(): void }) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const guildId = useSelectedGuildId();
  const channels = useChannelStore((s) => s.v);
  const guilds = useGuildStore((s) => s.v);
  const members = useMemberStore((s) => s.v);
  const account = useUserStore((s) => s.currentUserId);
  const results = useMemo(() => voiceDestinations(guildId, query), [guildId, query, channels, guilds, members, account]);
  const active = results[index] ?? results[0];
  useLayoutEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function select(channel?: Channel) {
    if (channel && !voiceDestination(channel.id)) return;
    choose(channel?.id);
    close();
  }
  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    const { key } = event;
    if (key === "Enter") {
      event.preventDefault();
      select(active);
    } else if (results.length && (key === "ArrowUp" || key === "ArrowDown")) {
      event.preventDefault();
      const step = key === "ArrowUp" ? -1 : 1;
      setIndex(((results[index] ? index : 0) + step + results.length) % results.length);
    }
  }
  return <Modal title={t("Dm8O4e")} subtitle={t("q4JpM8")} onClose={close}>
    <TextInput autoFocus role="combobox" aria-label={t("tG0r7g")} aria-controls={id} aria-expanded={!!active}
      aria-activedescendant={active && `${id}-${active.id}`} aria-autocomplete="list" autoComplete="off" spellCheck={false}
      prefix={<MagnifyingGlassIcon size="sm" />} placeholder={t("tG0r7g")} value={query}
      onChange={(value) => { setQuery(value); setIndex(0); }} onKeyDown={keyDown} />
    <Scroller id={id} role="listbox" ref={list} className="keybindChannelResults" aria-label={t("+N3fW7")}>
      {results.map((channel, i) => <div key={channel.id} id={`${id}-${channel.id}`} role="option" aria-selected={channel === active}
        onMouseMove={() => setIndex(i)} onClick={() => select(channel)}>
        <ChannelName channel={channel} />
      </div>)}
      {!active && query && <Text role="status" variant="body-md/medium" color="text-muted">{t("zHjCd1")}</Text>}
    </Scroller>
  </Modal>;
}

export function VoiceKeybindTarget({ id, onSelect }: { id?: string; onSelect: ChooseChannel }) {
  const ids = useFieldIds();
  const [open, setOpen] = useState(false);
  const channel = useAccess(() => voiceDestination(id));
  useGuildStore(() => getGuild(channel?.guild_id)?.name);
  useAccess(() => channel && voiceCategory(channel));
  return <div className="keybindChannel">
    <Field ids={ids} label={t("q4JpM8")}>
      <div className="keybindChannelSelection">
        <div className="keybindChannelValue">
          {channel ? <ChannelName channel={channel} /> : <Text variant="body-md/medium" color="text-muted">{t("/fYIK7")}</Text>}
        </div>
        <Button onClick={() => setOpen(true)}>{t("Dm8O4e")}</Button>
      </div>
    </Field>
    {open && <ChannelPicker choose={onSelect} close={() => setOpen(false)} />}
  </div>;
}

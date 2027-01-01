import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { AnchoredLayer, Avatar, Button, Checkbox, Clickable, InputWrapper, Modal, Select, Text, TextButton, useEscapeLayer } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import {
  ArrowAngleRightUpIcon, ChevronSmallDownIcon, EmbedIcon, FileIcon, ImageIcon, LinkIcon, PlusMediumIcon, PollsIcon,
  RobotIcon, SoundboardIcon, StickerIcon, TrashIcon, UserIcon, VideoIcon, WebhookIcon, XSmallIcon, type IconProps,
} from "@/icons";
import { t } from "@/i18n";
import { getCurrentUser, getUser, useChannelStore, useGuildStore, useMemberStore, useRelationshipStore, useUserStore } from "@/stores";
import { MAX_QUERY } from "@/stores/searchHistory";
import { channelIconURL, userAvatarURL } from "@/utils";
import { DateField as DateInput } from "@/views/events/DateTimeFields";
import { channelTypeIcon } from "@/views/guilds/ChannelIcon";
import { answer, available, FIRST_SEARCH_DAY, today, choices, filterQuery, prefix, splitFilters, type Choice, type ChoiceField, type DateField, type Scope, type Term } from "./filters";
import { conversationName, searchResolver } from "./resolver";
import { tokenize } from "./tokenizer";

const icons: Record<string, React.ComponentType<IconProps>> = {
  link: LinkIcon, embed: EmbedIcon, poll: PollsIcon, file: FileIcon, video: VideoIcon, image: ImageIcon, sound: SoundboardIcon,
  sticker: StickerIcon, snapshot: ArrowAngleRightUpIcon, user: UserIcon, bot: RobotIcon, webhook: WebhookIcon,
};

export function ChoiceIcon({ choice, size = 20 }: { choice: Choice; size?: 14 | 20 }) {
  if (choice.user) return <Avatar src={userAvatarURL(choice.user, false, 20)} size={20} />;
  const { channel } = choice;
  if (channel && !channel.guild_id) {
    const user = channel.type === ChannelType.DM ? getUser(channel.recipient_ids?.[0] ?? channel.recipients?.[0]?.id ?? "") : undefined;
    return <Avatar src={user ? userAvatarURL(user, false, 20) : channelIconURL(channel, 20)} size={size === 14 ? 16 : 20} />;
  }
  const Icon = channel ? channelTypeIcon(channel) : icons[choice.value.replace(/^-/, "")];
  return Icon ? <Icon size="custom" width={size} height={size} /> : null;
}

function chipLabel({ field, text }: Term) {
  const value = text.slice(text.indexOf(":") + 1).trim();
  if (field === "IN" && value.startsWith('"')) return value.slice(1, -1).replaceAll(/\\(.)/g, "$1");
  return value === "@me" ? t("Qf3ptv") : value;
}

interface PickerProps {
  optionsFor: (field: ChoiceField, text: string) => Choice[];
  field: ChoiceField;
  terms: Term[];
  label: string;
  hint: string;
  placeholder: string;
  update: (terms: Term[]) => void;
}

interface ListProps {
  id: string;
  label: string;
  index: number;
  single: boolean;
  options: Choice[];
  selected: Term[];
  pick: (choice: Choice) => void;
  hover: (index: number) => void;
}

function ChoiceList({ id, label, index, single, options, selected, pick, hover }: ListProps) {
  return <div className="listBox scroller-base scroller-thin" role="listbox" aria-label={label} aria-multiselectable={!single} id={`${id}-choices`}>
    {options.map((choice, i) => {
      const checked = selected.some((item) => item.value === choice.value);
      return <div key={choice.value} role="option" id={`${id}-${i}`} aria-selected={checked} className="listBoxItem searchChoice"
        data-focus-visible={i === index || undefined} onMouseEnter={() => hover(i)} onClick={() => pick(choice)}>
        <ChoiceIcon choice={choice} /><span>{choice.label}</span><span className="searchOptionDescription">{choice.description}</span>
        {!single && <Checkbox displayOnly checked={checked} />}
      </div>;
    })}
    {!options.length && <Text className="searchOption" color="text-muted">{t("ZGVL3g", { count: 0 })}</Text>}
  </div>;
}

function FilterPicker({ optionsFor, field, terms, label, hint, placeholder, update }: PickerProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [text, setText] = useState("");
  const selected = terms.filter((item) => item.field === field);
  const single = field === "PINNED";
  const searchable = field === "FROM" || field === "MENTIONS" || field === "IN";
  const options = useMemo(() => open ? optionsFor(field, text) : [], [open, optionsFor, field, text]);
  const index = active < options.length ? active : 0;
  const close = () => { setOpen(false); setText(""); setActive(0); };
  useEscapeLayer(close, open);
  const remove = (item: Term) => update(terms.filter((term) => term !== item));
  function pick(choice: Choice) {
    const existing = selected.find((term) => term.value === choice.value);
    if (existing) remove(existing);
    else {
      const next = single ? terms.filter((term) => term.field !== field) : terms;
      update([...next, { field, value: choice.value, text: `${prefix(field)} ${answer(choice)}` }]);
    }
    setText("");
    if (single) close();
  }
  function keyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    const last = selected.at(-1);
    if (e.key === "Backspace" && !text && last) {
      remove(last);
    } else if (e.key === "Enter" || (!searchable && e.key === " ")) {
      if (!open) setOpen(true);
      else if (options[index]) pick(options[index]);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!open) setOpen(true);
      else if (options.length) {
        const next = (index + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
        setActive(next);
        document.getElementById(`${id}-${next}`)?.scrollIntoView({ block: "nearest" });
      }
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }
  return <section className="searchFilterSection">
    <Text tag="label" htmlFor={id} color="text-strong" variant="body-md/medium">{label}</Text>
    <Text id={`${id}-hint`} color="text-subtle" variant="body-sm/normal">{hint}</Text>
    <div className="searchFilterField" ref={anchor} onMouseDown={(e) => {
      if (e.target === input.current || (e.target as Element).closest("button")) return;
      e.preventDefault(); input.current?.focus(); setOpen(true);
    }}>
      <InputWrapper className={`searchFilterControl${open ? " isFocused" : ""}`}>
        <div className="searchFilterChips">
          {selected.map((term, i) => <button key={`${term.value}:${i}`} type="button" className="searchChip" onClick={() => remove(term)}>
            <span>{chipLabel(term)}</span><XSmallIcon size="xs" />
          </button>)}
          <input id={id} ref={input} role="combobox" autoComplete="off" readOnly={!searchable} value={text} placeholder={selected.length ? "" : placeholder}
            aria-describedby={`${id}-hint`} aria-expanded={open} aria-controls={open ? `${id}-choices` : undefined}
            aria-activedescendant={options[index] && `${id}-${index}`} onKeyDown={keyDown} onFocus={() => setOpen(true)} onBlur={close}
            onClick={() => setOpen(true)} onChange={(e) => { setText(e.currentTarget.value); setOpen(true); setActive(0); }} />
        </div>
        <ChevronSmallDownIcon size="sm" />
      </InputWrapper>
      {open && <AnchoredLayer target={anchor} position="bottom" align="start" spacing={4} clampHeight>{() =>
        <div className="selectDropdown" style={{ width: anchor.current?.offsetWidth }} onMouseDown={(e) => e.preventDefault()}>
          <ChoiceList id={id} label={label} index={index} single={single} options={options} selected={selected} pick={pick} hover={setActive} />
        </div>}
      </AnchoredLayer>}
    </div>
  </section>;
}

const isDate = (item: Term) => item.field === "BEFORE" || item.field === "AFTER" || item.field === "ON";

function DateFilters({ terms, update }: Pick<PickerProps, "terms" | "update">) {
  const dates = terms.filter(isDate);
  function change(target: Term | null, field: DateField, value: string) {
    const next = { field, value, text: `${prefix(field)} ${value}` };
    update(target ? terms.map((item) => item === target ? next : item) : [...terms, next]);
  }
  return <section className="searchFilterSection">
    <Text color="text-strong" variant="body-md/medium">{t("oesnwm")}</Text>
    <Text color="text-subtle" variant="body-sm/normal">{t("A2DY6J")}</Text>
    {dates.map((term, index) => <div key={index} className="searchFilterDate">
      <Select<DateField> aria-label={t("ArxagQ")} value={term.field as DateField} onChange={(field) => change(term, field, term.value)} options={[
        { value: "BEFORE", label: t("ptL/DP") }, { value: "AFTER", label: t("waQeEV") }, { value: "ON", label: t("LT5TnZ") },
      ]} />
      <DateInput label={t("oesnwm")} hideLabel min={FIRST_SEARCH_DAY} max={today()} value={term.value} onChange={(value) => change(term, term.field as DateField, value)} />
      <Clickable className="searchFilterRemove" aria-label={t("2LwBlF", { filterNumber: index + 1 })} onClick={() => update(terms.filter((item) => item !== term))}>
        <TrashIcon size="md" />
      </Clickable>
    </div>)}
    {dates.length < 4 && <Button variant="secondary" fullWidth icon={PlusMediumIcon} onClick={() => change(null, "BEFORE", today())}>{t("iP9YpB")}</Button>}
  </section>;
}

interface FilterProps {
  channel: Channel;
  scope: Scope;
  query: string;
  hidden: boolean;
  onClose: () => void;
  apply: (query: string) => void;
}

export function SearchFiltersModal({ channel, scope, query, hidden, onClose, apply }: FilterProps) {
  const [initial] = useState(() => splitFilters(tokenize(query, searchResolver(channel.guild_id)), scope, hidden));
  const [terms, setTerms] = useState(initial.terms);
  const [limit, setLimit] = useState(false);
  useChannelStore((s) => s.v);
  useGuildStore((s) => s.v);
  useMemberStore((s) => s.v);
  useRelationshipStore((s) => s.v);
  useUserStore((s) => s.v);
  const next = filterQuery(terms, initial.rest);
  const invalid = terms.some((item) => isDate(item) && !initial.terms.includes(item) && (item.value < FIRST_SEARCH_DAY || item.value > today()));
  const unchanged = next === filterQuery(initial.terms, initial.rest);
  function update(items: Term[]) {
    const tooLong = filterQuery(items, initial.rest).length > MAX_QUERY;
    setLimit(tooLong);
    if (!tooLong) setTerms(items);
  }
  function optionsFor(field: ChoiceField, text: string) {
    const ids = scope === "allDMs" && (field === "FROM" || field === "MENTIONS")
      ? terms.flatMap((item) => item.field === "IN" ? item.value.split(",") : []) : [];
    return choices(field, channel, scope, text, ids);
  }
  const picker = { terms, optionsFor, update };
  const username = getCurrentUser()?.username;
  const allowPeople = available("FROM", scope, hidden);
  return <Modal title={t("F8a0W/")} className="searchFiltersModal" onClose={onClose} footerInput={<>
    <TextButton disabled={!terms.length} onClick={() => update([])}>
      {t("YfwFu1")}{terms.length > 0 && ` (${terms.length})`}
    </TextButton>
    {limit && <Text className="searchLimit" role="alert" color="text-feedback-critical">{t("zzAcsv")}</Text>}
  </>} footer={<>
    <Button variant="secondary" onClick={onClose}>{t("ETE/oC")}</Button>
    <Button disabled={unchanged || invalid} onClick={() => apply(next)}>{t("qDzapn")}</Button>
  </>}>
    {allowPeople && <FilterPicker {...picker} field="FROM" label={t("Qz6eOR")} hint={t("2JyXnO")} placeholder={t("V4WMj/", { username })} />}
    {available("IN", scope, hidden) && <FilterPicker {...picker} field="IN" label={t("kLrM/s")} hint={t(scope === "allDMs" ? "b+abYv" : "x8cC0z")}
      placeholder={t("K4l507", { channelName: conversationName(channel) })} />}
    <FilterPicker {...picker} field="HAS" label={t("892qg1")} hint={t("Oa//IE")} placeholder={t("tROvHH")} />
    {allowPeople && <FilterPicker {...picker} field="MENTIONS" label={t("HEBnRU")} hint={t("PdfTqT")} placeholder={t("zka3aJ", { username })} />}
    <DateFilters terms={terms} update={update} />
    <FilterPicker {...picker} field="AUTHOR_TYPE" label={t("Xgc1av")} hint={t("XaOAdt")} placeholder={t("CAdOdf")} />
    <FilterPicker {...picker} field="PINNED" label={t("6LYPWS")} hint={t("L8jjfu")} placeholder={t("AQpFbX")} />
  </Modal>;
}

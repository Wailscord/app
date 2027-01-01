import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import { Avatar, Button, ContextMenu, Popout, SearchBar, Text, Tooltip, cx, openContextMenu, type MenuEntry } from "@/components/common";
import { t, type MessageKey } from "@/i18n";
import { ChatIcon, ChevronSmallDownIcon, LockIcon, MoreHorizontalIcon, NitroWheelIcon, PaintbrushThinIcon, PencilIcon, ShopIcon } from "@/icons";
import { Markdown, parseBio } from "@/markdown";
import { navigate } from "@/router";
import { useExperimentBucket } from "@/stores/experiments";
import { useGuilds } from "@/stores/guild";
import { computePermissions } from "@/stores/permission";
import { userTag } from "@/utils/names";
import { hasPermission, Permissions } from "@/utils/permissions";
import { rgbHex } from "@/utils/profileColors";
import { TagLabel } from "@/views/guilds/ServerTag";
import { openGuildSettings } from "@/views/guilds/settings";
import { ImageSelector } from "@/views/settings/ProfileImagePicker";
import { useShopExit } from "@/views/settings/profileUpsells";
import { TagChoice } from "@/views/settings/ServerTagSetting";
import { BodySection } from "../BodySection";
import { copyInfo } from "../ProfileHeader";
import { editCustomStatus, OwnStatus } from "../OwnStatus";
import { shareProfileEntry } from "../ShareProfile";
import { StyledName } from "../StyledName";
import { BioField, InlineField } from "./InlineField";
import type { MyProfile } from "./useMyProfile";
import "./editor.css";

const NameStyleEditor = lazy(async () => ({ default: (await import("@/views/settings/NameStyleEditor")).NameStyleEditor }));
const CollectiblePicker = lazy(async () => ({ default: (await import("@/views/settings/ProfileCollectiblePicker")).ProfileCollectiblePicker }));
const bioPrompts: MessageKey[] = ["azW8+y", "CXkR1L", "eutr4P", "wA2XhW", "ZPB6+J", "qqCBRd", "lnZQ9J", "w0Xxhk", "ul8ANJ", "u7WCGI"];

function choice(id: string, label: MessageKey, action: () => void, danger = false): MenuEntry {
  return { type: "item", id, label: t(label), action, color: danger ? "danger" : undefined };
}

function avatarItems(own: MyProfile): MenuEntry[] {
  const { form, draft, guild, user, pick, edit } = own;
  if (guild && !form.nitro) return [];
  const avatar = draft?.avatar === undefined ? form.saved.avatar : draft.avatar;
  const items = [choice("change-avatar", "4OynCD", () => pick("avatar")), choice("change-decoration", "HykynS", () => pick(0))];
  if (avatar) items.push(choice("clear-avatar", guild && user.avatar ? "TDjKDm" : "twB3fz", () => edit({ avatar: null }), true));
  if (form.wear.selected[0]) items.push(choice("clear-decoration", guild && form.main[0] ? "2u5yu0" : "9rx5GO", () => edit({ wear: { ...draft?.wear, 0: null } }), true));
  return items;
}

function bannerItems(own: MyProfile): MenuEntry[] {
  const { form, draft, guild, user, pick, edit } = own, { nitro } = form;
  if (guild && !nitro) return [];
  const banner = draft?.banner === undefined ? form.saved.banner : draft.banner, { selected } = form.wear;
  const items = [choice("change-effect", "/6nv6N", () => pick(1)), choice("change-frame", "oTSa/q", () => pick(3))];
  if (nitro) items.unshift(choice("change-banner", "N0bC3P", () => pick("banner")));
  if (nitro && banner) items.push(choice("clear-banner", guild && user.banner ? "jHlJNS" : "tT9n7D", () => edit({ banner: null }), true));
  if (selected[1]) items.push(choice("clear-effect", guild && form.main[1] ? "Lb7lu9" : "zUOlT6", () => edit({ wear: { ...draft?.wear, 1: null } }), true));
  if (selected[3]) items.push(choice("clear-frame", guild && form.main[3] ? "A0pzWn" : "8DfADq", () => edit({ wear: { ...draft?.wear, 3: null } }), true));
  return items;
}

function EditArea({ items, label, className, children }: { items: MenuEntry[]; label: string; className: string; children: ReactNode }) {
  return <div className={className}>
    {children}
    {items.length > 0 && <button type="button" className="pe-hit wc-focus-ring" aria-label={label} aria-haspopup="menu"
      onClick={(event) => openContextMenu(event, (close) => <ContextMenu items={items} onClose={close} aria-label={label} />)}>
      <span className="up-bannerButton"><PencilIcon size="xs" color="currentColor" /></span>
    </button>}
  </div>;
}

export function MyHeader({ own }: { own: MyProfile }) {
  const { look, editing, saving } = own, active = editing && !saving;
  return <header className="up-header">
    <EditArea className="up-banner pe-banner" label={t("FzU73A")} items={active ? bannerItems(own) : []}>
      <div className="pe-fill" style={{ backgroundColor: rgbHex(look.accent), backgroundImage: look.banner ? `url("${look.banner}")` : undefined }} />
    </EditArea>
    <EditArea className="up-avatar pe-avatarArea" label={t("YAgq3W")} items={active ? avatarItems(own) : []}>
      <Avatar src={look.avatar} size={120} decoration={look.decoration} aria-label={own.user.username} />
    </EditArea>
    <OwnStatus edit={(prompt) => editCustomStatus(own.user.id, prompt)} />
  </header>;
}

function NameField({ own }: { own: MyProfile }) {
  const { form, guild, look, canNickname, pick, edit } = own;
  const trailing = form.nitro && canNickname && <Tooltip text={t("lqKKI2")}><button type="button" className="pe-icon wc-focus-ring" aria-label={t("Wkg/CF")} aria-haspopup="dialog" onClick={() => pick("style")}>
    <PaintbrushThinIcon size="xs" color="currentColor" /></button></Tooltip>;
  return <InlineField className="pe-name heading-xl/semibold" label={t(guild ? "mq6Cg9" : "XuZU7A")} value={form.name} placeholder={guild ? t("YcDKr8") : own.user.username}
    maxLength={32} disabled={!canNickname} helper={canNickname ? undefined : t("gzjxQi")} trailing={trailing} commit={(name) => edit({ name: name.trim() })}
    preview={(text, focused) => <span className={cx("pe-nameText", focused && !text && "is-empty")}>
      <StyledName name={focused ? text.trim() || form.fallbackName : look.name} styles={look.styles} effects={!guild} animated />
      {!canNickname && <span className="pe-lock"><LockIcon size="refresh_sm" color="var(--icon-subtle)" /></span>}</span>} />;
}

function CreateTag({ label }: { label: string }) {
  const enabled = useExperimentBucket("2026-10-server-tag-upsell-on-profile") > 0;
  const guilds = useGuilds().filter((guild) => !guild.profile?.tag && hasPermission(computePermissions(guild), Permissions.MANAGE_GUILD));
  if (!enabled || !guilds.length) return null;
  return <Button size="small" variant="secondary" onClick={(event) => guilds.length === 1 ? openGuildSettings(guilds[0].id, "tag") :
    openContextMenu(event, (close) => <ContextMenu onClose={close} aria-label={label}
      items={guilds.map(({ id, name }) => ({ type: "item", id, label: name, action: () => openGuildSettings(id, "tag") }))} />)}>{label}</Button>;
}

function TagList({ own, close }: { own: MyProfile; close(): void }) {
  const { choices, value } = own.form.tag;
  const [query, setQuery] = useState("");
  const rows = [...choices.values()].filter(({ name, tag }) => `${name} ${tag}`.toLowerCase().includes(query.trim().toLowerCase()));
  const pick = (primaryGuildId: string | null) => { own.edit({ primaryGuildId }); close(); };
  if (!choices.size && !own.form.tag.saved) return <div className="pe-tags is-empty" role="dialog" aria-label={t("Fo0g9x")}>
    <Text variant="body-sm/normal" color="text-muted">{t("NV+MBV")}</Text><CreateTag label={t("65zBhE")} />
  </div>;
  return <div className="pe-tags" role="dialog" aria-label={t("Fo0g9x")}>
    <div className="pe-tagSearch"><SearchBar query={query} onChange={setQuery} autoFocus placeholder={t("5h0QOP")} aria-label={t("5h0QOP")} /><CreateTag label={t("CumH4u")} /></div>
    <div role="listbox" aria-label={t("Pdd1nd")}>
      {!query && <button type="button" role="option" aria-selected={!value} className="wc-focus-ring" onClick={() => pick(null)}>
        <Text tag="span" variant="body-md/normal" color="input-placeholder-text-default" className="pe-placeholder">{t("VxdWWH")}</Text></button>}
      {rows.map((option) => <button key={option.id} type="button" role="option" aria-selected={value === option.id} className="wc-focus-ring" onClick={() => pick(option.id)}><TagChoice option={option} /></button>)}
    </div>
  </div>;
}

function TagField({ own }: { own: MyProfile }) {
  const { selected } = own.form.tag;
  const canCreate = useExperimentBucket("2026-10-server-tag-upsell-on-profile") > 0;
  if (!own.form.tag.choices.size && !own.form.tag.saved && !canCreate) return null;
  return <Popout renderPopout={({ closePopout }) => <TagList own={own} close={closePopout} />}>
    <button type="button" className={cx("pe-tag wc-focus-ring", !selected && "is-empty")} aria-haspopup="dialog" aria-label={selected ? t("R1AXap", { tag: selected.tag }) : t("Pdd1nd")}>
      {selected ? <TagLabel tag={selected} /> : <Text tag="span" variant="body-xs/normal" color="input-placeholder-text-default" className="pe-placeholder">{t("Pdd1nd")}</Text>}<ChevronSmallDownIcon size="xs" color="currentColor" className="pe-tagChevron" />
    </button>
  </Popout>;
}

export function MyNames({ own, children }: { own: MyProfile; children?: ReactNode }) {
  const { form, look, user, guild, editing, edit } = own;
  if (!editing) return <div className="up-nameSection">
    <Text variant="heading-xl/semibold" color="text-strong"><StyledName name={look.name} styles={look.styles} effects={!guild} animated /></Text>
    <div className="up-usernameAndPronounsRow"><Text variant="body-sm/normal" color="text-strong" tag="span">{userTag(user)}</Text>
      {look.pronouns && <><div className="up-dotSpacer" /><Text tag="span" variant="body-sm/normal" className="up-pronouns">{look.pronouns}</Text></>}{children}</div>
  </div>;
  return <div className="up-nameSection" inert={own.saving}>
    <NameField own={own} />
    <div className="up-usernameAndPronounsRow">
      <Text variant="body-sm/normal" color="text-strong" tag="span">{userTag(user)}</Text>
      <div className="up-dotSpacer" />
      <InlineField className="pe-pronouns" label={t("rniRE+")} value={form.pronouns} placeholder={guild ? t("AXiE0i") : t("76Aqhl")} maxLength={40} commit={(pronouns) => edit({ pronouns })}
        preview={form.pronouns && <Text tag="span" variant="body-sm/normal" color="text-strong">{form.pronouns}</Text>} />
      {!guild && <TagField own={own} />}
      {children}
    </div>
  </div>;
}

export function MyBio({ own }: { own: MyProfile }) {
  const { form, look, guild, editing, edit } = own;
  const [prompt] = useState(() => bioPrompts[Math.floor(Math.random() * bioPrompts.length)]);
  const nodes = useMemo(() => look.bio ? parseBio(look.bio) : null, [look.bio]);
  const shown = nodes && <div className="up-bio"><Markdown nodes={nodes} /></div>;
  const locked = !!guild && !form.nitro;
  if (!editing || locked) return shown && <BodySection title={t("ZzAR2Y")} hideTitle>{shown}</BodySection>;
  return <section className="up-profileSection" inert={own.saving}>
    <Text variant="body-xs/medium" color="text-subtle" className="up-sectionTitle">{t(guild ? "jVai8N" : "ZzAR2Y")}
      {guild && <Tooltip text={t("5AFxuK")}><span role="img" aria-label={t("5AFxuK")}><NitroWheelIcon size="xxs" color="currentColor" /></span></Tooltip>}</Text>
    <BioField className="pe-bioField" label={t("YWo+Zd")} editLabel={t("lO3n7a")} value={form.bio} placeholder={t(guild ? "yPJ9xr" : prompt)} maxLength={190} preview={shown ?? undefined} commit={(bio) => edit({ bio: bio.trim() })} />
  </section>;
}

export function MyActions({ own, onClose }: { own: MyProfile; onClose(): void }) {
  const { user, look } = own;
  return <div className="up-profileActions">
    <Button disabled size="small" icon={ChatIcon}>{t("zROXEV")}</Button>
    <Tooltip text={t("b2d0N0")}><button type="button" className="up-actionIcon wc-focus-ring" aria-label={t("b2d0N0")} onClick={() => { if (own.canLeave()) { onClose(); navigate("/shop"); } }}><ShopIcon size="sm" color="currentColor" /></button></Tooltip>
    <Tooltip text={t("UKOtz+")}><button type="button" className="up-actionIcon wc-focus-ring" aria-label={t("UKOtz+")} aria-haspopup="menu"
      onClick={(event) => openContextMenu(event, (close) => <ContextMenu onClose={close} aria-label={t("UKOtz+")} items={[shareProfileEntry(user), copyInfo(user, look.avatar, look.banner)]} />)}>
      <MoreHorizontalIcon size="sm" color="currentColor" /></button></Tooltip>
  </div>;
}

export function MyPickers({ own }: { own: MyProfile }) {
  const { picker, pick, form, draft, look, preview, edit } = own;
  const { shop, confirm } = useShopExit(own.dirty);
  const close = () => pick(undefined), change = preview.active ? preview.change : edit;
  if (picker === undefined) return confirm || null;
  if (picker === "avatar" || picker === "banner") return <ImageSelector field={picker} canAnimate={preview.active || form.canAnimate} close={close}
    locked={!preview.active && !form.nitro && (!!own.guild || picker === "banner")}
    onChange={(data, avatarOrigin) => { if (picker === "banner") change({ banner: data, bannerDescription: avatarOrigin?.description }); else if (preview.active) preview.change({ avatar: data, avatarDescription: avatarOrigin?.description }); else edit({ avatar: data, avatarOrigin }); }} />;
  return <Suspense fallback={null}>
    {picker === "style" ? <NameStyleEditor profile={look} close={close} apply={(displayNameStyles) => { change({ displayNameStyles }); close(); }} /> :
      <CollectiblePicker kind={picker} preview={form.wear.preview} selected={form.wear.selected[picker]} close={close} shop={shop}
        apply={(choice) => edit({ wear: { ...draft?.wear, [picker]: choice } })} />}
    {confirm}
  </Suspense>;
}

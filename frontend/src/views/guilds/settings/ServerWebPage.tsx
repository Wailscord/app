import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Anchor, Button, ConfirmModal, CopyButton, Field, Heading, Popout, Select, Spinner, Text, TextArea, TextInput, useFieldIds } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import type { Guild } from "@/discord/types";
import { t, tx, type MessageKey } from "@/i18n";
import { ChevronSmallDownIcon, ChevronSmallUpIcon, CircleCheckIcon, ReactionIcon, TrashIcon, XSmallIcon } from "@/icons";
import {
  aboutLimits, loadWebPage, maxSocialLinks, reasonLimits, saveWebPage, webPageChanged, webPageErrors, webPageSteps,
  type JoinReason, type WebPage, type WebPageDraft, type WebPageErrors, type WebPageMetadata,
} from "@/stores/actions/serverWebPage";
import { listed } from "@/stores/actions/serverAccessPolicy";
import { refreshed } from "@/stores/copyRefresh";
import { guildDiscoverySplashURL } from "@/utils/cdn";
import { AccessoryEmoji } from "@/views/chat/accessories/emoji";
import { EmojiPicker } from "@/views/expression/EmojiPicker";
import { helpLink } from "@/views/settings/DataUsage";
import { DiscoveryRequirements } from "./DiscoveryRequirements";
import { discoveryCover } from "./ServerAccessDiscovery";
import type { ServerEditorProps } from "./ServerEditor";
import { platformAt, platforms, socialLinkValue } from "./socialLinks";
import { imageError } from "@/views/menus/imageError";
import "./serverWebPage.css";

const empty: JoinReason = { reason: "", emoji_name: null };
const placeholders = ["9dhBGo", "8RmhKF", "2t0V83", "l8WqCR"] as const;
type Step = keyof ReturnType<typeof webPageSteps>;
const steps: [Step, MessageKey][] = [["cover", "DU8jF2"], ["description", "SW5OH6"], ["about", "m3b3WL"], ["reasons", "qpx5MN"]];

interface FormProps {
  guild: Guild;
  page: WebPage;
  draft: WebPageDraft;
  errors: WebPageErrors;
  busy: boolean;
  change: (patch: Partial<WebPageDraft>) => void;
  update: (patch: Partial<WebPageMetadata>) => void;
}

function Category({ page, draft, errors, busy, update }: FormProps) {
  const primary = useFieldIds(), secondary = useFieldIds();
  const { primary_category_id, category_ids } = draft.metadata;
  const option = ({ id, name }: { id: number; name: string }) => ({ value: String(id), label: name });
  return <section className="webPageFields">
    <Field ids={primary} label={t("GjPpSu")} description={t("MVXonM")} error={errors.primary_category_id}>
      <Select aria-label={t("GjPpSu")} placeholder={t("XqMe3N")} disabled={busy} value={primary_category_id ? String(primary_category_id) : null}
        options={page.categories.filter(({ is_primary }) => is_primary).map(option)} onClear={() => update({ primary_category_id: 0 })}
        onChange={(id) => update({ primary_category_id: Number(id) })} />
    </Field>
    <Field ids={secondary} label={t("oOPlPA")}>
      <div className="serverAccessPills">{category_ids.map((id) => <Button key={id} size="tiny" variant="secondary" icon={XSmallIcon} iconPosition="end" disabled={busy}
        onClick={() => update({ category_ids: category_ids.filter((item) => item !== id) })}>{page.categories.find((item) => item.id === id)?.name ?? id}</Button>)}</div>
      {category_ids.length < 5 && <Select aria-label={t("oOPlPA")} placeholder={t("XqMe3N")} disabled={busy} value={null}
        options={page.categories.filter(({ id }) => !category_ids.includes(id)).map(option)} onChange={(id) => update({ category_ids: [...category_ids, Number(id)] })} />}
    </Field>
  </section>;
}

function Cover({ guild, draft, errors, busy, change }: FormProps) {
  const ids = useFieldIds(), input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const splash = draft.discovery_splash;
  const src = splash?.startsWith("data:") ? splash : guildDiscoverySplashURL({ id: guild.id, discovery_splash: splash }, 512);
  async function choose(file: File) {
    setError("");
    try { change({ discovery_splash: await discoveryCover(file) }); }
    catch (reason) { setError(imageError(reason)); }
  }
  const pick = () => input.current?.click();
  return <Field ids={ids} label={t("8bT/Cu")} description={t("WCWT7A")} error={error || errors.discovery_splash}>
    <div className="webPageCover">
      <input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void choose(file);
      }} />
      <button type="button" className="wc-focus-ring" disabled={busy} aria-label={t("uPvxqJ")} onClick={pick}>{src && <img src={src} alt="" />}<span>{t("uPvxqJ")}</span></button>
      <Button id={ids.controlId} size="small" variant="secondary" fullWidth disabled={busy} onClick={pick}>{t("yG2pUi")}</Button>
    </div>
  </Field>;
}

function Reasons({ guild, draft, errors, busy, update }: FormProps) {
  const ids = useFieldIds();
  const { reasons_to_join: saved, automatic_pages: automatic } = draft.metadata;
  const reasons = saved.length ? saved : Array<JoinReason>(reasonLimits.count).fill(empty);
  const set = (index: number, patch: Partial<JoinReason>) => update({
    reasons_to_join: Array.from({ length: Math.max(reasons.length, reasonLimits.count) }, (_, i) => i === index ? { ...(reasons[i] ?? empty), ...patch } : reasons[i] ?? empty),
  });
  return <Field ids={ids} label={t("vUmXsR")} error={errors.reasons_to_join}
    description={automatic ? t("U/Zo5A", { minLength: reasonLimits.min, maxLength: reasonLimits.max }) : t("esnBnW")}>
    <div className="webPageFields">{placeholders.map((placeholder, index) => {
      const { reason, emoji_name: emoji } = reasons[index] ?? empty;
      return <TextInput key={placeholder} id={index === 0 ? ids.controlId : undefined} aria-label={t("vUmXsR")} placeholder={t(placeholder)} value={reason} maxLength={reasonLimits.max} disabled={busy}
        onChange={(value) => set(index, { reason: value })}
        prefix={<Popout position="right" align="top" animation="none" renderPopout={({ closePopout }) => <EmojiPicker guildId={guild.id} channelId={null} relatedEmoji
          onClose={closePopout} onSelect={({ id, name }) => { if (!id) set(index, { emoji_name: name }); }} />}>
          <button type="button" className="webPageEmoji wc-focus-ring" disabled={busy} aria-label={t("4ahTBl")}>
            {emoji ? <AccessoryEmoji emoji={{ id: null, name: emoji }} size={20} /> : <ReactionIcon size="sm" />}
          </button>
        </Popout>}
        trailing={reason || emoji ? <Button size="tiny" variant="icon-only" icon={XSmallIcon} aria-label={t("VkKicb")} disabled={busy} onClick={() => set(index, empty)} /> : undefined} />;
    })}</div>
  </Field>;
}

function SocialLinks({ draft, errors, busy, update }: FormProps) {
  const ids = useFieldIds(), links = draft.metadata.social_links;
  const used = links.map(platformAt);
  const set = (index: number, link: string) => update({ social_links: links.with(index, link) });
  return <Field ids={ids} label={t("V5mNyb")} description={t("d3kA9a")} error={errors.social_links}>
    <div className="webPageFields">
      {links.map((link, index) => {
        const platform = used[index];
        return <div key={index} className="webPageSocial">
          <Select aria-label={t("xSALIK")} placeholder={t("xSALIK")} disabled={busy} value={platform?.name ?? null}
            options={platforms.filter((item) => item === platform || !used.includes(item)).map(({ name }) => ({ value: name, label: name }))}
            onChange={(name) => set(index, platforms.find((item) => item.name === name)?.url ?? "")} />
          <TextInput aria-label={t("V5mNyb")} value={platform ? link.replace(platform.url, "") : link} prefix={platform?.url} placeholder={platform ? undefined : t("Q6o4pJ")}
            maxLength={150} disabled={busy || !platform} onChange={(value) => { const next = socialLinkValue(platform, value); if (next !== undefined) set(index, next); }}
            trailing={<Button size="tiny" variant="icon-only" icon={TrashIcon} aria-label={t("N86XcP")} disabled={busy} onClick={() => update({ social_links: links.toSpliced(index, 1) })} />} />
        </div>;
      })}
      <Button id={ids.controlId} size="small" variant="secondary" disabled={busy || links.length >= maxSocialLinks} onClick={() => update({ social_links: [...links, ""] })}>{t("Qvovjc")}</Button>
    </div>
  </Field>;
}

function StepRow({ done, children }: { done: boolean; children: ReactNode }) {
  return <li><Text tag="span" variant="body-md/normal" color="interactive-text-active">{children}</Text>
    {done ? <CircleCheckIcon size="md" color="var(--icon-feedback-positive)" /> : <span className="webPageOpenStep" />}</li>;
}

function PublishSteps({ draft, busy, publish }: { draft: WebPageDraft; busy: boolean; publish: () => void }) {
  const [collapsed, collapse] = useState(false);
  const done = webPageSteps(draft), count = steps.filter(([step]) => done[step]).length;
  const Arrow = collapsed ? ChevronSmallUpIcon : ChevronSmallDownIcon;
  return <aside className="webPageSteps">
    <button type="button" className="wc-focus-ring" aria-expanded={!collapsed} onClick={() => collapse(!collapsed)}>
      <Heading variant="heading-sm/semibold">{t("2kCyn/")}</Heading><Arrow size="sm" /></button>
    <progress max={steps.length} value={count} aria-label={t("2kCyn/")} />
    {!collapsed && <><Text variant="body-md/medium" color="text-strong">{t("/SWsH3")}</Text>
      <ul>{steps.map(([step, label]) => <StepRow key={step} done={done[step]}>{t(label)}</StepRow>)}</ul></>}
    <Button size="small" fullWidth disabled={busy || count < steps.length} onClick={publish}>{t("tVK6S9")}</Button>
  </aside>;
}

function Improvements({ draft, sections }: { draft: WebPageDraft; sections: Record<Step, RefObject<HTMLDivElement | null>> }) {
  const reduced = useReducedMotion(), done = webPageSteps(draft);
  if (steps.every(([step]) => done[step])) return null;
  return <aside className="webPageSteps">
    <Heading variant="heading-md/semibold">{t("4R5duO")}</Heading>
    <ul>{steps.map(([step, label]) => <StepRow key={step} done={done[step]}>
      <button type="button" className="guildSafetyLink wc-focus-ring" onClick={() => sections[step].current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" })}>{t(label)}</button>
    </StepRow>)}</ul>
  </aside>;
}

function Published({ slug }: { slug: string }) {
  const ids = useFieldIds(), url = `https://discord.com/servers/${slug}`;
  return <div className="webPageFields">
    <Field ids={ids} label={t("safBZ9")}><TextInput id={ids.controlId} readOnly value={url} trailing={<CopyButton text={url} />} /></Field>
    <Anchor className="button brand sm" href={url}>{t("NI8iGI")}</Anchor>
  </div>;
}

function Intro({ guild, page, navigate }: { guild: Guild; page: WebPage; navigate: ServerEditorProps["navigate"] }) {
  const automatic = page.base.metadata.automatic_pages, discoverable = guild.features.includes(listed);
  const link = (children: ReactNode, key: string, target?: string) => target === "access" ? <button key={key} type="button" className="guildSafetyLink wc-focus-ring"
    onClick={() => navigate("access-discoverable")}>{children}</button> : <Anchor key={key} href={target}>{children}</Anchor>;
  const discordURL = "https://discord.com";
  return <>
    <Heading variant="heading-lg/semibold">{t("kGlQGF")}</Heading>
    <Text variant="body-sm/normal">
      {automatic ? tx(discoverable ? "s9ClDJ" : "ZGu232", { discordURL, onClickAccess: "access", $link: link }) : tx("+ScrMf", { discordURL, $link: link })}{" "}
      {tx("T6WtKw", { learnMoreURL: "4673515000983", $link: helpLink })}
    </Text>
    {automatic && !discoverable && page.checklist && <DiscoveryRequirements guild={guild} data={page.checklist} onSafety={() => navigate("safety")} header={<div>
      <Heading variant="heading-md/semibold">{t("Xz29we")}</Heading>
      <Text variant="body-sm/normal" color="text-subtle">{tx(page.checklist.sufficient ? "9K1YSh" : "5fvKvC", { onClickAccess: "access", $link: link })}</Text>
    </div>} />}
  </>;
}

function useWebPageEditor({ guild, page: loaded, busy: locked, onState }: ServerEditorProps & { page: WebPage }) {
  const [base, setBase] = useState(loaded.base);
  const [draft, setDraft] = useState(base);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<WebPageErrors>({});
  const [failed, setFailed] = useState(false);
  const mounted = useRef(false);
  const dirty = webPageChanged(base, draft);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; onState({ dirty: false, busy: false }); }; }, [onState]);
  useLayoutEffect(() => { onState({ dirty, busy: saving }); }, [onState, dirty, saving]);
  const change = (patch: Partial<WebPageDraft>) => { setFailed(false); setDraft((current) => ({ ...current, ...patch })); };
  async function save(publish?: boolean) {
    if (saving || locked) return;
    setSaving(true);
    setErrors({});
    setFailed(false);
    try {
      const saved = await saveWebPage(guild.id, base, draft, publish);
      if (mounted.current) { setBase(saved); setDraft(saved); }
    } catch (error) {
      if (mounted.current) { setErrors(webPageErrors(error)); setFailed(true); }
    } finally { if (mounted.current) setSaving(false); }
  }
  return { base, draft, errors, failed, dirty, saving, busy: saving || locked, change, save,
    update: (patch: Partial<WebPageMetadata>) => change({ metadata: { ...draft.metadata, ...patch } }), reset: () => { setDraft(base); setErrors({}); setFailed(false); } };
}

function WebPageForm(props: ServerEditorProps & { page: WebPage }) {
  const { guild, navigate } = props;
  const editor = useWebPageEditor(props);
  const { base, draft, errors, busy, change, update, save } = editor;
  const [disabling, setDisabling] = useState(false);
  const cover = useRef<HTMLDivElement>(null), description = useRef<HTMLDivElement>(null), about = useRef<HTMLDivElement>(null), reasons = useRef<HTMLDivElement>(null);
  const page = { ...props.page, base };
  const { automatic_pages: automatic, is_published: published } = base.metadata;
  const form = { guild, page, draft, errors, busy, change, update };
  const aboutHint = automatic ? t("50SeME", { minLength: aboutLimits.min, maxLength: aboutLimits.max }) : t("ozSi8g");
  return <div className="webPage">
    <div className="webPageMain">
      <Intro guild={guild} page={page} navigate={navigate} />
      {published && page.slug && <Published slug={page.slug} />}
      <hr /><Category {...form} />
      <hr /><div ref={cover}><Cover {...form} /></div>
      <hr /><div ref={description}><TextArea label={t("RSfm+i")} description={t("IBi6hz")} placeholder={t("rFa9Ui")} value={draft.description} maxLength={300} disabled={busy}
        onChange={(value) => change({ description: value.replaceAll("\n", "") })} /></div>
      <hr /><div ref={reasons}><Reasons {...form} /></div>
      <hr /><div ref={about}><TextArea label={t("lu+BmJ")} description={aboutHint} placeholder={t("TduTbs")} rows={10} showCharacterCount value={draft.metadata.about ?? ""}
        maxLength={aboutLimits.max} error={errors.about} disabled={busy} onChange={(value) => update({ about: value })} /></div>
      <hr /><SocialLinks {...form} />
      {published && <><hr />{automatic ? <Text variant="body-sm/normal">{tx("vm3i+i", { onClickAccess: "access",
        $link: (children, key) => <button key={key} type="button" className="guildSafetyLink wc-focus-ring" onClick={() => navigate("access")}>{children}</button> })}</Text>
        : <div className="webPageFields"><Text variant="body-md/medium" color="text-strong">{t(refreshed("5yF7e1", "7Rrqdc"))}</Text>
          <Text variant="body-sm/normal" color="text-subtle">{t("eOFvqT")}</Text>
          <Button size="small" variant="danger" disabled={busy} onClick={() => guild.vanity_url_code ? setDisabling(true) : void save(false)}>{t("DCHd/G")}</Button></div>}</>}
      {errors.is_published && <Text role="alert" variant="body-sm/normal" color="text-feedback-critical">{errors.is_published}</Text>}
    </div>
    {automatic ? <Improvements draft={draft} sections={{ cover, description, about, reasons }} />
      : !published && <PublishSteps draft={draft} busy={busy || draft.metadata.social_links.some((link) => link && !platformAt(link))} publish={() => void save(true)} />}
    {(editor.dirty || editor.failed) && <div className="serverEditorNotice">
      {editor.failed ? <Text role="alert" color="text-feedback-critical">{t("iLdiqY")}</Text> : <Text role="status">{t("GP7JLE")}</Text>}
      <Button variant="secondary" disabled={busy} onClick={editor.reset}>{t("Rtib2H")}</Button>
      <Button submitting={editor.saving} disabled={busy || !editor.dirty} onClick={() => void save()}>{t("XYBEaV")}</Button>
    </div>}
    {disabling && <ConfirmModal title={t("5yF7e1")} variant="danger" cancelText={t("ETE/oC")} confirmText={t("R9GHya")} onClose={() => setDisabling(false)}
      onConfirm={() => save(false)}>{t("nmBUv7")}</ConfirmModal>}
  </div>;
}

export default function ServerWebPage(props: ServerEditorProps) {
  const { guild: { id } } = props;
  const [page, setPage] = useState<WebPage | null>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    void loadWebPage(id, () => current).then((value) => { if (current) setPage(value); }, () => { if (current) setPage(null); });
    return () => { current = false; };
  }, [id, attempt]);
  if (page === null) return <div className="guildSettingsFilter"><Text className="guildSettingsName" role="alert" color="text-feedback-critical">{t("4sILBU")}</Text>
    <Button size="small" variant="secondary" onClick={() => { setPage(undefined); setAttempt(attempt + 1); }}>{t("w3ND8L")}</Button></div>;
  return page ? <WebPageForm key={attempt} {...props} page={page} /> : <Spinner type="spinningCircle" />;
}

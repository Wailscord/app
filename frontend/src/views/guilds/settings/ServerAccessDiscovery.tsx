import { useRef, useState } from "react";
import { Button, Checkbox, Heading, Modal, Select, Text, TextArea, TextInput } from "@/components/common";
import type { Guild } from "@/discord/types";
import { t, tx, type MessageKey } from "@/i18n";
import { XSmallIcon } from "@/icons";
import { contentLink } from "@/markdown/links";
import type { DiscoveryEditor, Listing } from "@/stores/actions/serverAccessDiscovery";
import { guildDiscoverySplashURL } from "@/utils/cdn";
import { SelectSetting } from "@/views/settings/ui";
import { GuildCounts } from "../Community";
import { useServerLanguages } from "./serverLanguages";
import { UnreadableImage } from "@/utils/imageType";
import { imageError } from "@/views/menus/imageError";

const tags: Record<number, MessageKey[]> = {
  1: ["GIaXW+", "/L7rG6", "pQ3bLk", "cGIWjd", "bhfaCW", "XFmNp1", "i2qs5h", "X/WT14", "GXGNi3", "Kma1jy"],
  2: ["bt4I06", "kPJLKg", "AIm/r7", "cGIWjd", "ge/d+Y", "6IjJBI", "9o6KiB", "D7iWE8", "7ztK/F", "rD/nte"],
  3: ["XuOAEC", "cGIWjd", "D7iWE8", "pQ3bLk", "pdWHSS", "QiafXT", "vuVkqw", "UoCpFN", "+1/7Z9"],
  4: ["ZtggfH", "XuOAEC", "94j5sB", "cGIWjd", "o4tBN9", "IFIoIy", "LbCJkt", "pdWHSS", "IVKcrB", "eyEy1Y"],
  5: ["b7SNGt", "3QIvxd", "kNNW5o", "N3xsjt", "pHmUCm", "KOKw4a", "QxiuyN", "ID64/X", "i5+2F9", "mJwTU+"],
  6: ["7F8qdf", "XmPLhd", "G/c0Q3", "uQYr4y", "L2nkMg", "iUSTDT", "b7SNGt", "T+brl5", "rAnIoO", "cGIWjd"],
  7: ["PMk3Os", "WzM5YA", "+Epq9l", "y8wELp", "xVrb6z", "F86j2U", "b3cP4x", "3KaQOw", "+1/7Z9", "6dJGyT"],
  8: ["4J2PYL", "splt1M", "MkNq82", "NiqSMj", "+1/7Z9", "xJ4Qzg", "bNBcQ4", "j5IdUH", "+zpNOK"],
  9: ["MR5I+r", "XuOAEC", "UoCpFN", "3EMtxu", "BXJCGj"],
  10: ["rOhu7l", "f1Zj06", "Uh0Fxx", "mFRT9N", "cGIWjd", "jEfJqz", "YkEzAe"],
  11: ["kg/vN2", "1S1Wfl", "eR1cPK", "XPWT7K", "vtJDag", "4te8Ao", "MKokF8", "h1o0//", "h5IW39", "9reexT"],
  12: ["rAnIoO", "f9SRFh", "Z53e3m", "eWY96/", "QxiuyN", "eNZqqK", "put7Hw", "NtauHv", "DZeh+8"],
  13: ["D7iWE8", "cGIWjd", "pQ3bLk", "BXJCGj", "XuOAEC", "vmvBDm", "UoCpFN", "QiafXT"],
  14: ["D7iWE8", "/L7rG6", "cGIWjd", "pQ3bLk", "GIaXW+", "BXJCGj", "vuVkqw", "bhfaCW", "XuOAEC", "i2qs5h"],
  43: ["dl70Jj", "R58PcO", "hDjtaI", "XuOAEC", "/Fgjes", "FM0+HZ", "OGdz4x", "ZtggfH", "QiafXT"],
  49: ["QYvZFr", "C2TrLo", "9AEkCw", "FM0+HZ", "vwjf/8", "Exwe4w", "QiafXT"],
};

interface Props {
  guild: Guild;
  editor: DiscoveryEditor;
  change: (fields: Partial<Listing>) => void;
  required: boolean;
  reading: (busy: boolean) => void;
}

function Options({ editor: { draft, categories }, change, required }: Pick<Props, "editor" | "change" | "required">) {
  const { primary_category_id, category_ids } = draft;
  const category = ({ name, id }: { name: string; id: number }) => ({ label: name, value: String(id) });
  return <section className="serverAccessFields">
    <div><Text tag="h3" variant="body-md/semibold" color="text-strong">{t("5b4VCV")}</Text><Text variant="body-sm/medium" color="text-subtle">{t("MMEJFB")}</Text></div>
    <div><Text variant="body-xs/semibold" color="text-muted">{t("Rv9Anz")}{required && " *"}</Text>
      <Text variant="body-sm/medium" color="text-subtle">{t("CE5Gya")}</Text></div>
    <Select fullWidth aria-label={t("Rv9Anz")} options={categories.filter((c) => c.is_primary || c.id === 13).map(category)}
      value={primary_category_id ? String(primary_category_id) : null} onClear={() => change({ primary_category_id: 0 })}
      onChange={(v) => change({ primary_category_id: Number(v) })} placeholder={t("XqMe3N")} />
    <div><Text variant="body-xs/semibold" color="text-muted">{t("oOPlPA")}</Text>
      <Text variant="body-sm/medium" color="text-subtle">{t("4jnzla")}</Text></div>
    <div className="serverAccessPills">{category_ids.map((id) => <Button variant="secondary" size="tiny" key={id} icon={XSmallIcon} iconPosition="end"
      onClick={() => change({ category_ids: category_ids.filter((c) => c !== id) })}>{categories.find((c) => c.id === id)?.name ?? id}</Button>)}</div>
    {category_ids.length < 5 && <Select fullWidth aria-label={t("oOPlPA")} placeholder={t("XqMe3N")} value={null}
      options={categories.filter((c) => c.id !== 13 && !category_ids.includes(c.id)).map(category)}
      onChange={(v) => change({ category_ids: [...category_ids, Number(v)] })} />}
  </section>;
}

function Keywords({ editor: { draft }, change, required }: Pick<Props, "editor" | "change" | "required">) {
  const [text, setText] = useState("");
  const { keywords } = draft;
  const full = keywords.length >= 10;
  const examples = tags[draft.primary_category_id]?.map((key) => t(key)).filter((tag) => !keywords.includes(tag));
  function add(value: string) {
    const tag = value.trim();
    if (!tag || full || tag.length > 30 || keywords.includes(tag)) return;
    change({ keywords: [...keywords, tag] });
    setText("");
  }
  return <section className="serverAccessFields">
    <TextInput value={text} onChange={setText} maxLength={30} disabled={full} placeholder={!keywords.length ? t("EL4Lhs") : undefined}
      label={t("0PJZXj")} description={t("ztiTDH")} required={required} onBlur={() => add(text)} onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.key !== "Enter" && event.key !== ",") return;
        event.preventDefault();
        add(text);
      }} />
    <div className="serverAccessPills">{keywords.map((tag) => <Button key={tag} size="tiny" variant="secondary" icon={XSmallIcon} iconPosition="end"
      onClick={() => change({ keywords: keywords.filter((k) => k !== tag) })}>{tag}</Button>)}</div>
    {!!examples?.length && <><Text variant="body-xs/semibold" color="text-muted">{t("sF28Ou")}</Text>
      <div className="serverAccessPills" title={full ? t("Xx7XeB") : undefined}>{examples.map((tag) =>
        <Button key={tag} size="tiny" variant="secondary" disabled={full} onClick={() => add(tag)}>{tag}</Button>)}</div></>}
  </section>;
}

export async function discoveryCover(file: File) {
  if (!file.size || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error(t("azO1Pe"));
  if (file.size > 10 * 1024 * 1024) throw new Error(t("KNp9Md"));
  const image = await createImageBitmap(file).catch((cause: unknown) => { throw new UnreadableImage({ cause }); });
  try {
    const width = Math.min(image.width, image.height * 16 / 9), height = width * 9 / 16;
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(1920, width);
    canvas.height = canvas.width * 9 / 16;
    const context = canvas.getContext("2d");
    if (!context || !canvas.width || !canvas.height) throw new Error(t("azO1Pe"));
    context.drawImage(image, (image.width - width) / 2, (image.height - height) / 2, width, height, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.94);
  } finally { image.close(); }
}

function ListingProfile({ guild, editor: { draft }, change, required, reading }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const cover = draft.discovery_splash?.startsWith("data:image/") ? draft.discovery_splash : guildDiscoverySplashURL({ id: guild.id, discovery_splash: draft.discovery_splash }, 640);
  async function upload(file: File) {
    reading(true);
    setError("");
    try {
      const discovery_splash = await discoveryCover(file);
      if (input.current) change({ discovery_splash });
    } catch (reason) {
      setError(imageError(reason));
    } finally { reading(false); }
  }
  return <section className="serverAccessColumns">
    <div className="serverAccessFields">
      <div><Text tag="h3" variant="body-md/semibold" color="text-strong">{t("LYju5J")}</Text><Text variant="body-sm/medium" color="text-subtle">{t("53LhI6")}</Text></div>
      <div><Text variant="body-xs/semibold" color="text-muted">{t("JaecVH")}</Text><Text variant="body-sm/medium" color="text-subtle">{t("VJMq8R")}</Text></div>
      <div className="serverAccessPills"><input type="file" hidden ref={input} accept="image/jpeg,image/png,image/webp" onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = "";
        if (file) void upload(file);
      }} />
        <Button variant="secondary" size="small" onClick={() => input.current?.click()}>{t("3UB9ad")}</Button>
        {cover && <Button variant="critical-secondary" size="small" onClick={() => change({ discovery_splash: null })}>{t("N86XcP")}</Button>}
      </div>
      {error && <Text color="text-feedback-critical" role="alert">{error}</Text>}
      <TextArea label={t("1Ts7QP")} description={t("6Y9q8d")} placeholder={t("Nvfowl")} required={required} maxLength={300} showCharacterCount
        value={draft.description} onChange={(description) => change({ description })} />
    </div>
    <div className="serverAccessListing">
      {cover && <img alt="" src={cover} />}<Heading variant="heading-md/semibold">{guild.name}</Heading>
      <Text variant="body-sm/normal">{draft.description}</Text><GuildCounts guild={guild} />
    </div>
  </section>;
}

export function AccessDiscovery(props: Props) {
  const options = useServerLanguages();
  const { editor: { draft }, change } = props;
  const emoji = draft.emoji_discoverability_enabled;
  return <>
    <ListingProfile {...props} />
    <Options {...props} />
    <Keywords {...props} />
    <section className="serverAccessFields"><Text tag="h3" variant="body-md/semibold" color="text-strong">{t("DhJ8ur")}</Text>
      <Text variant="body-sm/medium" color="text-subtle">{t("/RSSlV")}</Text>
      <Button size="small" variant={emoji ? "secondary" : "success"} onClick={() => change({ emoji_discoverability_enabled: !emoji })}>
        {t(emoji ? "XnrNLi" : "bHbZLP")}</Button></section>
    <SelectSetting title={t("pO60fy")} subtitle={t("SF/GRh")} value={draft.preferred_locale} options={options}
      onChange={(preferred_locale) => change({ preferred_locale })} />
  </>;
}

const guidelines = [["jIi9gq", "4uUAXh"], ["iwnCh+", "UKFzEY"], ["cZwlWn", "u0Go2s"]] as const;
export function DiscoveryConsent({ close, confirm }: { close: () => void; confirm: () => void }) {
  const [accepted, setAccepted] = useState([false, false, false]);
  return <Modal title={t("Q8OFN+")} onClose={close} subtitle={tx("JLUVfo", {
    onCommunityGuidelinesClick: "https://support.discord.com/hc/articles/360035969312",
    onDiscoveryGuidelinesClick: "https://support.discord.com/hc/articles/4409308485271",
    $link: (children, key, href) => <a key={key} {...contentLink(href)}>{children}</a>,
  })} footer={<><Button variant="secondary" onClick={close}>{t("ETE/oC")}</Button>
    <Button disabled={!accepted.every(Boolean)} onClick={confirm}>{t("qjtt/p")}</Button></>}>
    <div className="serverAccessFields">{guidelines.map(([key, description], i) => <Checkbox key={key} checked={accepted[i]} description={t(description)}
      onChange={(value) => setAccepted(accepted.with(i, value))}>{t(key)}</Checkbox>)}</div>
  </Modal>;
}

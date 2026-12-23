import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Button, ConfirmModal, Field, Modal, RadioGroup, Text, TextInput, useFieldIds, type RadioOption } from "@/components/common";
import { ChannelType, type Channel } from "@/discord/types";
import { showToast } from "@/extensions/registry";
import { t, tx } from "@/i18n";
import { getChannel, getUser, isListedConversation, isPrivateChannel, isThread } from "@/stores";
import { createFavoriteCategory, removeFavorite, renameFavorite, saveFavoriteThreads } from "@/stores/actions/favorites";
import { openPrivateChannel } from "@/stores/actions/misc";
import { refreshed } from "@/stores/copyRefresh";
import { autoAddThreads, canSeeFavorite, getFavorites, PRUNE_DAYS, pruneDays, pruneScope, prunesThreads, useFavorites, type AutoAddThreads, type PruneScope } from "@/stores/favorites";
import { privateChannelName } from "@/utils/names";
import { useDestinations } from "@/views/chat/message/ForwardMessage";
import { ForwardPicker } from "@/views/chat/message/ForwardPicker";
import type { Destination } from "@/views/chat/message/forwarding";
import { openModal } from "@/views/menus/shared";
import { addToFavorites, saveFavorite, showFavoriteLimit } from "./actions";
import "@/views/chat/message/forwardMessage.css";
import "./favorites.css";

const MAX_PICKED = 20;
const pickerNotices = { added: "mvPjcC", removed: "SgkNaU" } as const;

function canFavorite(channel: Channel) {
  if (isPrivateChannel(channel)) return isListedConversation(channel);
  if (channel.type === ChannelType.GUILD_CATEGORY || channel.type === ChannelType.GUILD_DIRECTORY || channel.type === ChannelType.GUILD_SPACE) return false;
  return canSeeFavorite(channel) && (!isThread(channel) || channel.member != null);
}

export function useFavoriteDestinations(): Destination[] {
  const destinations = useDestinations(null, false, canFavorite);
  const favorites = useFavorites();
  return useMemo(() => destinations.filter(({ id }) => !favorites[id]), [destinations, favorites]);
}

export async function destinationChannel({ id, channel }: Destination): Promise<string | undefined> {
  return channel ? channel.id : openPrivateChannel(id, false).catch(() => undefined);
}

function FavoritePicker({ parentId, onClose }: { parentId: string | null; onClose: () => void }) {
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const destinations = useFavoriteDestinations();
  const selected = ids.flatMap((id) => destinations.find((row) => row.id === id) ?? []);
  async function add() {
    setBusy(true);
    const channels = (await Promise.all(selected.map(destinationChannel))).filter((id) => id != null);
    if (!channels.length) {
      showToast(t(refreshed("R0RpRX", "cS8bw3")), { kind: "error" });
      setBusy(false);
      return;
    }
    addToFavorites(channels, { parentId });
    onClose();
  }
  return <Modal title={t("Rp35U1")} onClose={onClose} className="forwardMessageModal fav_picker" footer={
    <Button fullWidth disabled={!selected.length} submitting={busy} onClick={() => void add()}>
      {selected.length > 1 ? t("LbCa8x", { count: selected.length }) : t("xKXcSu")}
    </Button>}>
    <div inert={busy}><ForwardPicker destinations={destinations} selected={selected} onChange={setIds} max={MAX_PICKED} empty={t("kQL9be")} notices={pickerNotices} /></div>
  </Modal>;
}

export function openFavoritePicker(parentId: string | null = null) {
  openModal((close) => <FavoritePicker parentId={parentId} onClose={close} />);
}

function NameModal({ title, label, initial = "", placeholder, required, note, onSave, onClose }: {
  title: string; label: string; initial?: string; placeholder?: string; required?: boolean; note?: ReactNode; onSave(name: string): void; onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  function submit(event: FormEvent) {
    event.preventDefault();
    if (required && !name.trim()) return;
    onSave(name);
    onClose();
  }
  return <Modal size="small" title={title} onClose={onClose} footer={<>
    <Button variant="secondary" onClick={onClose}>{t("ETE/oC")}</Button>
    <Button type="submit" form="favorite-name" disabled={required && !name.trim()}>{title}</Button>
  </>}>
    <form id="favorite-name" onSubmit={submit} className="fav_form">
      <TextInput label={label} value={name} onChange={setName} placeholder={placeholder} maxLength={100} autoFocus />
      {note && <Text variant="body-sm/normal">{note}</Text>}
    </form>
  </Modal>;
}

export function openFavoriteCategory() {
  openModal((close) => <NameModal title={t("ISN+NM")} label={t("OCAkGP")} placeholder={t("eTVbtx")} required onClose={close}
    onSave={(name) => saveFavorite(createFavoriteCategory(name).then((reached) => { if (reached) showFavoriteLimit(reached); }))} />);
}

function originalName(id: string) {
  const channel = getChannel(id);
  if (!channel) return "";
  return isPrivateChannel(channel) ? privateChannelName(channel, (channel.recipients ?? []).map((user) => getUser(user.id) ?? user)) : channel.name ?? "";
}

export function openFavoriteName(id: string) {
  const favorite = getFavorites()[id];
  if (!favorite) return;
  openModal((close) => <NameModal title={t(favorite.category ? "xXYKiP" : "dilOF6")} label={t(favorite.category ? "OCAkGP" : "621LJD")}
    initial={favorite.nickname ?? ""} placeholder={favorite.nickname ?? originalName(id)} note={t("2vyz+N")} onClose={close}
    onSave={(name) => saveFavorite(renameFavorite(id, name))} />);
}

export function confirmRemoveCategory(id: string) {
  const channelName = getFavorites()[id]?.nickname ?? "";
  openModal((close) => <ConfirmModal title={t("4VpUw8")} subtitle={tx("GuhMa5", { channelName })} confirmText={t("xOscRh")} cancelText={t("ETE/oC")}
    variant="danger" onClose={close} onConfirm={() => saveFavorite(removeFavorite(id))} />);
}

function Choice<V extends string>({ label, description, value, options, disabled, onChange }: {
  label: string; description?: string; value: V; options: RadioOption<V>[]; disabled: boolean; onChange(value: V): void;
}) {
  const ids = useFieldIds();
  return <Field ids={ids} label={label} description={description} disabled={disabled}>
    <RadioGroup options={options} value={value} onChange={onChange} disabled={disabled} aria-label={label} />
  </Field>;
}

function ThreadSettings({ onClose }: { onClose: () => void }) {
  const [initial] = useState(() => ({ mode: autoAddThreads(), timing: prunesThreads() ? String(pruneDays()) : "never", scope: pruneScope() }));
  const [mode, setMode] = useState<AutoAddThreads>(initial.mode);
  const [timing, setTiming] = useState(initial.timing);
  const [scope, setScope] = useState<PruneScope>(initial.scope);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const prune = timing !== "never";
  const changed = mode !== initial.mode || timing !== initial.timing || prune && scope !== initial.scope;
  async function save() {
    setBusy(true);
    setFailed(false);
    try {
      const reached = await saveFavoriteThreads(mode, prune, Number(prune ? timing : 0), scope);
      onClose();
      if (reached) showFavoriteLimit(reached);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }
  return <Modal title={t("hklnjs")} onClose={onClose} footer={<>
    <Button variant="secondary" disabled={busy} onClick={onClose}>{t("ETE/oC")}</Button>
    <Button disabled={!changed} submitting={busy} onClick={() => void save()}>{t("R3BPH+")}</Button>
  </>}>
    <div className="fav_form">
      <Choice<AutoAddThreads> label={t("IY55rr")} value={mode} onChange={setMode} disabled={busy} options={[
        { value: "per-guild", label: t("z6aUMH"), description: t("5pZtcn") },
        { value: "own-category", label: t("MOBbbf"), description: t("4wUEWy") },
        { value: "never", label: t("uJRN0+") },
      ]} />
      <div className="fav_rule" />
      <Choice label={t("THUVKS")} description={t("89dcNP")} value={timing} onChange={setTiming} disabled={busy} options={[
        ...PRUNE_DAYS.map((days) => ({ value: String(days), label: days ? t("ankeKO", { days }) : t("EIVQqq") })),
        { value: "never", label: t("LxrV05") },
      ]} />
      <Choice<PruneScope> label={t("YFhloA")} value={scope} onChange={setScope} disabled={busy || !prune} options={[
        { value: "auto-added", label: t("fDT7MF") }, { value: "all", label: t("gOUr+P") },
      ]} />
      {failed && <Text variant="body-sm/normal" color="text-feedback-critical" role="alert">{t("toOYQw")}</Text>}
    </div>
  </Modal>;
}

export function openFavoriteThreads() {
  openModal((close) => <ThreadSettings onClose={close} />);
}

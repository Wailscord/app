import { useEffect, useRef, useState } from "react";
import { Button, Modal, Spinner, Text, Tooltip } from "@/components/common";
import { useReducedMotion } from "@/components/common/useReducedMotion";
import { t } from "@/i18n";
import { CircleErrorIcon, TrashIcon, UserCircleIcon } from "@/icons";
import { proxied } from "@/platform/native";
import {
  archivedAvatarURL, currentAvatar, deleteRecentAvatar, loadRecentAvatars, RECENT_AVATAR_LIMIT, useRecentAvatars, type RecentAvatar,
} from "@/stores/recentAvatars";
import { useUserStore } from "@/stores/user";
import { cdnSize, isAnimatedHash } from "@/utils/cdn";
import "./recentAvatars.css";

interface Props {
  disabled: boolean;
  onSelect(avatar: RecentAvatar): void;
}

function AvatarImage({ userId, avatar, motion, select, disabled, label }: {
  userId: string; avatar: RecentAvatar; motion: boolean; select?: () => void; disabled?: boolean; label: string;
}) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [failed, setFailed] = useState<"gif" | "png">();
  const animate = motion && !disabled && !failed && isAnimatedHash(avatar.storageHash) && (hover || focus);
  const size = cdnSize((select ? 56 : 120) * (globalThis.devicePixelRatio ?? 1));
  const src = proxied(archivedAvatarURL(userId, avatar, size, animate));
  const image = failed === "png" ? <CircleErrorIcon aria-label={t("sAfT1K")} /> :
    <img key={src} src={src} alt={select ? "" : label} draggable={false} onError={() => setFailed(animate ? "gif" : "png")} />;
  const events = { onMouseEnter: () => setHover(true), onMouseLeave: () => setHover(false) };
  return select ? <button type="button" className="recentAvatarButton wc-focus-ring" disabled={disabled} aria-label={label}
    aria-description={failed === "png" ? t("sAfT1K") : undefined} onClick={select} {...events}
    onFocus={(event) => setFocus(event.currentTarget.matches(":focus-visible"))} onBlur={() => setFocus(false)}>
    {image}
  </button> : <div className="recentAvatarPreview" {...events}>{image}</div>;
}

function RemovalConfirmation({ avatar, userId, motion, disabled, onRemove, onClose }: {
  avatar: RecentAvatar; userId: string; motion: boolean; disabled: boolean; onRemove(): void; onClose(): void;
}) {
  const submitting = useRecentAvatars((s) => s.deleting === avatar);
  if (!submitting && !currentAvatar(avatar)) return null;
  return <Modal className="recentAvatarConfirm" title={t("rfaLTH")} subtitle={t("EKmxKc")} size="small"
    onClosing={() => { if (submitting) return false; }} onClose={onClose} footer={<>
      <Button variant="secondary" disabled={submitting} onClick={onClose}>{t("ETE/oC")}</Button>
      <Button variant="danger" disabled={disabled} submitting={submitting} onClick={onRemove}>{t("Lh0uyy")}</Button>
    </>}>
    <AvatarImage userId={userId} avatar={avatar} motion={motion} label={avatar.description || t("lqaIxI")} />
    <Text variant="body-sm/medium" color="text-feedback-positive">{t("2Ld8DM")}</Text>
    <Text variant="body-xs/normal" color="text-subtle">{t("Oe0xqt")}</Text>
  </Modal>;
}

function RemovalFailed({ close }: { close(): void }) {
  return <Modal title={t("iufib1")} subtitle={t("/ZNT+0")} size="small" onClose={close} footer={<Button onClick={close}>{t("BddRzS")}</Button>} />;
}

export function RecentAvatars({ disabled, onSelect }: Props) {
  const userId = useUserStore((s) => s.currentUserId);
  const auth = useUserStore((s) => s.authSession);
  const [opened] = useState(auth);
  const { avatars, status, deleting } = useRecentAvatars();
  const [confirm, setConfirm] = useState<RecentAvatar>();
  const [notice, setNotice] = useState<"removed" | "failed">();
  const slots = useRef<HTMLDivElement>(null);
  const motion = !useReducedMotion();
  const idle = status === "idle";
  const active = !!auth && auth === opened && !!userId;
  const firstOpen = useRef(true);
  useEffect(() => {
    if (!active || !firstOpen.current && !idle) return;
    firstOpen.current = false;
    void loadRecentAvatars();
  }, [active, idle]);

  const remaining = RECENT_AVATAR_LIMIT - avatars.length;
  const busy = disabled || !!deleting;
  const loading = idle || status === "loading";

  async function remove(avatar: RecentAvatar) {
    if (busy || !currentAvatar(avatar)) return;
    const index = avatars.findIndex((entry) => entry.id === avatar.id);
    const buttons = slots.current?.querySelectorAll<HTMLButtonElement>(".recentAvatarButton");
    const next = buttons?.[index + 1] ?? buttons?.[index - 1] ?? slots.current?.querySelector<HTMLElement>(".recentAvatarEmpty");
    const opener = slots.current?.querySelectorAll<HTMLButtonElement>(".recentAvatarRemove")[index];
    setNotice(undefined);
    const removed = await deleteRecentAvatar(avatar);
    if (!removed && !currentAvatar(avatar)) return;
    setConfirm(undefined);
    setNotice(removed ? "removed" : "failed");
    requestAnimationFrame(() => (removed ? next : opener)?.focus());
  }

  if (!active) return null;
  return <section className="recentAvatars" aria-label={t("Bnq9zK")}>
    <div className="recentAvatarsHeader">
      <Text tag="h3" variant="body-md/medium" color="text-strong">{t("Bnq9zK")}</Text>
      <Text variant="body-sm/normal" color="text-muted">{t("+CyJu3", { recentAvatarsLimit: RECENT_AVATAR_LIMIT })}</Text>
    </div>
    {loading ? <div role="status" className="recentAvatarsLoading"><Spinner aria-label={t("pfChQr")} /></div> :
      status === "error" ? <div className="recentAvatarsError">
        <div className="recentAvatarNotice" role="alert"><CircleErrorIcon size="xs" color="var(--text-feedback-critical)" />
          <Text variant="body-xs/normal" color="text-feedback-critical">{t("+gWbn7")}</Text></div>
        <Button size="small" variant="secondary" disabled={busy} onClick={() => void loadRecentAvatars()}>{t("w3ND8L")}</Button>
      </div> : <div className="recentAvatarSlots" ref={slots} aria-busy={!!deleting}>
        {avatars.length > 0 && <ul aria-label={t("lsU63N")} className="recentAvatarList">
          {avatars.map((avatar, index) => {
            const description = avatar.description === null ? avatar.storageHash.slice(0, 6).toUpperCase() : avatar.description || t("lqaIxI");
            const values = { description, orderNumber: index + 1 };
            return <li key={`${avatar.id}:${avatar.storageHash}`}>
              <AvatarImage userId={userId} avatar={avatar} motion={motion} disabled={busy} label={t("tmJ75y", values)} select={() => {
                if (currentAvatar(avatar)) onSelect(avatar);
              }} />
              <Tooltip text={t("N86XcP")} labelChild={false}>
                <button type="button" className="recentAvatarRemove wc-focus-ring" aria-label={t("pBzwhc", values)} disabled={busy}
                  onClick={(event) => {
                    if (event.shiftKey) void remove(avatar);
                    else setConfirm(avatar);
                  }}>
                  {deleting === avatar ? <Spinner type="pulsingEllipsis" aria-label={t("pfChQr")} /> : <TrashIcon size="xs" />}
                </button>
              </Tooltip>
            </li>;
          })}
        </ul>}
        {remaining > 0 && <div tabIndex={-1} className="recentAvatarEmpty wc-focus-ring">
          <span className="hiddenVisually">{!avatars.length && `${t("x0DsRS")} `}{t("8W2HO3", { numberOfEmptyAvatarSlots: remaining })}</span>
          {Array.from({ length: remaining }, (_, i) => <UserCircleIcon key={i} size="custom" width={56} height={56} />)}
        </div>}
      </div>}
    <div role="status" className="hiddenVisually">{notice === "removed" && t("YJPieI")}</div>
    {notice === "failed" && <RemovalFailed close={() => setNotice(undefined)} />}
    {confirm && <RemovalConfirmation avatar={confirm} userId={userId} disabled={busy} motion={motion}
      onRemove={() => void remove(confirm)} onClose={() => setConfirm(undefined)} />}
  </section>;
}

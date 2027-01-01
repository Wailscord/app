import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Avatar, Button, ContextMenu, Modal, Popout, Text } from "@/components/common";
import { TextButton } from "@/components/common/TextButton";
import { showToast } from "@/extensions/registry";
import { t } from "@/i18n";
import { ArrowsUpDownIcon, CheckmarkSmallBoldIcon } from "@/icons";
import { currentGroup, GROUP_LEAVE_LIMIT, groupLeaveFailure, reviewInactiveGroups, type InactiveGroup } from "@/stores/actions/inactiveGroups";
import { useChannelStore } from "@/stores/channel";
import { useReadStateStore } from "@/stores/readState";
import { channelIconURL } from "@/utils";
import { groupDMName } from "@/views/menus/groupDM";
import { ModalList } from "@/views/menus/ModalList";
import { dmRecipientIds } from "./dmRecipients";
import "./inactiveGroups.css";

interface Selection {
  rows: InactiveGroup[];
  selected: ReadonlySet<string>;
  busy: boolean;
  toggle(row: InactiveGroup): void;
}

const rowHeight = 48;
const overscan = 4;

function GroupList({ rows, selected, busy, toggle }: Selection) {
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const [offset, setOffset] = useState(0);
  const [focus, setFocus] = useState(0);
  const start = Math.max(0, Math.min(offset, rows.length - 10) - overscan);
  const end = Math.min(rows.length, start + 11 + 2 * overscan);
  const active = Math.min(focus, rows.length - 1);
  const full = selected.size >= GROUP_LEAVE_LIMIT;
  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (busy || event.nativeEvent.isComposing) return;
    const node = event.currentTarget;
    let next = active;
    switch (event.key) {
      case "Home": next = 0; break;
      case "End": next = rows.length - 1; break;
      case "ArrowUp": next = Math.max(0, active - 1); break;
      case "ArrowDown": next = Math.min(rows.length - 1, active + 1); break;
      case "Enter": case " ":
        event.preventDefault();
        if (!event.repeat && active >= start && active < end) toggle(rows[active]);
        return;
      default: return;
    }
    event.preventDefault();
    setFocus(next);
    const top = next * rowHeight;
    if (top < node.scrollTop) node.scrollTop = top;
    else if (top + rowHeight > node.scrollTop + node.clientHeight) node.scrollTop = top + rowHeight - node.clientHeight;
    setOffset(Math.floor(node.scrollTop / rowHeight));
  }
  return <ModalList ref={list} className="groupCleanup-list" role="listbox" aria-label={t("YUU0RF")} tabIndex={0}
    aria-multiselectable aria-activedescendant={active >= start && active < end ? `${id}-${active}` : undefined}
    onKeyDown={keyDown} onScroll={event => setOffset(Math.floor(event.currentTarget.scrollTop / rowHeight))}>
    <div style={{ height: rows.length * rowHeight, paddingTop: start * rowHeight, boxSizing: "border-box" }}>
      {rows.slice(start, end).map((row, i) => {
        const { channel } = row, index = start + i;
        const checked = selected.has(channel.id), disabled = busy || full && !checked;
        return <div id={`${id}-${index}`} key={channel.id} role="option" aria-selected={checked} aria-disabled={disabled}
          aria-posinset={index + 1} aria-setsize={rows.length} className="groupCleanup-row" data-active={index === active}
          onClick={() => {
            if (disabled) return;
            list.current?.focus({ preventScroll: true });
            setFocus(index);
            toggle(row);
          }}>
          <Avatar aria-hidden size={32} src={channelIconURL(channel, 64)} />
          <div className="groupCleanup-label">
            <Text variant="body-md/medium" lineClamp={1}>{groupDMName(channel)}</Text>
            <Text variant="body-sm/normal" color="text-muted">{t("ABMKx3", { members: dmRecipientIds(channel).size + 1 })}</Text>
          </div>
          <span className="groupCleanup-check" aria-hidden>{checked && <CheckmarkSmallBoldIcon size="xs" />}</span>
        </div>;
      })}
    </div>
  </ModalList>;
}

function firstBatch(rows: InactiveGroup[]) {
  return new Set(rows.slice(0, GROUP_LEAVE_LIMIT).map(row => row.channel.id));
}

export function InactiveGroupsModal({ onClose }: { onClose(): void }) {
  const mounted = useRef(true);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [review] = useState(() => reviewInactiveGroups(() => mounted.current));
  const [newest, setNewest] = useState(false);
  const [selection, select] = useState(() => firstBatch(review.candidates));
  const [notice, announce] = useState("");
  const [busy, setBusy] = useState(false);
  const version = useChannelStore(state => state.privateVersion);
  const messageVersion = useReadStateStore(state => state.v);
  const rows = useMemo(() => {
    const visible = review.candidates.filter(currentGroup);
    return newest ? visible.reverse() : visible;
  }, [review, version, messageVersion, newest]);
  const selected = useMemo(() => {
    if (rows.length === review.candidates.length) return selection;
    const valid = new Set<string>();
    for (const { channel } of rows) if (selection.has(channel.id)) valid.add(channel.id);
    return valid;
  }, [rows, selection, review]);
  const count = selected.size;
  const all = count === Math.min(GROUP_LEAVE_LIMIT, rows.length);
  const label = count ? t("SakG2D", { count }) : t("YBjUwi");
  function toggle({ channel }: InactiveGroup) {
    const add = !selected.has(channel.id);
    if (busy || add && count >= GROUP_LEAVE_LIMIT) return;
    const next = new Set(selected);
    if (add) next.add(channel.id); else next.delete(channel.id);
    select(next);
    announce(t(add ? "SsUZo/" : "x03WqE", { name: groupDMName(channel), count: next.size }));
  }
  function toggleAll() {
    const next = all ? new Set<string>() : firstBatch(rows);
    select(next);
    announce(all ? t("hhQnsH") : t("GpUOWb", { count: next.size }));
  }
  async function leave() {
    if (busy || !count) return;
    setBusy(true);
    try {
      await review.leave(selected);
    } catch (error) {
      if (!mounted.current) return;
      setBusy(false);
      showToast(groupLeaveFailure(error), { kind: "error" });
      return;
    }
    if (!mounted.current) return;
    showToast(t("b2r81u", { count }), { kind: "success" });
    onClose();
  }
  return <Modal title={t("FrCK4r")} subtitle={t("2Cgdhl")} className={rows.length ? "groupCleanup listModal" : "groupCleanup"} onClose={onClose} dismissable={!busy}
    onClosing={() => { mounted.current = false; }} footer={!rows.length && !busy
      ? <Button variant="secondary" onClick={onClose}>{t("ETE/oC")}</Button>
      : <Button variant="danger" disabled={!count} submitting={busy} onClick={() => void leave()}>{label}</Button>}>
    {rows.length ? <>
      <div className="groupCleanup-controls modalListControls">
        <Popout position="bottom" align="left" renderPopout={({ closePopout }) => <ContextMenu inline onClose={closePopout}
          aria-label={t("yySzqH")} items={[
            { type: "radio", id: "newest", label: t("VHmOpK"), checked: newest, action: () => setNewest(true) },
            { type: "radio", id: "oldest", label: t("NLTGck"), checked: !newest, action: () => setNewest(false) },
          ]} />}>
          <button type="button" className="groupCleanup-sort" aria-haspopup="menu" aria-label={t("yySzqH")} disabled={busy}>
            <Text tag="span" variant="body-sm/medium" color="currentColor">{t("FLgBG/")}</Text><ArrowsUpDownIcon size="xxs" color="currentColor" />
          </button>
        </Popout>
        <TextButton textVariant="body-sm/medium" disabled={busy} onClick={toggleAll}>
          {all ? t("jxi9GF") : rows.length <= GROUP_LEAVE_LIMIT ? t("mKxGpP") : t("9oRyjg", { count: GROUP_LEAVE_LIMIT })}
        </TextButton>
      </div>
      <GroupList key={String(newest)} rows={rows} selected={selected} toggle={toggle} busy={busy} />
    </> : <div className="groupCleanup-empty">
      <Text variant="body-md/medium">{t("s8TEkh")}</Text>
      <Text variant="body-sm/medium" color="text-muted">{t("Y//IPC")}</Text>
    </div>}
    <div role="status" className="hiddenVisually">{notice}</div>
  </Modal>;
}

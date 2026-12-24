import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AnchoredLayer, Avatar, Button, ContextMenu, Heading, MenuItem, MenuSeparator, Modal, Popout, Spinner, Text } from "@/components/common";
import type { SlotProps } from "@/extensions/api";
import { ACCOUNT_LIMIT } from "@/extensions/clientOptions";
import { applyHooks } from "@/extensions/hooks";
import { showToast } from "@/extensions/registry";
import { Slot } from "@/extensions/Slot";
import { t } from "@/i18n";
import { ChevronSmallRightIcon, CircleCheckIcon, CircleErrorIcon, MoreHorizontalIcon, UserCircleIcon } from "@/icons";
import { AppService, errorText } from "@/platform/native";
import type { SavedAccount } from "@/platform/types";
import { forgetChannelTabs } from "@/router/channelTabs";
import { forgetLastRoute } from "@/router/lastRoute";
import { forgetFrequentGifs } from "@/views/expression/frequentGifs";
import { AddAccountModal } from "@/screens/Login";
import { useCurrentUser } from "@/stores";
import { userAvatarURL, userTag } from "@/utils";
import { openModal } from "@/views/menus/shared";
import { pendingWarning } from "@/views/settings/runtime";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import "./accounts.css";

function needsUpdateGate(currentId: string) {
  if (!currentId || !pendingWarning()) return false;
  window.location.reload();
  return true;
}

function useSavedAccounts() {
  const [accounts, setAccounts] = useState<SavedAccount[] | null>(null);
  const [error, setError] = useState("");
  const [request, setRequest] = useState(0);
  useEffect(() => {
    let cancelled = false;
    AppService.savedAccounts().then(
      (users) => { if (!cancelled) setAccounts(users); },
      (err) => { if (!cancelled) setError(errorText(err)); },
    );
    return () => { cancelled = true; };
  }, [request]);
  function refresh() {
    setError("");
    setAccounts(null);
    setRequest((n) => n + 1);
  }
  return { accounts, setAccounts, error, refresh };
}

function AccountName({ account }: { account: SavedAccount }) {
  return <div className="accounts-name" title={userTag(account)}>
    <span>{account.username}</span>
    {account.discriminator && account.discriminator !== "0" && <span className="accounts-discriminator">#{account.discriminator}</span>}
  </div>;
}

function SwitchMenu({ currentId, manage, close, dismiss }: { currentId: string; manage: () => void; close: () => void; dismiss: () => void }) {
  const { accounts, error, refresh } = useSavedAccounts();
  function select(account: SavedAccount) {
    if (account.invalid) return manage();
    dismiss();
    if (account.id === currentId || needsUpdateGate(currentId)) return;
    AppService.switchAccount(currentId, account.id).catch(() => showToast(t("pqvKWA"), { kind: "error" }));
  }
  return <ContextMenu inline variant="fixed" aria-label={t("wFhVqL")} onClose={close}>
    {error ? <MenuItem id="retry" label={t("w3ND8L")} subtext={<span role="alert">{error}</span>} keepOpen action={refresh} />
      : accounts == null ? <MenuItem id="loading" disabled label={<Spinner aria-label={t("pfChQr")} />} />
      : accounts.map((account) => <MenuItem key={account.id} id={account.id} action={() => select(account)} label={
        <div className="accounts-menuUser">
          <Avatar size={24} src={userAvatarURL(account, false, 40)} />
          <AccountName account={account} />
          {account.id === currentId && <CircleCheckIcon size="sm" color="var(--background-brand)" secondaryColor="white" aria-label={t("seV8yt")} />}
          {account.invalid && <CircleErrorIcon size="xs" color="var(--icon-feedback-critical)" secondaryColor="white" aria-label={t("tYX2ps")} />}
        </div>
      } />)}
    <MenuSeparator />
    <MenuItem id="manage-accounts" label={t("WbFpq4")} action={manage} />
  </ContextMenu>;
}

export function AccountSwitchButton({ onClose }: { onClose: () => void }) {
  const user = useCurrentUser();
  const hidden = useStreamerMode(hidePersonalInformation);
  const target = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  if (!user || hidden) return null;
  const currentId = user.id;
  function manage() {
    onClose();
    openModal((close) => <AccountManager currentId={currentId} onClose={close} />);
  }
  return <li className="acp-item"><div className="acp-row accounts-switch" ref={target} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
    onKeyDown={(e) => {
      if (e.key === (document.dir === "rtl" ? "ArrowLeft" : "ArrowRight") || (!open && e.key === "ArrowDown")) {
        e.preventDefault();
        setOpen(true);
      } else if (open && e.key === (document.dir === "rtl" ? "ArrowRight" : "ArrowLeft")) {
        e.preventDefault();
        setOpen(false);
      }
    }}>
    <button type="button" className="acp-action wc-focus-ring" onClick={manage}>
      <span className="acp-icon"><UserCircleIcon size="xs" /></span><span className="acp-label">{t("oMNyYN")}</span>
    </button>
    <button type="button" className="acp-more wc-focus-ring" aria-haspopup="menu" aria-label={t("PdRCRg")} aria-expanded={open} onClick={() => setOpen(true)}><ChevronSmallRightIcon size="xs" /></button>
    {open && <AnchoredLayer position="right" target={target} spacing={0} className="menuLayer" clampHeight>
      {() => <SwitchMenu currentId={currentId} manage={manage} close={() => setOpen(false)} dismiss={onClose} />}
    </AnchoredLayer>}
  </div></li>;
}

function useTokenLogin(currentId: string) {
  const opened = useRef<AbortController>(null);
  useEffect(() => {
    const controller = opened.current = new AbortController();
    return () => controller.abort();
  }, [currentId]);
  const logIn = useCallback<SlotProps["accounts.actions"]["logIn"]>(async (token, stop) => {
    const signal = AbortSignal.any([opened.current?.signal ?? AbortSignal.abort(), ...stop ? [stop] : []]);
    signal.throwIfAborted();
    if (needsUpdateGate(currentId)) throw new Error("Review the Discord update first.");
    const prompt = await AppService.beginAddAccount(currentId);
    const cancel = () => { void AppService.cancelAddAccount(prompt).catch((err: unknown) => console.error("[accounts] cancel token login", err)); };
    signal.addEventListener("abort", cancel, { once: true });
    try {
      if (signal.aborted) cancel();
      signal.throwIfAborted();
      const { done, error } = await AppService.loginWithToken(token, prompt);
      if (!done) throw new Error(error);
    } catch (err) {
      cancel();
      throw err;
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  }, [currentId]);
  return { logIn, stop: () => opened.current?.abort() };
}

function Switcher({ currentId, onClose, addButton, children }: { currentId: string; onClose: () => void; addButton: ReactNode; children: ReactNode }) {
  const { logIn, stop } = useTokenLogin(currentId);
  return <Modal title={t("WbFpq4")} subtitle={t("+1Uk3c")} onClose={onClose} onClosing={stop}
    footer={<><Slot name="accounts.actions" props={{ logIn }} />{addButton}</>}>{children}</Modal>;
}

type AccountListProps = { currentId: string; onClose: () => void; onAdd: () => void } | { currentId: ""; onClose?: undefined; onAdd: (hasAccounts: boolean) => void };

export function AccountList({ currentId, onClose, onAdd }: AccountListProps) {
  const { accounts, setAccounts, error, refresh } = useSavedAccounts();
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ role: "alert" | "status"; message: string } | null>(null);
  useEffect(() => {
    if (!onClose && accounts?.length === 0) onAdd(false);
  }, [accounts, onClose, onAdd]);

  function add() {
    if (!needsUpdateGate(currentId)) onAdd(true);
  }
  function addNew() {
    const limit = applyHooks("accounts.limit", ACCOUNT_LIMIT);
    if (accounts && accounts.length >= limit) {
      setNotice({ role: "alert", message: t("HAuRSM", { maxNumAccounts: limit }) });
    } else add();
  }
  async function changeAccount(account: SavedAccount, remove: boolean) {
    if (!remove && account.invalid) return add();
    if (!remove && needsUpdateGate(currentId)) return;
    setBusy(account.id);
    setNotice(null);
    try {
      if (remove) {
        await AppService.removeAccount(currentId, account.id);
        for (const forget of [forgetChannelTabs, forgetLastRoute, forgetFrequentGifs]) forget(account.id);
        if (account.id === currentId) return onClose?.();
        setAccounts((rows) => rows?.filter((row) => row.id !== account.id) ?? null);
        setNotice({ role: "status", message: t("09qide", { username: account.username }) });
        setBusy("");
      } else {
        await AppService.switchAccount(currentId, account.id);
      }
    } catch (err) {
      setBusy("");
      setNotice({ role: "alert", message: remove ? errorText(err) : t("pqvKWA") });
      refresh();
    }
  }

  const list = <>
    {notice && <Text variant="body-sm/medium" color="none" role={notice.role} className="accounts-notice">{notice.message}</Text>}
    {error ? <div className="accounts-retry">
      <Text role="alert" color="text-feedback-critical">{error}</Text>
      <Button variant="secondary" onClick={refresh}>{t("w3ND8L")}</Button>
    </div> : accounts == null ? <Spinner className="accounts-loading" aria-label={t("pfChQr")} /> :
      <div className="accounts-list" aria-busy={!!busy}>
        {accounts.map((account) => {
          const active = account.id === currentId;
          return <div className="accounts-row" key={account.id}>
            <Avatar size={40} src={userAvatarURL(account, false, 40)} />
            <div className="accounts-details">
              <AccountName account={account} />
              {active ? <Text color="text-feedback-positive" variant="body-sm/semibold">{t("seV8yt")}</Text>
                : account.invalid && <Text color="text-feedback-critical" variant="body-sm/semibold">{t("tYX2ps")}</Text>}
            </div>
            {!active && <Button variant="secondary" disabled={!!busy} submitting={busy === account.id} onClick={() => void changeAccount(account, false)}>
              {t(account.invalid || !currentId ? "DSN+hw" : "Wf421J")}
            </Button>}
            <Popout position="bottom" align="right" renderPopout={({ closePopout }) => (
              <ContextMenu inline aria-label={t("41qiDU")} onClose={closePopout}>
                <MenuItem id="remove-account" label={t("lSLMaU")} color="danger" action={() => void changeAccount(account, true)} />
              </ContextMenu>
            )}>
              <Button variant="icon-only" icon={MoreHorizontalIcon} aria-haspopup="menu" aria-label={t("PdRCRg")} disabled={!!busy} />
            </Popout>
          </div>;
        })}
      </div>}
  </>;
  const addButton = <Button variant="secondary" disabled={!!busy || accounts == null} onClick={addNew}>{t("9g2mqT")}</Button>;
  if (onClose) return <Switcher currentId={currentId} onClose={onClose} addButton={addButton}>{list}</Switcher>;
  return <section className="authBox accounts-chooser" data-theme="dark">
    <div className="centeringWrapper">
      <Heading variant="heading-xl/semibold" level={1} className="authTitle">{t("bVbB63")}</Heading>
      <Text variant="body-md/normal">{t("0M5fN7")}</Text>
    </div>
    {list}
    <div className="centeringWrapper">{addButton}</div>
  </section>;
}

export function AccountManager({ currentId, onClose }: { currentId: string; onClose: () => void }) {
  const user = useCurrentUser();
  const hidden = useStreamerMode(hidePersonalInformation) || user?.id !== currentId;
  const [adding, setAdding] = useState(false);
  useEffect(() => { if (hidden) onClose(); }, [hidden, onClose]);
  if (hidden) return null;
  if (adding) return <AddAccountModal currentId={currentId} onBack={() => setAdding(false)} onClose={onClose} />;
  return <AccountList currentId={currentId} onAdd={() => setAdding(true)} onClose={onClose} />;
}

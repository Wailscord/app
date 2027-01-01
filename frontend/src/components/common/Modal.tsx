import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { XLargeIcon } from "@/icons";
import { t } from "@/i18n";
import { Layer, useEscapeLayer, useRestoreFocus } from "./layer/Layer";
import { SPRINGS, springAnimation, springEasing } from "./layer/motion";
import { ButtonGroup } from "./ButtonGroup";
import { InlineNotice, type InlineNoticeRole, type InlineNoticeType } from "./InlineNotice";
import { Button, type ButtonVariant } from "./Button";
import { Heading, Text } from "./Text";
import { cx } from "./cx";
import "./modal.css";

export type ModalSize = "small" | "medium" | "large" | "dynamic" | "xxl";
const SIZE_CLASS: Record<ModalSize, string> = { small: "size-sm", medium: "size-md", large: "size-lg", dynamic: "size-xl", xxl: "size-xxl" };

export interface ModalNotice {
  type?: InlineNoticeType;
  message: ReactNode;
  role?: InlineNoticeRole;
}

export interface ModalProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  notice?: ModalNotice | null;
  onClosing?: () => void | false;
  onClose: () => void;
  size?: ModalSize;
  footer?: ReactNode;
  footerInput?: ReactNode;
  dismissable?: boolean;
  paddingSize?: "sm" | "lg";
  bodyRef?: RefObject<HTMLDivElement | null>;
  className?: string;
  "aria-label"?: string;
  children?: ReactNode;
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

let modalCount = 0;
const modalListeners = new Set<() => void>();
const hasOpenModal = () => modalCount > 0;
function notifyModalVisibility() {
  for (const listener of modalListeners) listener();
}
function subscribeModalVisibility(listener: () => void) {
  modalListeners.add(listener);
  return () => { modalListeners.delete(listener); };
}
export function useModalPresence() {
  useLayoutEffect(() => {
    if (++modalCount === 1) notifyModalVisibility();
    return () => { if (--modalCount === 0) notifyModalVisibility(); };
  }, []);
}
export function useModalOpen(): boolean {
  return useSyncExternalStore(subscribeModalVisibility, hasOpenModal, hasOpenModal);
}

export function useFocusLock(ref: RefObject<HTMLDivElement | null>) {
  useRestoreFocus(ref);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const document = el.ownerDocument;
    el.querySelector<HTMLElement>("[autofocus]")?.focus();
    if (!el.contains(document.activeElement)) {
      const actions = el.querySelectorAll<HTMLElement>(".modalActionBarTrailing .button:is(.primary, .critical-primary, .expressive):enabled");
      (actions.item(actions.length - 1) ?? el).focus({ preventScroll: true });
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const nodes = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((node) => node.checkVisibility({ visibilityProperty: true }));
      const first = nodes.at(0);
      const last = nodes.at(-1);
      if (first == null || last == null) return;
      if (document.activeElement === el) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, [ref]);
}

function useScrollEdges(inner: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const content = inner.current, body = content?.parentElement, modal = body?.closest<HTMLElement>(".modalContainer");
    if (!content || !body || !modal) return;
    function update() {
      if (!body || !modal) return;
      const { scrollHeight, clientHeight, scrollTop } = body;
      modal.dataset.scrolls = String(scrollHeight > clientHeight + 1);
      modal.dataset.more = String(scrollHeight - clientHeight - scrollTop > 12);
    }
    const observer = new ResizeObserver(update);
    observer.observe(body);
    observer.observe(content);
    body.addEventListener("scroll", update, { passive: true });
    return () => { observer.disconnect(); body.removeEventListener("scroll", update); };
  }, [inner]);
}

function ModalBody({ bodyRef, children }: Pick<ModalProps, "bodyRef" | "children">) {
  const inner = useRef<HTMLDivElement>(null);
  useScrollEdges(inner);
  return <div ref={bodyRef} className="modalBody scroller-base scroller-thin"><div ref={inner} className="modalBodyInner">{children}</div></div>;
}

function NoticeSlot({ notice }: { notice: ModalNotice | null }) {
  const [last, setLast] = useState(notice);
  useEffect(() => { if (notice) setLast(notice); }, [notice]);
  const { type = "critical", role = type === "critical" ? "alert" : "status", message } = notice ?? last ?? { message: "" };
  return <div className="modalSection modalNotice" data-hidden={!notice || undefined}><InlineNotice type={type} role={role} hidden={!notice}>{message}</InlineNotice></div>;
}

export function Modal({ title, subtitle, notice, onClosing, onClose, size = "medium", footer, footerInput, dismissable = true, paddingSize = "sm", bodyRef, className, children, ...aria }: ModalProps) {
  const headingId = useId();
  useModalPresence();
  const ref = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  const close = useCallback(() => {
    if (closing || onClosing?.() === false) return;
    setClosing(true);
    window.setTimeout(onClose, springEasing(SPRINGS.modalExit).duration);
  }, [closing, onClosing, onClose]);
  useEscapeLayer(close, dismissable);
  useFocusLock(ref);
  return (
    <Layer>
      <div
        className="scrim"
        role="none"
        style={{ animation: springAnimation(closing ? "modal-scrim-out" : "modal-scrim-in", closing ? SPRINGS.modalExit : SPRINGS.modalEnter) }}
        onClick={dismissable ? close : undefined}
      />
      <div className="modalOuterContainer">
        <div
          ref={ref}
          role="dialog"
          aria-modal
          tabIndex={-1}
          aria-label={aria["aria-label"]}
          aria-labelledby={aria["aria-label"] == null && title != null ? headingId : undefined}
          data-mana-component="modal"
          className={cx("modalContainer", SIZE_CLASS[size], `padding-size-${paddingSize}`, closing && "exiting", className)}
          style={{ animation: closing ? springAnimation("modal-out", SPRINGS.modalExit) : springAnimation("modal-in", SPRINGS.modalEnter, 64) }}
        >
          <div className="modalScroller">
            {(title != null || dismissable) && (
              <header className="modalSection modalHeader">
                <div className="modalHeaderLayout">
                  <div className="modalHeaderMain">
                    {title != null && (
                      <Heading id={headingId} variant="heading-lg/semibold" className="modalHeaderTitle">
                        {title}
                      </Heading>
                    )}
                  </div>
                  {dismissable && (
                    <div className="modalHeaderTrailing">
                      <Button variant="icon-only" icon={XLargeIcon} aria-label={t("ti7FrI")} onClick={close} />
                    </div>
                  )}
                </div>
                {subtitle != null && (
                  <Text variant="body-md/normal" color="text-subtle" className="modalHeaderSubtitle">
                    {subtitle}
                  </Text>
                )}
              </header>
            )}
            {notice !== undefined && <NoticeSlot notice={notice} />}
            <ModalBody bodyRef={bodyRef}>{children}</ModalBody>
            {footer != null && (
              <footer className="modalSection modalFooter">
                <div className="modalActionBar">
                  {footerInput}
                  <ButtonGroup fullWidth={footerInput == null} className="modalActionBarTrailing">{footer}</ButtonGroup>
                </div>
              </footer>
            )}
          </div>
        </div>
      </div>
    </Layer>
  );
}

export interface ConfirmModalProps {
  title: ReactNode;
  subtitle?: ReactNode;
  children?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  variant?: Extract<ButtonVariant, "brand" | "danger">;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}

export function ConfirmModal({ title, subtitle, children, confirmText = t("cY+Oob"), cancelText = t("4gTnU0"), variant = "brand", onConfirm, onClose }: ConfirmModalProps) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const confirm = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await onConfirm();
      onClose();
    } catch (error) {
      console.error("[dialog] the action failed", error);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={title}
      subtitle={subtitle}
      notice={failed ? { message: t("rTU7/z") } : null}
      size="small"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {cancelText}
          </Button>
          <Button variant={variant} submitting={busy} onClick={() => void confirm()} autoFocus>
            {confirmText}
          </Button>
        </>
      }
    >
      {children != null && <Text variant="body-md/normal">{children}</Text>}
    </Modal>
  );
}

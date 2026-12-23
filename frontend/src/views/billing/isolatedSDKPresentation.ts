export class PaymentSDKPresentation {
  readonly frame: HTMLIFrameElement;
  private readonly surface: HTMLDialogElement;
  private readonly cancel: HTMLButtonElement;
  private anchor: HTMLElement | undefined;
  private observer: ResizeObserver | undefined;
  private presenting = false;
  private connected = false;
  private closed = false;
  constructor(label: string, cancelLabel: string, onCancel: () => void) {
    this.surface = document.createElement("dialog");
    this.surface.className = "billingSDKSurface";
    this.surface.setAttribute("aria-label", label);
    this.cancel = document.createElement("button");
    this.cancel.type = "button";
    this.cancel.textContent = cancelLabel;
    this.cancel.hidden = true;
    this.cancel.addEventListener("click", onCancel);
    this.surface.addEventListener("cancel", (event) => { event.preventDefault(); onCancel(); });
    this.frame = document.createElement("iframe");
    this.frame.title = label;
    this.frame.className = "billingSDKFrame";
    this.surface.append(this.cancel, this.frame);
  }
  connect(): void {
    if (this.closed || this.connected) return;
    this.connected = true;
    document.body.append(this.surface);
  }
  mount(anchor: HTMLElement): void {
    if (this.closed) return;
    this.unobserve();
    this.anchor = anchor;
    anchor.classList.add("billingSDKMount");
    this.observer = new ResizeObserver(this.position);
    for (let node: HTMLElement | null = anchor; node; node = node.parentElement) this.observer.observe(node);
    window.addEventListener("scroll", this.position, true);
    window.addEventListener("resize", this.position);
    if (!this.presenting) { this.surface.show(); this.position(); }
  }
  private readonly position = (): void => {
    if (this.closed || this.presenting || !this.anchor) return;
    const rect = this.anchor.getBoundingClientRect();
    const style = getComputedStyle(this.anchor);
    const left = rect.left + Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.paddingLeft);
    const top = rect.top + Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.paddingTop);
    const right = rect.right - Number.parseFloat(style.borderRightWidth) - Number.parseFloat(style.paddingRight);
    const bottom = rect.bottom - Number.parseFloat(style.borderBottomWidth) - Number.parseFloat(style.paddingBottom);
    let clipLeft = Math.max(left, 0), clipTop = Math.max(top, 0);
    let clipRight = Math.min(right, window.innerWidth), clipBottom = Math.min(bottom, window.innerHeight);
    for (let node = this.anchor.parentElement; node; node = node.parentElement) {
      const overflow = getComputedStyle(node);
      const clipX = overflow.overflowX !== "visible", clipY = overflow.overflowY !== "visible";
      if (!clipX && !clipY) continue;
      const bounds = node.getBoundingClientRect();
      if (clipX) { clipLeft = Math.max(clipLeft, bounds.left); clipRight = Math.min(clipRight, bounds.right); }
      if (clipY) { clipTop = Math.max(clipTop, bounds.top); clipBottom = Math.min(clipBottom, bounds.bottom); }
    }
    Object.assign(this.surface.style, {
      left: `${left}px`, top: `${top}px`, width: `${Math.max(0, right - left)}px`, height: `${Math.max(0, bottom - top)}px`,
      visibility: this.anchor.isConnected && clipRight > clipLeft && clipBottom > clipTop ? "visible" : "hidden",
      clipPath: `inset(${Math.max(0, clipTop - top)}px ${Math.max(0, right - clipRight)}px ${Math.max(0, bottom - clipBottom)}px ${Math.max(0, clipLeft - left)}px)`,
    });
  };
  async present<T>(run: () => Promise<T>): Promise<T> {
    if (this.closed || this.presenting) throw new Error("Payment presentation unavailable");
    this.presenting = true;
    const focused = document.activeElement;
    this.surface.close();
    this.surface.classList.add("billingSDKChallenge");
    this.surface.removeAttribute("style");
    this.cancel.hidden = false;
    try {
      this.surface.showModal();
      return await run();
    } finally {
      if (!this.closed) {
        this.surface.close();
        this.cancel.hidden = true;
        this.surface.classList.remove("billingSDKChallenge");
        this.presenting = false;
        if (this.anchor) { this.surface.show(); this.position(); }
        if (focused instanceof HTMLElement && focused.isConnected) focused.focus({ preventScroll: true });
      }
    }
  }
  private unobserve(): void {
    this.observer?.disconnect();
    this.anchor?.classList.remove("billingSDKMount");
    window.removeEventListener("scroll", this.position, true);
    window.removeEventListener("resize", this.position);
  }
  destroy(): void {
    if (this.closed) return;
    this.closed = true;
    this.unobserve();
    this.surface.close();
    this.frame.remove();
    this.surface.remove();
  }
}

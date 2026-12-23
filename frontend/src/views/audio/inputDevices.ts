import { create } from "zustand";

export const useMissingInput = create<{ source?: InputDevices }>(() => ({}));

export class InputDevices {
  private permission?: PermissionStatus;
  private revision = 0;

  constructor(readonly channelId: string, private signal: AbortSignal) {
    signal.addEventListener("abort", () => this.clear(), { once: true });
    const media = navigator.mediaDevices;
    if (!media?.enumerateDevices) return;
    media.addEventListener("devicechange", this.refresh, { signal });
    void this.observePermission();
  }

  private async observePermission() {
    if (!navigator.permissions?.query) return;
    const permission = await navigator.permissions.query({ name: "microphone" }).catch(() => undefined);
    if (!permission || this.signal.aborted) return;
    this.permission = permission;
    permission.addEventListener("change", () => {
      if (permission.state === "granted") void this.refresh();
      else this.clear();
    }, { signal: this.signal });
    if (permission.state === "granted" && !this.revision) void this.refresh();
  }

  private refresh = async () => {
    const request = ++this.revision;
    if (this.permission?.state !== "granted" && useMissingInput.getState().source !== this) return;
    let list: MediaDeviceInfo[];
    try { list = await navigator.mediaDevices.enumerateDevices(); }
    catch {
      if (request === this.revision) this.clear();
      return;
    }
    if (request !== this.revision || this.signal.aborted) return;
    if (this.permission?.state === "granted" && !list.some(device => device.kind === "audioinput")) {
      useMissingInput.setState({ source: this });
    } else this.clear();
  };

  clear() {
    ++this.revision;
    if (useMissingInput.getState().source === this) useMissingInput.setState({ source: undefined });
  }

  failed(error: unknown, selected: string) {
    if (this.signal.aborted) return false;
    this.clear();
    if (!selected && error instanceof DOMException && error.name === "NotFoundError") {
      useMissingInput.setState({ source: this });
      return true;
    }
    if (!(error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError"))) void this.refresh();
    return false;
  }
}

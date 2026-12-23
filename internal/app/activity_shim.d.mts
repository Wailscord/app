export function createActivityShim(frame: HTMLIFrameElement, origin: string, reportAudible: (audible: boolean) => void): {
  hello(event: MessageEvent<unknown>): void;
  activate(): void;
  setMuted(value: boolean): void;
  reset(): void;
};

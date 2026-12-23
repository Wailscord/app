import type { ClientOptions } from "../types";

export let mockOptions: ClientOptions | undefined;

export function setMockOptions(options: ClientOptions): void {
  mockOptions = options;
}

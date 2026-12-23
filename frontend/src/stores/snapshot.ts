import type { GatewayDispatch } from "@/platform/types";
import { bootstrap, dispatch } from "./index";
import type { ReadyPayload } from "./normalize";

export function createSnapshotStream() {
  let pending: GatewayDispatch[] | undefined;
  let through = 0;

  function receive(event: GatewayDispatch) {
    if (pending) pending.push(event);
    else if (event.s === 0 || event.s > through) dispatch(event);
  }

  function reset() {
    pending = undefined;
    through = 0;
  }

  function begin() {
    const queue: GatewayDispatch[] = [];
    pending = queue;
    return {
      apply(snapshot: ReadyPayload) {
        if (queue !== pending) return false;
        through = snapshot.gateway_seq ?? 0;
        bootstrap(snapshot);
        for (const event of queue) {
          if (event.s === 0 || event.s > through) dispatch(event);
        }
        pending = undefined;
        return true;
      },
      cancel() {
        if (queue !== pending) return false;
        reset();
        return true;
      },
    };
  }

  return { receive, begin, reset };
}

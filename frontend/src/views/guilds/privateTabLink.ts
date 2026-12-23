import type { MouseEvent } from "react";
import { preventTabAutoscroll, tabClick } from "@/router/channelTabs";

function activate(event: MouseEvent<HTMLAnchorElement>) {
  tabClick(event, event.currentTarget.pathname);
}

export const privateTabLink = { onClickCapture: activate, onAuxClick: activate, onMouseDown: preventTabAutoscroll };

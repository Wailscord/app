import { useLayoutEffect } from "react";
import { create } from "zustand";
import { isPhone } from "@/platform/phone";

export const usePanes = create<{ pane: "list" | "page" }>(() => ({ pane: "list" }));

export function showPane(pane: "list" | "page") { usePanes.setState({ pane }); }

export function isPageInFront() { return !isPhone() || usePanes.getState().pane === "page"; }

let sideOpener: (() => void) | undefined;

export const getSideOpener = () => sideOpener;

export function useSideOpener(open: (() => void) | undefined): void {
  useLayoutEffect(() => {
    if (!open) return;
    sideOpener = open;
    return () => { if (sideOpener === open) sideOpener = undefined; };
  }, [open]);
}

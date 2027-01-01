import { lazy, Suspense } from "react";
import { openModal } from "@/views/menus/shared";

const VoidModal = lazy(async () => ({ default: (await import("./VoidModal")).VoidModal }));
let opened = false;

export function openVoid() {
  if (opened) return;
  opened = true;
  openModal((close) => <Suspense fallback={null}><VoidModal close={() => { opened = false; close(); }} /></Suspense>);
}

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { CrashScreen, ErrorBoundary } from "@/components/common/ErrorBoundary";
import { SvgMasks } from "@/icons";
import { drawsWindowButtons, isAndroid, watchPhone } from "@/platform/phone";
import { WindowButtons } from "@/screens/AppShell/WindowButtons";
import App from "./App";

const root = document.getElementById("app-mount");
if (root == null) throw new Error("#app-mount is missing from index.html");
document.documentElement.classList.add(navigator.userAgent.includes("Mac") ? "platform-osx" : navigator.userAgent.includes("Win") ? "platform-win" : isAndroid ? "platform-android" : "platform-linux", "density-default", "font-size-16", "visual-refresh", CSS.supports("selector(::-webkit-scrollbar)") ? "has-webkit-scrollbar" : "no-webkit-scrollbar");
root.classList.add("appMount");
watchPhone();

createRoot(root).render(
  <StrictMode>
    <SvgMasks />
    {drawsWindowButtons && <WindowButtons />}
    <ErrorBoundary fallback={<CrashScreen />}><App /></ErrorBoundary>
  </StrictMode>,
);

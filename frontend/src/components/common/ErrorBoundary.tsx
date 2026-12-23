import { Component, type ErrorInfo, type ReactNode } from "react";
import { t } from "@/i18n";
import { proxied } from "@/platform/native";
import { Button } from "./Button";
import "./errorBoundary.css";

const crashGraphic = "https://cdn.discordapp.com/assets/content/25ad255d2f59df1823aa4ce609aafdb973421d70df2a3755c2a81d27bd608938.svg";

export class ErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, { componentStack }: ErrorInfo) { console.error("[ui] render failed", error, componentStack); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function CrashScreen() {
  return <div className="crashScreen" role="alert">
    <img src={proxied(crashGraphic)} alt="" width={288} height={192} />
    <h2>{t("3h+n+8")}</h2>
    <p>{t("tx8CkI")}</p>
    <Button onClick={() => location.reload()}>{t("+hivLW")}</Button>
  </div>;
}

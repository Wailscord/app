import { useRef } from "react";
import { Button, Clickable, DiscoveryCoachmark, Spinner, Tooltip } from "@/components/common";
import { t } from "@/i18n";
import { ExperimentalCheckpointIcon } from "@/icons";
import { proxied } from "@/platform/native";
import { DiscoveryContent, useDiscoveryContent } from "@/stores/discovery";
import { useExperimentBucket } from "@/stores/experiments";
import { useLurkingStore } from "@/stores/lurking";
import { useDiscoveryVisibility } from "@/views/discovery";
import { RailIcon } from "@/views/guilds/RailIcon";
import { hidePersonalInformation, useStreamerMode } from "@/views/settings/streamerMode";
import { introExperiment, recapExperiment } from "./access";
import { dismissIntro, launchCheckpoint, useCheckpointBusy } from "./launch";
import "./entry.css";

function useAvailable(experiment: string) {
  const enabled = useExperimentBucket(experiment) === 1;
  const online = useLurkingStore(s => s.connected && !!s.sessionId);
  const hidden = useStreamerMode(hidePersonalInformation);
  return enabled && online && !hidden;
}

export function CheckpointEntry({ close, account }: { close?(): void; account?: boolean }) {
  const busy = useCheckpointBusy();
  if (!useAvailable(recapExperiment)) return null;
  const button = <button type="button" className={account ? "acp-action cp-entry wc-focus-ring" : "up-overlay cp-entry wc-focus-ring"}
    disabled={busy} aria-busy={busy} aria-haspopup="dialog" onClick={async () => { await launchCheckpoint(); close?.(); }}>
    <span className={account ? "acp-icon" : "cp-icon"}>{busy ? <Spinner /> : <ExperimentalCheckpointIcon size="xs" />}</span>
    <span>{t("8hclXY")}<small>{t("BFc4lY")}</small></span>
  </button>;
  return account ? <ul className="up-overlay acp-menu"><li className="acp-item">{button}</li></ul> : button;
}

const introArt = "https://discord.com/assets/88d859762a7a6e23.webp";
export function CheckpointRail() {
  const enabled = useAvailable(introExperiment);
  const visible = useDiscoveryContent(DiscoveryContent.BUILD_A_BEAR_INTRO, enabled);
  const show = useDiscoveryVisibility(visible);
  const target = useRef<HTMLDivElement>(null);
  const busy = useCheckpointBusy();
  if (!visible) return null;
  const open = () => { void launchCheckpoint(true); };
  const label = t("8hclXY");
  return <div ref={target} className="gli_listItem">
    <Tooltip text={show ? null : label} position="right" spacing={12}><div className="gliw_listItemWrapper">
      <RailIcon><Clickable id="guildsnav___checkpoint-intro" data-rail-id="checkpoint-intro" className="gic_wrapper cp-rail"
        role="treeitem" aria-label={label} aria-haspopup="dialog" aria-busy={busy} onClick={open}>
        <ExperimentalCheckpointIcon size="md" color="white" />
      </Clickable></RailIcon>
    </div></Tooltip>
    <DiscoveryCoachmark shown={show} target={target} title={t("tgYaeZ")} body={t("BFc4lY")} onClose={dismissIntro}
      graphic={<img src={proxied(introArt)} alt="" />} actions={<Button variant="brand" submitting={busy} onClick={open}>{t("UjtEWE")}</Button>} />
  </div>;
}

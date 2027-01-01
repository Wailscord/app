import { useState } from "react";

type Look = "row" | "medium" | "large";

function Line({ min, range, height }: { min: number; range: number; height: number }) {
  const [width] = useState(() => min + range * Math.random());
  return <span className="launchGhostLine" style={{ width: `${width}%`, height }} />;
}

function GhostTile({ look }: { look: Look }) {
  return <div className={`launchTile launchGhost ${look}`}>
    {look !== "row" && <span className="launchGhostBanner" />}
    <span className="launchTileDetails">
      <span className="launchGhostIcon" />
      <span className="launchTileText"><Line min={10} range={50} height={14} /><Line min={30} range={60} height={14} /></span>
    </span>
  </div>;
}

export function GhostTiles({ look, count = 4 }: { look: Look; count?: number }) {
  return <div className={`launchTiles ${look}`} aria-hidden>{Array.from({ length: count }, (_, i) => <GhostTile key={i} look={look} />)}</div>;
}

export function GhostSections() {
  return <>{(["medium", "row", "row"] as const).map((look, i) => <section key={i}>
    <div className="launchHeading"><Line min={10} range={20} height={20} /></div>
    <GhostTiles look={look} />
  </section>)}</>;
}

export function GhostCommands() {
  return <>{Array.from({ length: 5 }, (_, i) => <div key={i} className="appLaunchRow launchGhost" aria-hidden>
    <span className="appLaunchRowText"><Line min={10} range={20} height={14} /><Line min={30} range={60} height={12} /></span>
  </div>)}</>;
}

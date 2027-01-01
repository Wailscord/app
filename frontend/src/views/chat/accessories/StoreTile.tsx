import type { ReactNode } from "react";
import "./storeTile.css";

interface Props {
  title: string;
  media?: ReactNode;
  body: ReactNode;
  actions: ReactNode;
  metadata?: ReactNode;
  inspect?: () => void;
  onHover?: (over: boolean) => void;
}

export function StoreTile({ title, media, body, actions, metadata, inspect, onHover }: Props) {
  return <div className="storeTile" onMouseEnter={() => onHover?.(true)} onMouseLeave={() => onHover?.(false)}>
    {media && <div className="storeTileMedia">{media}</div>}
    <div className="storeTileText">
      <h3>{inspect ? <button className="storeTileInspect" onClick={inspect}>{title}</button> : title}</h3>
      <div className="storeTileBody">{body}</div>
      <div className="storeTileActions">{actions}{metadata && <div className="storeTileMetadata">{metadata}</div>}</div>
    </div>
  </div>;
}

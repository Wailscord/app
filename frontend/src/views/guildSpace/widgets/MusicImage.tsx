import { useEffect, useState } from "react";
import { MusicAlbumIcon, MusicArtistIcon } from "@/icons";

export function MusicImage({ src, artist = false }: { src?: string; artist?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return <span className={`hubMusicImage${artist ? " artist" : ""}`}>{src && !failed ? <img src={src} alt="" onError={() => setFailed(true)} loading="lazy" /> : artist ? <MusicArtistIcon size="lg" /> : <MusicAlbumIcon size="lg" />}</span>;
}

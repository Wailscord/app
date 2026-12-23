import { createContext } from "react";
import type { PlaybackObserver } from "../accessories/playback";

export const MediaPlayback = createContext<PlaybackObserver | undefined>(undefined);
export const MediaJump = createContext<((message: string) => void) | null>(null);

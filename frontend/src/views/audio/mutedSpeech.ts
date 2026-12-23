import { create } from "zustand";

export const useMutedSpeech = create<{ at: number }>(() => ({ at: -Infinity }));

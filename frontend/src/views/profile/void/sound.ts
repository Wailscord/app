import { useEffect } from "react";
import { proxied } from "@/platform/native";
import { isSoundDisabled, useNotificationSettingsStore } from "@/stores/notifications";
import { markMusicHeard, useOrbVoid, voidVolume } from "@/stores/orbVoid";
import { connectOutput, useAudio } from "@/views/audio/media";
import { loopSound } from "@/views/audio/RingAlerts";
import { useStreamerMode } from "@/views/settings/streamerMode";
import type { Director } from "./director";

const asset = (name: string) => `https://cdn.discordapp.com/assets/content/${name}.mp3`;
const gatherSound = asset("7dc3297fee2fdfa4133f6d7f6bcd5e7aa04a74b494669580d3ecae9c5680ab9f");
const whooshes = [asset("9aa2152d00fccd7f6291ee5f0bc6d112388d200d860fa1437a992843f9f2a441"), asset("026ade3d488417a6c05b705f1b20ad25ab8fd881c6834faf0f01eed851b2342f")];
const pops = [asset("1569dc17cc57cdfa7cfef62d6927d6e57716668dcc01c5a34ec60020cc922b80"), asset("f54ea3b51aa4f3743dc25f21d1c037be1e450f5decc2dac1709801fe0d7ce332")];
const tierSound = asset("175b8dfc759db0a348f8271a91981f2f2d8947d59e5d3af93c0c7d035cfbbdff");
const breakSound = asset("380f46df8cf6698285b496284553910748c0f8e1e40536990388e29342f64919");
const ambience = asset("17c54dd44a2b411820ed3f363af68060f2047f871370f1a2541d6fb047853d1f");
const tension = asset("76cedda510165c9558eea51446523e2fbb84991ef53c0135eec0860ac89cf409");
const musicDelay = 1_800_000, musicSeconds = 30;

const silent = () => isSoundDisabled("orb_void");
const output = () => useAudio.getState().outputVolume / 100;
const pick = (urls: readonly string[]) => urls[Math.floor(Math.random() * urls.length)];

interface Play { rate?: number; starts?: number; ends?: number }

export class VoidSound {
  private readonly controller = new AbortController();
  private readonly context = new AudioContext();
  private readonly master = this.context.createGain();
  private readonly loops = this.context.createGain();
  private readonly buffers = new Map<string, Promise<AudioBuffer>>();
  private readonly playing = new Map<string, number>();
  private tensionGain: GainNode | undefined;
  private streak = 0;
  private lastToss = -Infinity;
  private breakTimer: ReturnType<typeof setTimeout> | undefined;
  rank = -1;

  constructor(private readonly director: Director) {
    const { signal } = this.controller;
    this.loops.connect(this.master);
    this.update();
    const offs = [useOrbVoid.subscribe(() => this.update()), useAudio.subscribe(() => this.update()), useNotificationSettingsStore.subscribe(() => this.update()), useStreamerMode.subscribe(() => this.update()),
      director.clock.watch(() => this.update()), director.onBreak((delay, gain) => this.break(delay, gain)), director.clock.run(() => this.tighten())];
    signal.addEventListener("abort", () => { for (const off of offs) off(); clearTimeout(this.breakTimer); void this.context.close(); });
    void this.start(signal).catch(() => undefined);
  }

  private async start(signal: AbortSignal) {
    await connectOutput(this.context, this.master, useAudio.getState().audiooutput, signal);
    void this.context.resume();
    for (const url of [gatherSound, ...whooshes, ...pops, tierSound, breakSound]) void this.load(url).catch(() => undefined);
    const [base, tense] = await Promise.all([this.loop(ambience), this.loop(tension)]);
    signal.throwIfAborted();
    base.gain.linearRampToValueAtTime(.24, this.context.currentTime + 3);
    this.tensionGain = tense;
  }

  private load(url: string) {
    let buffer = this.buffers.get(url);
    if (!buffer) {
      buffer = fetch(proxied(url) ?? url, { signal: this.controller.signal }).then(async (response) => {
        if (!response.ok) throw new Error("The sound didn't load");
        return this.context.decodeAudioData(await response.arrayBuffer());
      });
      this.buffers.set(url, buffer);
      buffer.catch(() => this.buffers.delete(url));
    }
    return buffer;
  }

  private async loop(url: string) {
    const buffer = await this.load(url), gain = this.context.createGain(), source = this.context.createBufferSource();
    this.controller.signal.throwIfAborted();
    gain.gain.setValueAtTime(0, this.context.currentTime);
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = .5;
    source.loopEnd = 15.5;
    source.connect(gain).connect(this.loops);
    source.start(0, .5);
    return gain;
  }

  private update() {
    const { context } = this, { clock } = this.director;
    if (context.state === "closed") return;
    this.master.gain.setTargetAtTime(silent() ? 0 : Math.min(4, voidVolume(useOrbVoid.getState()) * output()), context.currentTime, .03);
    this.loops.gain.setTargetAtTime(clock.paused ? 0 : .7 + .05 * Math.max(0, this.rank), context.currentTime, clock.paused ? .05 : .3);
  }

  private tighten() { this.tensionGain?.gain.setTargetAtTime(.32 * this.director.heat ** 1.5, this.context.currentTime, .1); }

  setRank(rank: number) { this.rank = rank; this.update(); }

  private async play(url: string, volume: number, limit: number, { rate = 1, starts = 0, ends }: Play = {}) {
    const active = this.playing.get(url) ?? 0;
    if (active >= limit || silent() || document.hidden) return;
    const asked = this.context.currentTime, buffer = await this.load(url);
    if (this.context.state !== "running" || this.context.currentTime - asked > .1) return;
    const gain = this.context.createGain(), source = this.context.createBufferSource();
    gain.gain.value = 2 * volume;
    source.buffer = buffer;
    source.playbackRate.value = rate;
    source.connect(gain).connect(this.master);
    this.playing.set(url, active + 1);
    source.onended = () => { this.playing.set(url, (this.playing.get(url) ?? 1) - 1); gain.disconnect(); };
    const delay = ends == null ? starts : ends - buffer.duration / rate;
    source.start(this.context.currentTime + Math.max(0, delay), Math.max(0, -delay * rate));
  }
  private soon(...args: Parameters<VoidSound["play"]>) { void this.play(...args).catch(() => undefined); }

  toss() {
    void this.context.resume();
    const now = performance.now();
    if (now - this.lastToss < 35) return;
    this.streak = now - this.lastToss > 700 ? 0 : this.streak + 1;
    this.lastToss = now;
    const busy = Math.min(1, this.streak / 22), rate = () => .9 + .2 * Math.random();
    this.soon(gatherSound, .035 - .023 * busy, 10);
    this.soon(pick(whooshes), .0156 - .0104 * busy, 3, { rate: rate(), ends: .32 });
    this.soon(pick(pops), .0078 - .0052 * busy, 3, { rate: rate(), starts: .32 });
  }

  tier() { this.soon(tierSound, .11, 2); }

  private break(delay: number, gain: number) {
    clearTimeout(this.breakTimer);
    this.breakTimer = setTimeout(() => { if (!this.director.clock.paused) this.soon(breakSound, .14 * gain, Infinity); }, Math.max(0, delay - .35) * 1000);
  }

  close() { this.controller.abort(); }
}

export function useElevatorMusic(director: Director) {
  useEffect(() => {
    if (useOrbVoid.getState().heardMusic) return;
    const opened = director.clock.now();
    let music: ReturnType<typeof loopSound> | undefined, started = 0;
    const off = director.clock.run((now) => {
      if (!music) {
        if (now - opened < musicDelay || silent() || !voidVolume(useOrbVoid.getState())) return;
        started = now;
        music = loopSound("stage_waiting", 0);
        markMusicHeard();
      }
      const seconds = (now - started) / 1000;
      if (seconds >= musicSeconds || silent()) { stop(); return; }
      music.audio.volume = Math.min(1, .25 * Math.min(1, seconds / 2, (musicSeconds - seconds) / 4) * voidVolume(useOrbVoid.getState()) * output());
    });
    const offPause = director.clock.watch(() => { if (director.clock.paused) music?.audio.pause(); else void music?.audio.play().catch(() => undefined); });
    function stop() { off(); offPause(); music?.stop(); music = undefined; }
    return stop;
  }, [director]);
}

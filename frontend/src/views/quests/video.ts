export interface QuestVideoSample { position: number; now: number; duration: number; playing: boolean; seeking: boolean; foreground: boolean; playbackRate: number }
export class QuestVideoProgress {
  readonly initial: number;
  maximum: number;
  private previous: QuestVideoSample | null = null;
  constructor(initial = 0) { this.initial = Math.max(0, initial); this.maximum = this.initial; }
  observe(sample: QuestVideoSample): number {
    const previous = this.previous;
    if (!Number.isFinite(sample.position) || sample.position < 0 || !Number.isFinite(sample.duration) || sample.duration <= 0 || !Number.isFinite(sample.now)) {
      this.previous = null;
      return this.maximum;
    }
    this.previous = sample;
    if (!sample.playing || sample.seeking || !sample.foreground || sample.playbackRate !== 1 || !previous?.playing || previous.seeking || !previous.foreground || previous.playbackRate !== 1) return this.maximum;
    const elapsed = (sample.now - previous.now) / 1000;
    const advanced = sample.position - previous.position;
    if (!Number.isFinite(elapsed) || !Number.isFinite(advanced) || elapsed < 0 || elapsed > 2 || advanced < 0 || advanced > elapsed + 0.25 || previous.position > this.maximum + 0.25) return this.maximum;
    this.maximum = Math.max(this.maximum, Math.min(sample.position, sample.duration));
    return this.maximum;
  }
  interrupt(): void { this.previous = null; }
}

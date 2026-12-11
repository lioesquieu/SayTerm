/**
 * Web Speech 封装：语音列表、单次播放、取消、连续播放队列。
 * 关键行为（需求 8.2）：每次播放前 cancel()，避免叠音与队列堆积。
 */

export function isSpeechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function getEnglishVoices(): SpeechSynthesisVoice[] {
  if (!isSpeechSupported()) return [];
  return window.speechSynthesis
    .getVoices()
    .filter((v) => v.lang.toLowerCase().startsWith("en"));
}

/** 按 voiceURI 找语音；找不到时回退到 en-US 默认语音 */
export function pickVoice(voiceURI: string): SpeechSynthesisVoice | null {
  const voices = getEnglishVoices();
  return (
    voices.find((v) => v.voiceURI === voiceURI) ??
    voices.find((v) => v.lang === "en-US") ??
    voices[0] ??
    null
  );
}

let speakToken = 0;

/** 朗读一段文本；resolve 在播放结束、出错或被新播放取代时触发 */
export function speak(
  text: string,
  opts: { voiceURI: string; rate: number }
): Promise<{ completed: boolean; error: string | null }> {
  if (!isSpeechSupported()) {
    return Promise.resolve({ completed: false, error: "当前浏览器不支持语音合成" });
  }
  const voice = pickVoice(opts.voiceURI);
  if (!voice) {
    return Promise.resolve({ completed: false, error: "当前浏览器未发现英语语音" });
  }

  window.speechSynthesis.cancel();
  const token = ++speakToken;

  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = voice.lang;
    u.voice = voice;
    u.rate = opts.rate;

    let settled = false;
    const finish = (completed: boolean, error: string | null) => {
      if (settled) return;
      settled = true;
      // 已被更新的播放取代，静默结束
      resolve(token === speakToken ? { completed, error } : { completed: false, error: null });
    };

    u.onend = () => finish(true, null);
    u.onerror = (ev) => {
      if (ev.error === "interrupted" || ev.error === "canceled") {
        finish(false, null);
      } else {
        finish(false, `语音合成出错（${ev.error ?? "unknown"}）`);
      }
    };
    window.speechSynthesis.speak(u);
  });
}

export function stopSpeech(): void {
  if (!isSpeechSupported()) return;
  speakToken++;
  window.speechSynthesis.cancel();
}

export interface SequenceHandlers {
  onTerm(termId: string, index: number): void;
  onStateChange(state: "playing" | "paused" | "stopped"): void;
}

export type SpeakFn = (termId: string) => Promise<{ completed: boolean; error: string | null }>;

/**
 * 连续播放状态机。
 * 暂停：取消当前朗读并停在当前词条；继续：从当前词条重新开始。
 * 任何 stop()/play() 调用都会使旧循环失效，避免幽灵播放。
 */
export class SequencePlayer {
  private runId = 0;
  private paused = false;
  private resumeResolve: (() => void) | null = null;
  state: "idle" | "playing" | "paused" = "idle";

  constructor(private handlers: SequenceHandlers) {}

  async play(termIds: string[], speakFn: SpeakFn, pauseMs: number): Promise<void> {
    this.stop();
    const run = ++this.runId;
    if (termIds.length === 0) return;

    this.state = "playing";
    this.paused = false;
    this.handlers.onStateChange("playing");

    for (let i = 0; i < termIds.length; i++) {
      if (run !== this.runId) return;
      this.handlers.onTerm(termIds[i], i);

      const result = await speakFn(termIds[i]);
      if (run !== this.runId) return;
      if (result.error) {
        this.finish("stopped");
        return;
      }
      if (!result.completed) {
        // 被打断（可能是暂停），停在当前词条
        if (this.paused) {
          await this.waitWhilePaused(run);
          if (run !== this.runId) return;
          i--; // 继续时重播当前词条
        }
        continue;
      }

      if (i < termIds.length - 1) {
        await this.delay(pauseMs, run);
        if (run !== this.runId) return;
      }
    }
    if (run === this.runId) this.finish("stopped");
  }

  pause(): void {
    if (this.state !== "playing") return;
    this.paused = true;
    this.state = "paused";
    stopSpeech();
    this.handlers.onStateChange("paused");
  }

  resume(): void {
    if (this.state !== "paused") return;
    this.paused = false;
    this.state = "playing";
    this.handlers.onStateChange("playing");
    this.resumeResolve?.();
    this.resumeResolve = null;
  }

  stop(): void {
    if (this.state === "idle" && this.runId === 0) return;
    this.runId++;
    this.paused = false;
    this.resumeResolve?.();
    this.resumeResolve = null;
    if (this.state !== "idle") {
      this.state = "idle";
      stopSpeech();
      this.handlers.onStateChange("stopped");
    }
  }

  private finish(state: "stopped"): void {
    this.runId++;
    this.state = "idle";
    this.paused = false;
    this.resumeResolve?.();
    this.resumeResolve = null;
    this.handlers.onStateChange(state);
  }

  private waitWhilePaused(run: number): Promise<void> {
    return new Promise((resolve) => {
      this.resumeResolve = () => resolve();
      // 若 run 已失效（stop），立即放行
      if (run !== this.runId) resolve();
    });
  }

  private delay(ms: number, run: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms * 1000);
      const check = () => {
        if (run !== this.runId) {
          clearTimeout(timer);
          resolve();
        }
      };
      check();
    });
  }
}

import { isDesktopPointerEnvironment } from "../utils";

export type SurroundChannelCount = 0 | 6 | 8;

export interface SurroundUpmixerOptions {
  video: HTMLVideoElement;
  isMseActive: () => boolean;
  initialEnabled: boolean;
  onStateChange?: () => void;
}

export interface SurroundUpmixerController {
  getTargetChannels: () => SurroundChannelCount;
  isAvailable: () => boolean;
  isEnabled: () => boolean;
  toggle: () => void;
  setEnabled: (enabled: boolean) => void;
  onPlaybackSourceChanged: () => void;
  destroy: () => void;
}

const SURROUND_STORAGE_KEY = "surround_enabled";
const WORKLET_URL = "/audio/surround-worklet.js?v=2";
const DRY_DELAY_SAMPLES = 2048; // Matches N=2048 FreeSurround STFT impulse delay
const CROSSFADE_SEC = 0.07;

declare global {
  interface Window {
    // PREVIEW-ONLY: speaker channel test helper; remove before merging Part 2 to main.
    __testSurroundChannels?: () => Promise<void>;
  }
}

export function readSurroundPreference(): boolean {
  if (typeof window === "undefined" || !window.localStorage) return false;
  try {
    return window.localStorage.getItem(SURROUND_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeSurroundPreference(enabled: boolean): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(SURROUND_STORAGE_KEY, enabled ? "1" : "0");
  } catch {}
}

function supportsDesktopWebAudioWorklet(): boolean {
  return (
    isDesktopPointerEnvironment() &&
    typeof window !== "undefined" &&
    typeof AudioContext === "function" &&
    typeof AudioWorkletNode === "function" &&
    Boolean(AudioContext.prototype && "audioWorklet" in AudioContext.prototype)
  );
}

export function probeDesktopSurroundChannels(): SurroundChannelCount {
  if (!supportsDesktopWebAudioWorklet()) return 0;
  let probeCtx: AudioContext | null = null;
  try {
    probeCtx = new AudioContext();
    const maxCh = probeCtx.destination?.maxChannelCount || 0;
    return maxCh >= 8 ? 8 : maxCh >= 6 ? 6 : 0;
  } catch {
    return 0;
  } finally {
    if (probeCtx) {
      probeCtx.close().catch(() => {});
    }
  }
}

function configureDiscreteDestination(
  ctx: AudioContext,
  targetChannels: SurroundChannelCount
): number {
  const maxCh = ctx.destination?.maxChannelCount || 2;
  if (targetChannels >= 6 && maxCh >= 6) {
    const outCh = Math.min(targetChannels, maxCh);
    try {
      ctx.destination.channelCount = outCh;
      ctx.destination.channelCountMode = "explicit";
      ctx.destination.channelInterpretation = "discrete";
    } catch {}
    return outCh;
  }
  try {
    ctx.destination.channelCount = Math.min(2, maxCh);
    ctx.destination.channelCountMode = "max";
    ctx.destination.channelInterpretation = "speakers";
  } catch {}
  return 0;
}

// PREVIEW-ONLY: remove before merging Part 2 to main.
async function runPreviewChannelTestTone(): Promise<void> {
  if (typeof AudioContext !== "function") {
    console.warn("[SurroundTest] AudioContext is not supported in this browser.");
    return;
  }
  const ctx = new AudioContext();
  try {
    await ctx.resume().catch(() => {});
    const maxCh = ctx.destination?.maxChannelCount || 2;
    const targetCh = maxCh >= 8 ? 8 : maxCh >= 6 ? 6 : 2;
    ctx.destination.channelCount = targetCh;
    ctx.destination.channelCountMode = "explicit";
    ctx.destination.channelInterpretation = "discrete";

    const labels =
      targetCh === 8
        ? ["0: FL", "1: FR", "2: FC", "3: LFE", "4: BL", "5: BR", "6: SL", "7: SR"]
        : targetCh === 6
        ? ["0: FL", "1: FR", "2: FC", "3: LFE", "4: SL", "5: SR"]
        : ["0: FL", "1: FR"];

    const merger = ctx.createChannelMerger(targetCh);
    merger.channelInterpretation = "discrete";
    merger.connect(ctx.destination);

    console.info(
      `[SurroundTest] Detected destination.maxChannelCount=${maxCh}, playing ${targetCh} discrete channels sequentially...`
    );

    for (let ch = 0; ch < targetCh; ch++) {
      const freq = ch === 3 ? 110 : 440;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;

      const t0 = ctx.currentTime + 0.02;
      const tEnd = t0 + 0.6;
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(0.125, t0 + 0.03);
      gain.gain.setValueAtTime(0.125, tEnd - 0.03);
      gain.gain.linearRampToValueAtTime(0, tEnd);

      osc.connect(gain);
      gain.connect(merger, 0, ch);
      console.info(`[SurroundTest] Playing ${labels[ch]} (${freq} Hz)`);
      osc.start(t0);
      osc.stop(tEnd + 0.02);

      await new Promise<void>((resolve) => {
        setTimeout(resolve, 750);
      });
      osc.disconnect();
      gain.disconnect();
    }
    merger.disconnect();
    console.info("[SurroundTest] Completed.");
  } finally {
    await ctx.close().catch(() => {});
  }
}

export function createSurroundUpmixer(
  options: SurroundUpmixerOptions
): SurroundUpmixerController | null {
  if (!supportsDesktopWebAudioWorklet()) {
    return null;
  }

  const { video, isMseActive, onStateChange } = options;
  const ac = new AbortController();
  const { signal } = ac;

  let destroyed = false;
  let targetChannels: SurroundChannelCount = probeDesktopSurroundChannels();
  let desiredEnabled = Boolean(options.initialEnabled);
  let activeEnabled = false;
  let nativeMultichannel = false;

  let ctx: AudioContext | null = null;
  let sourceNode: MediaElementAudioSourceNode | null = null;
  let dryDelay: DelayNode | null = null;
  let dryGain: GainNode | null = null;
  let wetGain: GainNode | null = null;
  let workletNode: AudioWorkletNode | null = null;
  let workletLoaded = false;
  let builtWorkletChannels = 0;
  let graphPromise: Promise<boolean> | null = null;
  let bypassTimer: ReturnType<typeof setTimeout> | null = null;

  const myTestFn = () => runPreviewChannelTestTone();
  if (typeof window !== "undefined") {
    window.__testSurroundChannels = myTestFn;
  }

  const clearBypassTimer = () => {
    if (bypassTimer !== null) {
      clearTimeout(bypassTimer);
      bypassTimer = null;
    }
  };

  const isAvailable = (): boolean =>
    !destroyed && targetChannels >= 6 && isMseActive();

  const updateDryDelay = () => {
    if (!ctx || !dryDelay) return;
    const delaySec = nativeMultichannel ? 0 : DRY_DELAY_SAMPLES / (ctx.sampleRate || 48000);
    try {
      dryDelay.delayTime.setTargetAtTime(delaySec, ctx.currentTime, 0.015);
    } catch {
      dryDelay.delayTime.value = delaySec;
    }
  };

  const applyCrossfade = (enableWet: boolean) => {
    if (!ctx || !dryGain || !wetGain || !workletNode) return;
    clearBypassTimer();
    const now = ctx.currentTime;
    try {
      dryGain.gain.cancelScheduledValues(now);
      wetGain.gain.cancelScheduledValues(now);
      dryGain.gain.setValueAtTime(dryGain.gain.value, now);
      wetGain.gain.setValueAtTime(wetGain.gain.value, now);

      if (enableWet) {
        workletNode.port.postMessage({ type: "setBypass", value: false });
        dryGain.gain.linearRampToValueAtTime(0, now + CROSSFADE_SEC);
        wetGain.gain.linearRampToValueAtTime(1, now + CROSSFADE_SEC);
      } else {
        wetGain.gain.linearRampToValueAtTime(0, now + CROSSFADE_SEC);
        dryGain.gain.linearRampToValueAtTime(1, now + CROSSFADE_SEC);
        bypassTimer = setTimeout(() => {
          bypassTimer = null;
          if (!destroyed && !activeEnabled && workletNode) {
            try {
              workletNode.port.postMessage({ type: "setBypass", value: true });
            } catch {}
          }
        }, Math.round(CROSSFADE_SEC * 1000) + 25);
      }
    } catch {}
  };

  const teardownWorkletBranch = () => {
    if (workletNode) {
      try {
        workletNode.port.onmessage = null;
        workletNode.disconnect();
      } catch {}
      workletNode = null;
    }
    if (wetGain) {
      try {
        wetGain.disconnect();
      } catch {}
      wetGain = null;
    }
    builtWorkletChannels = 0;
  };

  const attachWorkletBranch = (outCh: number) => {
    if (!ctx || !sourceNode || !workletLoaded || outCh < 6) return;
    teardownWorkletBranch();

    const node = new AudioWorkletNode(ctx, "freesurround-processor", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [outCh],
      channelCountMode: "max",
      channelInterpretation: "discrete",
      processorOptions: {
        targetChannels: outCh,
        bypass: !activeEnabled,
      },
    });
    const wet = ctx.createGain();
    wet.channelCount = outCh;
    wet.channelCountMode = "explicit";
    wet.channelInterpretation = "discrete";
    wet.gain.value = activeEnabled ? 1 : 0;

    node.port.onmessage = (e: MessageEvent) => {
      const msg = e?.data;
      if (msg && msg.type === "nativeMultichannel") {
        const nextNative = Boolean(msg.active);
        if (nextNative !== nativeMultichannel) {
          nativeMultichannel = nextNative;
          updateDryDelay();
        }
      }
    };

    sourceNode.connect(node);
    node.connect(wet);
    wet.connect(ctx.destination);

    workletNode = node;
    wetGain = wet;
    builtWorkletChannels = outCh;
  };

  const ensureGraph = (): Promise<boolean> => {
    if (destroyed || !isAvailable()) return Promise.resolve(false);
    if (ctx && sourceNode && dryDelay && dryGain && workletLoaded && workletNode && wetGain) {
      return Promise.resolve(true);
    }
    if (graphPromise) return graphPromise;

    graphPromise = (async () => {
      try {
        if (!ctx) {
          const audioCtx = new AudioContext();
          const outCh = configureDiscreteDestination(audioCtx, targetChannels);
          const source = audioCtx.createMediaElementSource(video);

          const delay = audioCtx.createDelay(0.25);
          delay.channelCountMode = "max";
          delay.channelInterpretation = "discrete";
          delay.delayTime.value =
            DRY_DELAY_SAMPLES / (audioCtx.sampleRate || 48000);

          const dry = audioCtx.createGain();
          dry.channelCountMode = "max";
          dry.channelInterpretation = "discrete";
          dry.gain.value = 1;

          source.connect(delay);
          delay.connect(dry);
          dry.connect(audioCtx.destination);

          ctx = audioCtx;
          sourceNode = source;
          dryDelay = delay;
          dryGain = dry;

          await audioCtx.audioWorklet.addModule(WORKLET_URL);
          if (destroyed) {
            return false;
          }
          workletLoaded = true;
          if (outCh >= 6) {
            attachWorkletBranch(outCh);
          }
        } else if (workletLoaded && targetChannels >= 6 && builtWorkletChannels !== targetChannels) {
          const outCh = configureDiscreteDestination(ctx, targetChannels);
          if (outCh >= 6) {
            attachWorkletBranch(outCh);
          }
        }

        if (destroyed) return false;
        return Boolean(ctx && workletNode && wetGain && dryGain);
      } catch (err) {
        console.warn("[SurroundUpmixer] Failed to initialize AudioWorklet graph:", err);
        return false;
      } finally {
        graphPromise = null;
      }
    })();

    return graphPromise;
  };

  const syncActivation = () => {
    if (destroyed) return;
    const shouldActivate = desiredEnabled && isAvailable();
    if (shouldActivate) {
      if (ctx && ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      void ensureGraph().then((ok) => {
        if (destroyed) return;
        const stillWant = desiredEnabled && isAvailable();
        if (!ok || !stillWant) {
          if (!ok && stillWant) {
            desiredEnabled = false;
            writeSurroundPreference(false);
          }
          if (activeEnabled) {
            activeEnabled = false;
            applyCrossfade(false);
          }
          onStateChange?.();
          return;
        }
        ctx?.resume().catch(() => {});
        activeEnabled = true;
        updateDryDelay();
        applyCrossfade(true);
        onStateChange?.();
      });
      return;
    }

    if (activeEnabled || wetGain) {
      activeEnabled = false;
      applyCrossfade(false);
    }
    onStateChange?.();
  };

  const resumeIfNeeded = () => {
    if (!destroyed && ctx && ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
  };

  video.addEventListener("play", resumeIfNeeded, { signal });
  video.addEventListener("playing", resumeIfNeeded, { signal });
  if (typeof window !== "undefined") {
    window.addEventListener("pointerdown", resumeIfNeeded, {
      capture: true,
      signal,
    });
    window.addEventListener("keydown", resumeIfNeeded, {
      capture: true,
      signal,
    });
  }

  if (
    typeof navigator !== "undefined" &&
    navigator.mediaDevices &&
    typeof navigator.mediaDevices.addEventListener === "function"
  ) {
    navigator.mediaDevices.addEventListener(
      "devicechange",
      () => {
        if (destroyed) return;
        const nextCh = probeDesktopSurroundChannels();
        if (nextCh === targetChannels) return;
        targetChannels = nextCh;
        if (ctx) {
          const outCh = configureDiscreteDestination(ctx, targetChannels);
          if (outCh >= 6 && workletLoaded) {
            attachWorkletBranch(outCh);
          } else {
            teardownWorkletBranch();
          }
        }
        syncActivation();
      },
      { signal }
    );
  }

  return {
    getTargetChannels: () => (isAvailable() ? targetChannels : 0),
    isAvailable,
    isEnabled: () => !destroyed && desiredEnabled && isAvailable(),
    toggle() {
      if (destroyed || !isAvailable()) return;
      desiredEnabled = !desiredEnabled;
      writeSurroundPreference(desiredEnabled);
      syncActivation();
    },
    setEnabled(enabled: boolean) {
      if (destroyed) return;
      desiredEnabled = Boolean(enabled);
      writeSurroundPreference(desiredEnabled);
      syncActivation();
    },
    onPlaybackSourceChanged() {
      if (destroyed) return;
      syncActivation();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      activeEnabled = false;
      clearBypassTimer();
      ac.abort();
      if (
        typeof window !== "undefined" &&
        window.__testSurroundChannels === myTestFn
      ) {
        delete window.__testSurroundChannels;
      }
      teardownWorkletBranch();
      if (dryDelay) {
        try {
          dryDelay.disconnect();
        } catch {}
        dryDelay = null;
      }
      if (dryGain) {
        try {
          dryGain.disconnect();
        } catch {}
        dryGain = null;
      }
      if (sourceNode) {
        try {
          sourceNode.disconnect();
        } catch {}
        sourceNode = null;
      }
      if (ctx) {
        ctx.close().catch(() => {});
        ctx = null;
      }
    },
  };
}

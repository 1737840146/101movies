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
const WORKLET_URL = "/audio/surround-worklet.js?v=3";
const DRY_DELAY_SAMPLES = 2048; // Matches N=2048 FreeSurround STFT impulse delay
const CROSSFADE_SEC = 0.07;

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

  const clearBypassTimer = () => {
    if (bypassTimer !== null) {
      clearTimeout(bypassTimer);
      bypassTimer = null;
    }
  };

  const isAvailable = (): boolean =>
    !destroyed && targetChannels >= 6 && isMseActive();

  const updateDryChannelRouting = () => {
    if (!dryGain) return;
    try {
      if (targetChannels >= 6 && !nativeMultichannel) {
        // Explicit 2ch speaker routing lets mono (1ch) sources play centered on FL+FR
        // instead of Left-only when the destination is configured as discrete 6/8ch.
        dryGain.channelCount = 2;
        dryGain.channelCountMode = "explicit";
        dryGain.channelInterpretation = "speakers";
      } else {
        dryGain.channelCount = 2;
        dryGain.channelCountMode = "max";
        dryGain.channelInterpretation = nativeMultichannel
          ? "discrete"
          : "speakers";
      }
    } catch {}
  };

  const updateDryDelay = () => {
    if (!ctx || !dryDelay) return;
    // Only adjust delay while dryGain is muted (or when delay is already 0) to avoid Doppler pitch-bend chirps
    const dryIsSilent = !dryGain || dryGain.gain.value <= 0.01;
    if (!dryIsSilent) return;
    const delaySec =
      activeEnabled && !nativeMultichannel
        ? DRY_DELAY_SAMPLES / (ctx.sampleRate || 48000)
        : 0;
    try {
      dryDelay.delayTime.cancelScheduledValues(ctx.currentTime);
      dryDelay.delayTime.setValueAtTime(delaySec, ctx.currentTime);
    } catch {
      dryDelay.delayTime.value = delaySec;
    }
  };

  const applyCrossfade = (enableWet: boolean) => {
    if (!ctx || !dryGain) return;
    if (enableWet && (!wetGain || !workletNode)) return;
    clearBypassTimer();
    const now = ctx.currentTime;
    try {
      dryGain.gain.cancelScheduledValues(now);
      dryGain.gain.setValueAtTime(dryGain.gain.value, now);
      if (wetGain) {
        wetGain.gain.cancelScheduledValues(now);
        wetGain.gain.setValueAtTime(wetGain.gain.value, now);
      }

      if (enableWet && wetGain && workletNode) {
        if (dryDelay && dryGain.gain.value <= 0.01 && !nativeMultichannel) {
          const targetDelay = DRY_DELAY_SAMPLES / (ctx.sampleRate || 48000);
          dryDelay.delayTime.cancelScheduledValues(now);
          dryDelay.delayTime.setValueAtTime(targetDelay, now);
        }
        workletNode.port.postMessage({ type: "setBypass", value: false });
        dryGain.gain.linearRampToValueAtTime(0, now + CROSSFADE_SEC);
        wetGain.gain.linearRampToValueAtTime(1, now + CROSSFADE_SEC);
        if (dryDelay) {
          const targetDelay = nativeMultichannel
            ? 0
            : DRY_DELAY_SAMPLES / (ctx.sampleRate || 48000);
          dryDelay.delayTime.cancelScheduledValues(now);
          if (dryGain.gain.value <= 0.01) {
            dryDelay.delayTime.setValueAtTime(targetDelay, now);
          } else {
            dryDelay.delayTime.setValueAtTime(targetDelay, now + CROSSFADE_SEC);
          }
        }
      } else {
        // Snap dryDelay back to 0 while dryGain is silent (or immediately if wet branch was already torn down)
        if (dryDelay && dryGain.gain.value <= 0.01) {
          dryDelay.delayTime.cancelScheduledValues(now);
          dryDelay.delayTime.setValueAtTime(0, now);
        } else if (dryDelay && !wetGain) {
          dryDelay.delayTime.cancelScheduledValues(now);
          dryDelay.delayTime.setValueAtTime(0, now);
        }
        const fadeDur = wetGain ? CROSSFADE_SEC : 0.02;
        if (wetGain) {
          wetGain.gain.linearRampToValueAtTime(0, now + fadeDur);
        }
        dryGain.gain.linearRampToValueAtTime(1, now + fadeDur);
        if (workletNode) {
          bypassTimer = setTimeout(() => {
            bypassTimer = null;
            if (!destroyed && !activeEnabled && workletNode) {
              try {
                workletNode.port.postMessage({ type: "setBypass", value: true });
              } catch {}
            }
          }, Math.round(fadeDur * 1000) + 25);
        }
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
          updateDryChannelRouting();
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
          configureDiscreteDestination(audioCtx, targetChannels);
          const source = audioCtx.createMediaElementSource(video);

          const delay = audioCtx.createDelay(0.25);
          delay.channelCountMode = "max";
          delay.channelInterpretation = "discrete";
          delay.delayTime.value = 0;

          const dry = audioCtx.createGain();
          dry.gain.value = 1;

          source.connect(delay);
          delay.connect(dry);
          dry.connect(audioCtx.destination);

          ctx = audioCtx;
          sourceNode = source;
          dryDelay = delay;
          dryGain = dry;
          updateDryChannelRouting();

          await audioCtx.audioWorklet.addModule(WORKLET_URL);
          if (destroyed) {
            return false;
          }
          workletLoaded = true;
          const currentOutCh = configureDiscreteDestination(
            audioCtx,
            targetChannels
          );
          updateDryChannelRouting();
          if (currentOutCh >= 6) {
            attachWorkletBranch(currentOutCh);
          }
        } else if (workletLoaded && targetChannels >= 6 && builtWorkletChannels !== targetChannels) {
          const outCh = configureDiscreteDestination(ctx, targetChannels);
          updateDryChannelRouting();
          if (outCh >= 6) {
            attachWorkletBranch(outCh);
          }
        }

        if (destroyed) return false;
        return Boolean(ctx && workletNode && wetGain && dryGain);
      } catch (err) {
        console.warn("[SurroundUpmixer] Failed to initialize AudioWorklet graph:", err);
        if (ctx) {
          configureDiscreteDestination(ctx, 0);
          updateDryChannelRouting();
          if (dryDelay) {
            try {
              dryDelay.delayTime.cancelScheduledValues(ctx.currentTime);
              dryDelay.delayTime.setValueAtTime(0, ctx.currentTime);
            } catch {
              dryDelay.delayTime.value = 0;
            }
          }
          if (dryGain) {
            try {
              dryGain.gain.cancelScheduledValues(ctx.currentTime);
              dryGain.gain.setValueAtTime(1, ctx.currentTime);
            } catch {
              dryGain.gain.value = 1;
            }
          }
        }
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

    if (activeEnabled || wetGain || (dryGain && dryGain.gain.value < 0.99)) {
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
          updateDryChannelRouting();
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

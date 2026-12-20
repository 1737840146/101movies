export type HdrStyle = "an" | "rl";

export interface HdrPostProcessorController {
  ensureOutputTexture: (width: number, height: number) => any;
  render: (srcTexture: any, style: HdrStyle) => void;
  destroy: () => void;
}

interface HdrPreset {
  shoulderStart: number;
  shoulderPow: number;
  peakRatio: number;
  maxRatioBlend: number;
  debandThreshold: number;
  debandRadius: number;
  highlightSat: number;
}

const HDR_PRESETS: Record<HdrStyle, HdrPreset> = {
  rl: {
    shoulderStart: 0.58,
    shoulderPow: 1.5,
    peakRatio: 2.6,
    maxRatioBlend: 0.3,
    debandThreshold: 0.012,
    debandRadius: 16.0,
    highlightSat: 1.04,
  },
  an: {
    shoulderStart: 0.68,
    shoulderPow: 1.6,
    peakRatio: 2.2,
    maxRatioBlend: 0.3,
    debandThreshold: 0.016,
    debandRadius: 16.0,
    highlightSat: 1.03,
  },
};

const HDR_MEDIA_QUERY = "(dynamic-range: high)";

// WebGPU usage bitflag fallbacks so this compiles without @webgpu/types globals.
const TEX_USAGE_TEXTURE_BINDING = 0x04;
const TEX_USAGE_COPY_DST = 0x08;
const TEX_USAGE_RENDER_ATTACHMENT = 0x10;
const BUF_USAGE_COPY_DST = 0x08;
const BUF_USAGE_UNIFORM = 0x40;

const HDR_WGSL_SHADER = /* wgsl */ `
struct Params {
  shoulderStart: f32,
  shoulderPow: f32,
  peakRatio: f32,
  maxRatioBlend: f32,
  debandThreshold: f32,
  debandRadius: f32,
  highlightSat: f32,
  _pad: f32,
}

@group(0) @binding(0) var srcTex: texture_2d<f32>;
@group(0) @binding(1) var srcSampler: sampler;
@group(0) @binding(2) var<uniform> params: Params;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
}

@vertex
fn vsMain(@builtin(vertex_index) idx: u32) -> VsOut {
  var positions = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(3.0, -1.0),
    vec2<f32>(-1.0, 3.0)
  );
  let p = positions[idx];
  var out: VsOut;
  out.pos = vec4<f32>(p, 0.0, 1.0);
  out.uv = vec2<f32>(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  return out;
}

fn hash12(p: vec2<f32>) -> f32 {
  var p3 = fract(vec3<f32>(p.x, p.y, p.x) * 0.1031);
  p3 = p3 + vec3<f32>(dot(p3, p3.yzx + vec3<f32>(33.33)));
  return fract((p3.x + p3.y) * p3.z);
}

fn srgbToLinearChannel(c: f32) -> f32 {
  let a = max(c, 0.0);
  if (a <= 0.04045) {
    return a / 12.92;
  }
  return pow((a + 0.055) / 1.055, 2.4);
}

fn linearToSrgbChannel(c: f32) -> f32 {
  let a = max(c, 0.0);
  if (a <= 0.0031308) {
    return a * 12.92;
  }
  return 1.055 * pow(a, 1.0 / 2.4) - 0.055;
}

fn srgbToLinear(rgb: vec3<f32>) -> vec3<f32> {
  return vec3<f32>(
    srgbToLinearChannel(rgb.r),
    srgbToLinearChannel(rgb.g),
    srgbToLinearChannel(rgb.b)
  );
}

fn linearToSrgb(rgb: vec3<f32>) -> vec3<f32> {
  return vec3<f32>(
    linearToSrgbChannel(rgb.r),
    linearToSrgbChannel(rgb.g),
    linearToSrgbChannel(rgb.b)
  );
}

fn safeRgb(rgb: vec3<f32>) -> vec3<f32> {
  // Clamp negative CNN ringing and guard NaN/Inf via select.
  let r = select(0.0, max(rgb.r, 0.0), rgb.r == rgb.r);
  let g = select(0.0, max(rgb.g, 0.0), rgb.g == rgb.g);
  let b = select(0.0, max(rgb.b, 0.0), rgb.b == rgb.b);
  return vec3<f32>(r, g, b);
}

@fragment
fn fsMain(in: VsOut) -> @location(0) vec4<f32> {
  let texDims = vec2<f32>(textureDimensions(srcTex));
  let pt = vec2<f32>(1.0) / max(texDims, vec2<f32>(1.0));
  let center = textureSampleLevel(srcTex, srcSampler, in.uv, 0.0).rgb;

  // 1-iteration 4-tap libplacebo-style deband in gamma space before HDR expansion.
  let p = floor(in.pos.xy);
  let h1 = hash12(p);
  let h2 = hash12(p + vec2<f32>(17.13, 31.71));
  let angle = h2 * 6.28318530718;
  let dist = (0.25 + 0.75 * h1) * params.debandRadius;
  let d = vec2<f32>(cos(angle), sin(angle)) * dist * pt;

  let s1 = textureSampleLevel(srcTex, srcSampler, in.uv + vec2<f32>(d.x, d.y), 0.0).rgb;
  let s2 = textureSampleLevel(srcTex, srcSampler, in.uv + vec2<f32>(-d.x, d.y), 0.0).rgb;
  let s3 = textureSampleLevel(srcTex, srcSampler, in.uv + vec2<f32>(-d.x, -d.y), 0.0).rgb;
  let s4 = textureSampleLevel(srcTex, srcSampler, in.uv + vec2<f32>(d.x, -d.y), 0.0).rgb;
  let avg = (s1 + s2 + s3 + s4) * 0.25;

  let diff = abs(center - avg);
  let maxDiff = max(diff.r, max(diff.g, diff.b));
  let w = 1.0 - smoothstep(params.debandThreshold * 0.5, params.debandThreshold, maxDiff);
  let debanded = safeRgb(mix(center, avg, w));

  // Decode WebSR gamma sRGB output into linear light for ITMO.
  let lin = srgbToLinear(debanded);

  // PumboAutoHDR Method 6: hue-preserving blend of BT.709 luminance & max channel.
  let yWeights = vec3<f32>(0.2126, 0.7152, 0.0722);
  let yLin = dot(lin, yWeights);
  let maxC = max(lin.r, max(lin.g, lin.b));
  let sdrRatio = mix(yLin, maxC, params.maxRatioBlend);

  var hdrLin = lin;
  if (sdrRatio > params.shoulderStart) {
    let denom = max(1.0 - params.shoulderStart, 0.0001);
    let t = clamp((sdrRatio - params.shoulderStart) / denom, 0.0, 1.0);
    let extra = pow(t, params.shoulderPow) * (params.peakRatio - 1.0);
    let scale = (sdrRatio + extra) / max(sdrRatio, 0.000001);
    hdrLin = lin * scale;

    // Gentle highlight-only saturation boost (zero shift at or below shoulderStart).
    let hdrY = dot(hdrLin, yWeights);
    let sat = mix(1.0, params.highlightSat, t);
    hdrLin = max(mix(vec3<f32>(hdrY), hdrLin, sat), vec3<f32>(0.0));
  }

  // Re-encode with extended sRGB OETF for rgba16float + colorSpace:"srgb" + toneMapping:{mode:"extended"}.
  let outRgb = safeRgb(linearToSrgb(hdrLin));
  return vec4<f32>(outRgb, 1.0);
}
`;

export function isHdrDisplaySupported(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return window.matchMedia(HDR_MEDIA_QUERY).matches === true;
  } catch {
    return false;
  }
}

export function watchHdrDisplayChange(
  onChange: (isHdr: boolean) => void,
  signal: AbortSignal
): void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return;
  }
  let mq: MediaQueryList;
  try {
    mq = window.matchMedia(HDR_MEDIA_QUERY);
  } catch {
    return;
  }

  const handler = (ev: MediaQueryListEvent) => {
    if (signal.aborted) return;
    onChange(Boolean(ev.matches));
  };

  if (typeof mq.addEventListener === "function") {
    mq.addEventListener("change", handler);
    signal.addEventListener(
      "abort",
      () => {
        try {
          mq.removeEventListener("change", handler);
        } catch {}
      },
      { once: true }
    );
  } else if (typeof (mq as any).addListener === "function") {
    (mq as any).addListener(handler);
    signal.addEventListener(
      "abort",
      () => {
        try {
          (mq as any).removeListener(handler);
        } catch {}
      },
      { once: true }
    );
  }
}

export async function createHdrPostProcessor(
  device: any,
  canvas: HTMLCanvasElement
): Promise<{ controller: HdrPostProcessorController | null; error?: string }> {
  if (!device || !canvas) return { controller: null };

  let context: any = null;
  try {
    context = canvas.getContext("webgpu");
  } catch (err: any) {
    return { controller: null, error: String(err?.message || "no webgpu ctx") };
  }
  if (!context || typeof context.configure !== "function") {
    return { controller: null, error: "no webgpu ctx" };
  }

  try {
    context.configure({
      device,
      format: "rgba16float",
      colorSpace: "srgb",
      toneMapping: { mode: "extended" },
      alphaMode: "premultiplied",
    });
  } catch (err: any) {
    return { controller: null, error: String(err?.message || "hdr config fail") };
  }

  const texUsageGlobal = (globalThis as any).GPUTextureUsage;
  const bufUsageGlobal = (globalThis as any).GPUBufferUsage;
  const outputTexUsage =
    (texUsageGlobal?.RENDER_ATTACHMENT ?? TEX_USAGE_RENDER_ATTACHMENT) |
    (texUsageGlobal?.COPY_DST ?? TEX_USAGE_COPY_DST) |
    (texUsageGlobal?.TEXTURE_BINDING ?? TEX_USAGE_TEXTURE_BINDING);
  const uniformBufUsage =
    (bufUsageGlobal?.UNIFORM ?? BUF_USAGE_UNIFORM) |
    (bufUsageGlobal?.COPY_DST ?? BUF_USAGE_COPY_DST);

  const uniformData = new Float32Array(8);
  let uniformBuffer: any = null;
  let sampler: any = null;
  let pipeline: any = null;
  let outputTexture: any = null;
  let outputW = 0;
  let outputH = 0;
  let cachedBindGroup: any = null;
  let cachedBindTex: any = null;
  let lastStyle: HdrStyle | null = null;
  let destroyed = false;

  const cleanupResources = () => {
    cachedBindGroup = null;
    cachedBindTex = null;
    if (outputTexture) {
      try {
        outputTexture.destroy?.();
      } catch {}
      outputTexture = null;
    }
    if (uniformBuffer) {
      try {
        uniformBuffer.destroy?.();
      } catch {}
      uniformBuffer = null;
    }
    if (context) {
      try {
        context.unconfigure?.();
      } catch {}
    }
  };

  try {
    const shaderModule = device.createShaderModule({
      label: "101movies-hdr-itmo",
      code: HDR_WGSL_SHADER,
    });

    if (typeof shaderModule.getCompilationInfo === "function") {
      const info = await shaderModule.getCompilationInfo();
      const firstErr = Array.isArray(info?.messages)
        ? info.messages.find((m: any) => m?.type === "error")
        : null;
      if (firstErr) {
        cleanupResources();
        return {
          controller: null,
          error: "WGSL: " + String(firstErr.message || "compile error"),
        };
      }
    }

    sampler = device.createSampler({
      magFilter: "linear",
      minFilter: "linear",
      addressModeU: "clamp-to-edge",
      addressModeV: "clamp-to-edge",
    });

    uniformBuffer = device.createBuffer({
      label: "101movies-hdr-params",
      size: uniformData.byteLength,
      usage: uniformBufUsage,
    });

    const pipelineDesc = {
      label: "101movies-hdr-pipeline",
      layout: "auto",
      vertex: {
        module: shaderModule,
        entryPoint: "vsMain",
      },
      fragment: {
        module: shaderModule,
        entryPoint: "fsMain",
        targets: [{ format: "rgba16float" }],
      },
      primitive: {
        topology: "triangle-list",
      },
    };
    pipeline =
      typeof device.createRenderPipelineAsync === "function"
        ? await device.createRenderPipelineAsync(pipelineDesc)
        : device.createRenderPipeline(pipelineDesc);
  } catch (err: any) {
    cleanupResources();
    return {
      controller: null,
      error: String(err?.message || "pipeline failed"),
    };
  }

  const writePresetUniforms = (style: HdrStyle) => {
    if (lastStyle === style || !uniformBuffer) return;
    const p = HDR_PRESETS[style];
    uniformData[0] = p.shoulderStart;
    uniformData[1] = p.shoulderPow;
    uniformData[2] = p.peakRatio;
    uniformData[3] = p.maxRatioBlend;
    uniformData[4] = p.debandThreshold;
    uniformData[5] = p.debandRadius;
    uniformData[6] = p.highlightSat;
    uniformData[7] = 0;
    device.queue.writeBuffer(uniformBuffer, 0, uniformData);
    lastStyle = style;
  };

  return {
    controller: {
      ensureOutputTexture(width: number, height: number): any {
        if (destroyed) return null;
        const w = Math.max(1, Math.round(width));
        const h = Math.max(1, Math.round(height));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        if (!outputTexture || outputW !== w || outputH !== h) {
          if (outputTexture) {
            try {
              outputTexture.destroy?.();
            } catch {}
            outputTexture = null;
          }
          cachedBindGroup = null;
          cachedBindTex = null;
          outputTexture = device.createTexture({
            label: "101movies-websr-hdr-input",
            size: [w, h],
            format: "rgba16float",
            usage: outputTexUsage,
          });
          outputW = w;
          outputH = h;
        }
        return outputTexture;
      },

      render(srcTexture: any, style: HdrStyle): void {
        if (destroyed || !srcTexture || !pipeline || !uniformBuffer || !sampler) {
          return;
        }
        writePresetUniforms(style);

        if (!cachedBindGroup || cachedBindTex !== srcTexture) {
          cachedBindGroup = device.createBindGroup({
            layout: pipeline.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: srcTexture.createView() },
              { binding: 1, resource: sampler },
              { binding: 2, resource: { buffer: uniformBuffer } },
            ],
          });
          cachedBindTex = srcTexture;
        }

        const targetView = context.getCurrentTexture().createView();
        const encoder = device.createCommandEncoder({
          label: "101movies-hdr-encoder",
        });
        const pass = encoder.beginRenderPass({
          colorAttachments: [
            {
              view: targetView,
              clearValue: { r: 0, g: 0, b: 0, a: 1 },
              loadOp: "clear",
              storeOp: "store",
            },
          ],
        });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, cachedBindGroup);
        pass.draw(3, 1, 0, 0);
        pass.end();
        device.queue.submit([encoder.finish()]);
      },

      destroy(): void {
        if (destroyed) return;
        destroyed = true;
        cleanupResources();
      },
    },
  };
}

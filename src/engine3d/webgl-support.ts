export interface WebGLCapabilityReport {
  supported: boolean;
  version: 2 | 1 | 0;
  renderer: string | null;
  isCoarsePointer: boolean;
  maxDpr: number;
  reason: string | null;
}

interface DebugRendererInfoExt {
  UNMASKED_RENDERER_WEBGL: number;
}

interface LoseContextExt {
  loseContext: () => void;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function detectCoarsePointer(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    window.matchMedia('(max-width: 767px)').matches
  );
}

/**
 * Safely probes WebGL 2 (with WebGL 1 fallback) and immediately releases the probe context
 * to avoid leaking browser WebGL context slots.
 */
export function detectWebGLSupport(): WebGLCapabilityReport {
  const isCoarsePointer = detectCoarsePointer();
  const maxDpr = isCoarsePointer ? 1.5 : 2;

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      supported: false,
      version: 0,
      renderer: null,
      isCoarsePointer,
      maxDpr,
      reason: 'Ambiente sem navegador para inicialização WebGL.',
    };
  }

  let canvas: HTMLCanvasElement | null = null;
  let gl: WebGL2RenderingContext | WebGLRenderingContext | null = null;
  let version: 2 | 1 | 0 = 0;

  try {
    canvas = document.createElement('canvas');
    const gl2 = canvas.getContext('webgl2', {
      antialias: true,
      failIfMajorPerformanceCaveat: false,
      powerPreference: 'high-performance',
    });

    if (gl2) {
      gl = gl2;
      version = 2;
    } else {
      const gl1 =
        (canvas.getContext('webgl', {
          antialias: true,
          failIfMajorPerformanceCaveat: false,
        }) as WebGLRenderingContext | null) ??
        (canvas.getContext('experimental-webgl', {
          antialias: true,
          failIfMajorPerformanceCaveat: false,
        }) as WebGLRenderingContext | null);

      if (gl1) {
        gl = gl1;
        version = 1;
      }
    }

    if (!gl) {
      return {
        supported: false,
        version: 0,
        renderer: null,
        isCoarsePointer,
        maxDpr,
        reason: 'WebGL indisponível ou desabilitado neste navegador/dispositivo.',
      };
    }

    let renderer: string | null = null;
    try {
      const debugInfo = gl.getExtension('WEBGL_debug_renderer_info') as DebugRendererInfoExt | null;
      if (debugInfo) {
        const unmasked = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
        if (typeof unmasked === 'string' && unmasked.trim().length > 0) {
          renderer = unmasked.trim();
        }
      }
      if (!renderer) {
        const basicRenderer = gl.getParameter(gl.RENDERER);
        if (typeof basicRenderer === 'string' && basicRenderer.trim().length > 0) {
          renderer = basicRenderer.trim();
        }
      }
    } catch {
      renderer = null;
    }

    return {
      supported: true,
      version,
      renderer,
      isCoarsePointer,
      maxDpr,
      reason: null,
    };
  } catch {
    return {
      supported: false,
      version: 0,
      renderer: null,
      isCoarsePointer,
      maxDpr,
      reason: 'Não foi possível criar um contexto WebGL seguro neste dispositivo.',
    };
  } finally {
    if (gl) {
      try {
        const loseContext = gl.getExtension('WEBGL_lose_context') as LoseContextExt | null;
        loseContext?.loseContext();
      } catch {
        // Ignore teardown issues on synthetic/headless contexts
      }
    }
    canvas = null;
  }
}

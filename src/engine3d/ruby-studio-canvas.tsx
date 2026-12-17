'use client';

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
} from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Homologated3dAssetMetadata } from '@/shared/api-contracts';
import {
  CAMERA_LIMITS,
  formatAssetSizeMb,
  getCameraPresetConfig,
  type GarageCameraPreset,
  type RubyStudioTelemetry,
} from './camera-presets';
import { prefersReducedMotion } from './webgl-support';

export interface KeyboardAzimuthNudge {
  deltaRad: number;
  seq: number;
}

export interface RubyStudioCanvasProps {
  asset: Homologated3dAssetMetadata;
  preset: GarageCameraPreset;
  presetRevision?: number;
  keyboardNudge?: KeyboardAzimuthNudge | null;
  maxDpr?: number;
  onTelemetry?: (telemetry: RubyStudioTelemetry) => void;
  onLoadError?: (message: string) => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

interface DownloadProgressState {
  phase: 'downloading' | 'parsing' | 'ready' | 'error';
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  errorMessage: string | null;
}

const TEXTURE_MATERIAL_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
  'alphaMap',
  'bumpMap',
  'envMap',
  'lightMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
] as const;

function disposeMaterial(material: THREE.Material): void {
  const record = material as unknown as Record<string, unknown>;
  for (const key of TEXTURE_MATERIAL_KEYS) {
    const candidate = record[key];
    if (candidate instanceof THREE.Texture) {
      candidate.dispose();
    }
  }
  material.dispose();
}

function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (node instanceof THREE.Mesh) {
      node.geometry?.dispose();
      if (Array.isArray(node.material)) {
        for (const mat of node.material) {
          disposeMaterial(mat);
        }
      } else if (node.material) {
        disposeMaterial(node.material);
      }
    }
  });
}

function enhancePbrMaterials(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.castShadow = true;
    node.receiveShadow = true;

    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of materials) {
      if (
        !(mat instanceof THREE.MeshStandardMaterial) &&
        !(mat instanceof THREE.MeshPhysicalMaterial)
      ) {
        continue;
      }

      const name = mat.name.toLowerCase();
      if (name.includes('wheel') || name.includes('tire') || name.includes('rubber')) {
        mat.envMapIntensity = 0.72;
        mat.roughness = Math.max(mat.roughness, 0.65);
      } else if (mat.transparent || name.includes('glass') || name.includes('window')) {
        mat.envMapIntensity = 1.55;
        mat.roughness = Math.min(Math.max(mat.roughness, 0.06), 0.18);
      } else if (mat.roughness <= 0.05 && mat.metalness < 0.1) {
        // Gloss dark trim or tinted glass: keep realistic studio reflections without mirror artifacts
        mat.envMapIntensity = 1.45;
        mat.roughness = 0.08;
      } else {
        // Bodywork paint & structural metal: preserve original textures/UVs and lift studio reflections
        mat.envMapIntensity = 1.32;
      }
      mat.needsUpdate = true;
    }
  });
}

function countMeshTriangles(root: THREE.Object3D): number {
  let triangles = 0;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const geom = obj.geometry;
    if (!geom) return;
    if (geom.index) {
      triangles += Math.floor(geom.index.count / 3);
    } else {
      const pos = geom.getAttribute('position');
      if (pos) {
        triangles += Math.floor(pos.count / 3);
      }
    }
  });
  return triangles;
}

function normalizeAndGroundVehicle(gltfScene: THREE.Group): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.name = 'RubyStudioNormalizedVehicle';
  wrapper.add(gltfScene);

  wrapper.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(wrapper);
  const rawSize = rawBox.getSize(new THREE.Vector3());

  // Align the vehicle's longitudinal axis along Z when the source model lies along X
  if (rawSize.x > rawSize.z * 1.15) {
    gltfScene.rotation.y += Math.PI / 2;
    wrapper.updateMatrixWorld(true);
  }

  const alignedBox = new THREE.Box3().setFromObject(wrapper);
  const alignedSize = alignedBox.getSize(new THREE.Vector3());
  const longestHorizontal = Math.max(alignedSize.x, alignedSize.z, 0.001);
  const uniformScale = CAMERA_LIMITS.targetModelLength / longestHorizontal;

  wrapper.scale.setScalar(uniformScale);
  wrapper.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(wrapper);
  const scaledCenter = scaledBox.getCenter(new THREE.Vector3());

  wrapper.position.set(-scaledCenter.x, -scaledBox.min.y, -scaledCenter.z);
  wrapper.updateMatrixWorld(true);

  enhancePbrMaterials(wrapper);
  return wrapper;
}

function EnvironmentReadyNotifier() {
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    invalidate();
  }, [invalidate]);
  return null;
}

interface CameraRigProps {
  preset: GarageCameraPreset;
  presetRevision: number;
  keyboardNudge: KeyboardAzimuthNudge | null;
}

function CameraRig({ preset, presetRevision, keyboardNudge }: CameraRigProps) {
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const getThree = useThree((state) => state.get);

  const transitionRef = useRef<{
    active: boolean;
    startedAt: number;
    durationMs: number;
    fromPos: THREE.Vector3;
    toPos: THREE.Vector3;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    fromFov: number;
    toFov: number;
  } | null>(null);

  const hasMountedRef = useRef(false);

  // Trigger smooth (or instant when reduced motion) camera preset transition
  useEffect(() => {
    const { camera, invalidate, size } = getThree();
    const config = getCameraPresetConfig(preset);
    const controls = controlsRef.current;
    const toTarget = new THREE.Vector3(...config.target);
    const basePos = new THREE.Vector3(...config.position);
    const aspect = size.width / Math.max(1, size.height);
    const portraitScale =
      aspect < 1.05 ? Math.min(1.55, 1.18 / Math.max(0.65, aspect)) : 1;
    const toPos = toTarget
      .clone()
      .add(basePos.sub(toTarget).multiplyScalar(portraitScale));

    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      camera.position.copy(toPos);
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = config.fov;
        camera.updateProjectionMatrix();
      }
      if (controls) {
        controls.target.copy(toTarget);
        controls.update();
      } else {
        camera.lookAt(toTarget);
      }
      invalidate();
      return;
    }

    if (prefersReducedMotion()) {
      transitionRef.current = null;
      camera.position.copy(toPos);
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.fov = config.fov;
        camera.updateProjectionMatrix();
      }
      if (controls) {
        controls.target.copy(toTarget);
        controls.update();
      } else {
        camera.lookAt(toTarget);
      }
      invalidate();
      return;
    }

    const fromTarget = controls
      ? controls.target.clone()
      : new THREE.Vector3(...config.target);

    transitionRef.current = {
      active: true,
      startedAt: performance.now(),
      durationMs: CAMERA_LIMITS.presetTransitionDurationMs,
      fromPos: camera.position.clone(),
      toPos,
      fromTarget,
      toTarget,
      fromFov: camera instanceof THREE.PerspectiveCamera ? camera.fov : config.fov,
      toFov: config.fov,
    };
    invalidate();
  }, [preset, presetRevision, getThree]);

  // Keyboard azimuth rotation (ArrowLeft / ArrowRight)
  useEffect(() => {
    if (!keyboardNudge) return;
    const controls = controlsRef.current;
    if (!controls) return;
    const { camera, invalidate } = getThree();

    transitionRef.current = null;
    const offset = camera.position.clone().sub(controls.target);
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), keyboardNudge.deltaRad);
    camera.position.copy(controls.target).add(offset);
    controls.update();
    invalidate();
  }, [keyboardNudge, getThree]);

  const handleControlStart = useCallback(() => {
    // User pointer/touch orbit always interrupts active preset transition immediately
    transitionRef.current = null;
  }, []);

  useFrame((state) => {
    const tr = transitionRef.current;
    if (!tr || !tr.active) return;

    const activeCamera = state.camera;
    const elapsed = performance.now() - tr.startedAt;
    const rawT = Math.min(Math.max(elapsed / tr.durationMs, 0), 1);
    const eased = 1 - Math.pow(1 - rawT, 3);

    activeCamera.position.lerpVectors(tr.fromPos, tr.toPos, eased);

    if (activeCamera instanceof THREE.PerspectiveCamera) {
      activeCamera.fov = THREE.MathUtils.lerp(tr.fromFov, tr.toFov, eased);
      activeCamera.updateProjectionMatrix();
    }

    const controls = controlsRef.current;
    if (controls) {
      controls.target.lerpVectors(tr.fromTarget, tr.toTarget, eased);
      controls.update();
    } else {
      activeCamera.lookAt(tr.toTarget);
    }

    if (rawT >= 1) {
      tr.active = false;
      transitionRef.current = null;
    } else {
      state.invalidate();
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={CAMERA_LIMITS.dampingFactor}
      enablePan={false}
      minDistance={CAMERA_LIMITS.minDistance}
      maxDistance={Math.max(CAMERA_LIMITS.maxDistance, 10.5)}
      minPolarAngle={CAMERA_LIMITS.minPolarAngle}
      maxPolarAngle={CAMERA_LIMITS.maxPolarAngle}
      onStart={handleControlStart}
    />
  );
}

interface TelemetryProbeProps {
  fileSizeBytes: number;
  loadTimeMs: number | null;
  rendererName: string | null;
  modelReadyRevision: number;
  modelTriangles: number;
  onTelemetry?: (telemetry: RubyStudioTelemetry) => void;
}

function TelemetryProbe({
  fileSizeBytes,
  loadTimeMs,
  rendererName,
  modelReadyRevision,
  modelTriangles,
  onTelemetry,
}: TelemetryProbeProps) {
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  const lastFrameTimeRef = useRef<number | null>(null);
  const frameDeltasRef = useRef<number[]>([]);
  const lastEmitRef = useRef<number>(0);

  useEffect(() => {
    frameDeltasRef.current = [];
    lastFrameTimeRef.current = null;
    lastEmitRef.current = 0;

    if (modelReadyRevision <= 0) return;
    // Schedule two post-mount render frames so gl.info.render reflects the loaded GLB mesh triangles
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      invalidate();
      raf2 = window.requestAnimationFrame(() => {
        invalidate();
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [modelReadyRevision, invalidate]);

  useFrame(() => {
    if (!onTelemetry) return;

    const now = performance.now();
    const prev = lastFrameTimeRef.current;
    lastFrameTimeRef.current = now;

    if (prev !== null) {
      const dt = now - prev;
      // Only record active animation/orbit frame intervals (< 250ms); idle pauses in frameloop="demand" are excluded
      if (dt > 0 && dt < 250) {
        frameDeltasRef.current.push(dt);
        if (frameDeltasRef.current.length > 24) {
          frameDeltasRef.current.shift();
        }
      }
    }

    if (now - lastEmitRef.current < 320 && lastEmitRef.current !== 0) {
      return;
    }
    lastEmitRef.current = now;

    let measuredFps: number | null = null;
    if (frameDeltasRef.current.length >= 2) {
      const avgDelta =
        frameDeltasRef.current.reduce((acc, v) => acc + v, 0) / frameDeltasRef.current.length;
      if (avgDelta > 0) {
        measuredFps = Math.round(1000 / avgDelta);
      }
    }

    onTelemetry({
      fps: measuredFps,
      triangles: Math.max(gl.info.render.triangles, modelTriangles),
      drawCalls: gl.info.render.calls,
      loadTimeMs,
      rendererName,
      fileSizeBytes,
    });
  });

  return null;
}

interface VehicleStageContentProps {
  asset: Homologated3dAssetMetadata;
  preset: GarageCameraPreset;
  presetRevision: number;
  keyboardNudge: KeyboardAzimuthNudge | null;
  rendererName: string | null;
  onProgress: (state: DownloadProgressState) => void;
  onTelemetry?: (telemetry: RubyStudioTelemetry) => void;
  onLoadError?: (message: string) => void;
}

function VehicleStageContent({
  asset,
  preset,
  presetRevision,
  keyboardNudge,
  rendererName,
  onProgress,
  onTelemetry,
  onLoadError,
}: VehicleStageContentProps) {
  const invalidate = useThree((state) => state.invalidate);
  const [loadedModel, setLoadedModel] = useState<{
    key: string;
    group: THREE.Group;
    loadTimeMs: number;
    triangles: number;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let activeGroup: THREE.Group | null = null;
    const abortController = new AbortController();
    const timeoutId = window.setTimeout(() => abortController.abort(), 45_000);
    const startedAt = performance.now();

    onProgress({
      phase: 'downloading',
      loadedBytes: 0,
      totalBytes: asset.fileSizeBytes,
      percent: 0,
      errorMessage: null,
    });

    async function loadGlb() {
      try {
        if (
          !asset.modelUrl.startsWith('/assets/3d/') ||
          !asset.hdriUrl.startsWith('/assets/3d/')
        ) {
          throw new Error('Origem do ativo 3D fora do manifesto local homologado.');
        }

        const response = await fetch(asset.modelUrl, {
          signal: abortController.signal,
          cache: 'force-cache',
        });

        if (!response.ok) {
          throw new Error(`Falha ao baixar modelo 3D (HTTP ${response.status}).`);
        }

        const headerLength = Number(response.headers.get('content-length') ?? '0');
        const totalBytes =
          Number.isFinite(headerLength) && headerLength > 0 ? headerLength : asset.fileSizeBytes;

        let arrayBuffer: ArrayBuffer;

        if (response.body) {
          const reader = response.body.getReader();
          const chunks: Uint8Array[] = [];
          let receivedBytes = 0;

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (cancelled) {
              reader.cancel().catch(() => undefined);
              return;
            }
            if (value) {
              chunks.push(value);
              receivedBytes += value.byteLength;
              const pct =
                totalBytes > 0 ? Math.min(99, Math.round((receivedBytes / totalBytes) * 100)) : 0;
              onProgress({
                phase: 'downloading',
                loadedBytes: receivedBytes,
                totalBytes,
                percent: pct,
                errorMessage: null,
              });
            }
          }

          const merged = new Uint8Array(receivedBytes);
          let offset = 0;
          for (const chunk of chunks) {
            merged.set(chunk, offset);
            offset += chunk.byteLength;
          }
          arrayBuffer = merged.buffer;
        } else {
          arrayBuffer = await response.arrayBuffer();
        }

        if (cancelled) return;

        onProgress({
          phase: 'parsing',
          loadedBytes: totalBytes,
          totalBytes,
          percent: 100,
          errorMessage: null,
        });

        const loader = new GLTFLoader();
        const gltf = await new Promise<GLTF>((resolve, reject) => {
          loader.parse(arrayBuffer, '', resolve, (err) => {
            reject(
              err instanceof Error
                ? err
                : new Error('Falha ao interpretar geometria GLB homologada.'),
            );
          });
        });

        if (cancelled) {
          disposeObject3D(gltf.scene);
          return;
        }

        const normalized = normalizeAndGroundVehicle(gltf.scene);
        const triangles = countMeshTriangles(normalized);
        activeGroup = normalized;
        const loadTimeMs = Math.round(performance.now() - startedAt);

        setLoadedModel({
          key: `${asset.assetId}-${asset.checksumSha256.slice(0, 8)}`,
          group: normalized,
          loadTimeMs,
          triangles,
        });

        onProgress({
          phase: 'ready',
          loadedBytes: totalBytes,
          totalBytes,
          percent: 100,
          errorMessage: null,
        });

        // Trigger render on demand for both model placement and 1-frame contact shadow bake
        invalidate();
        window.requestAnimationFrame(() => {
          if (!cancelled) invalidate();
        });
      } catch (err: unknown) {
        if (cancelled) return;
        const message =
          err instanceof DOMException && err.name === 'AbortError'
            ? 'Carregamento do modelo 3D expirou ou foi cancelado.'
            : err instanceof Error
              ? err.message
              : 'Não foi possível carregar o ativo 3D homologado.';
        onProgress({
          phase: 'error',
          loadedBytes: 0,
          totalBytes: asset.fileSizeBytes,
          percent: 0,
          errorMessage: message,
        });
        onLoadError?.(message);
      } finally {
        window.clearTimeout(timeoutId);
      }
    }

    void loadGlb();

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      abortController.abort();
      if (activeGroup) {
        disposeObject3D(activeGroup);
        activeGroup = null;
      }
      setLoadedModel(null);
    };
  }, [
    asset.assetId,
    asset.checksumSha256,
    asset.fileSizeBytes,
    asset.hdriUrl,
    asset.modelUrl,
    invalidate,
    onLoadError,
    onProgress,
  ]);

  const modelReadyRevision = loadedModel ? loadedModel.loadTimeMs : 0;

  return (
    <>
      {/* Obsidian Ruby Studio cyclorama & atmospheric horizon fog */}
      <color attach="background" args={['#0A0C10']} />
      <fog attach="fog" args={['#0A0C10', 9.5, 22]} />

      {/* Local licensed Poly Haven HDRI (CC0 1.0) + sculpted studio softbox Lightformers */}
      <Suspense fallback={null}>
        <Environment
          files={asset.hdriUrl}
          environmentIntensity={0.85}
          resolution={256}
          frames={1}
        >
          {/* Overhead diffused key softbox */}
          <Lightformer
            form="rect"
            intensity={2.15}
            color="#F8F9FB"
            position={[0, 6.2, 1.0]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={[7.5, 3.2, 1]}
          />
          {/* Cool neutral left fill panel */}
          <Lightformer
            form="rect"
            intensity={1.1}
            color="#DEE6F5"
            position={[-6.4, 2.7, 2.0]}
            rotation={[0, Math.PI / 2.2, 0]}
            scale={[6.5, 2.2, 1]}
          />
          {/* Signature subtle Ruby Metallic rim accent */}
          <Lightformer
            form="ring"
            intensity={0.35}
            color="#D1193E"
            position={[5.8, 2.4, -4.4]}
            rotation={[0, -Math.PI / 1.35, 0]}
            scale={3.6}
          />
          {/* Rear contour rim strip */}
          <Lightformer
            form="rect"
            intensity={0.65}
            color="#F3EAED"
            position={[0, 3.5, -6.5]}
            rotation={[0, 0, 0]}
            scale={[6.0, 1.5, 1]}
          />
        </Environment>
        <EnvironmentReadyNotifier />
      </Suspense>

      {/* Studio direct lighting rig for subtle rim separation and crisp grounding */}
      <hemisphereLight args={['#E5E8F0', '#12151C', 0.35]} />
      <directionalLight
        position={[4.5, 7.5, 5.2]}
        intensity={1.15}
        color="#FAFBFD"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0003}
      />
      <pointLight
        position={[-4.2, 2.2, -4.5]}
        intensity={1.35}
        distance={14}
        decay={2}
        color="#D1193E"
      />

      {/* Dark matte cyclorama floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.002, 0]} receiveShadow>
        <circleGeometry args={[18, 64]} />
        <meshStandardMaterial color="#0E1116" roughness={0.78} metalness={0.15} />
      </mesh>

      {/* Hairline Ruby Studio calibration floor ring */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]}>
        <ringGeometry args={[2.38, 2.405, 96]} />
        <meshBasicMaterial color="#D1193E" transparent opacity={0.2} depthWrite={false} />
      </mesh>

      {/* Homologated vehicle mesh + 1-frame baked ContactShadows after GLB mounts */}
      {loadedModel ? (
        <>
          <primitive object={loadedModel.group} />
          <ContactShadows
            key={loadedModel.key}
            position={[0, 0.002, 0]}
            opacity={0.72}
            scale={8.6}
            blur={2.1}
            far={3.5}
            resolution={512}
            frames={1}
            color="#020305"
          />
        </>
      ) : null}

      <CameraRig
        preset={preset}
        presetRevision={presetRevision}
        keyboardNudge={keyboardNudge}
      />

      <TelemetryProbe
        fileSizeBytes={asset.fileSizeBytes}
        loadTimeMs={loadedModel?.loadTimeMs ?? null}
        rendererName={rendererName}
        modelReadyRevision={modelReadyRevision}
        modelTriangles={loadedModel?.triangles ?? 0}
        onTelemetry={onTelemetry}
      />
    </>
  );
}

export default function RubyStudioCanvas({
  asset,
  preset,
  presetRevision = 0,
  keyboardNudge = null,
  maxDpr = 2,
  onTelemetry,
  onLoadError,
  onContextLost,
  onContextRestored,
}: RubyStudioCanvasProps) {
  const [progress, setProgress] = useState<DownloadProgressState>({
    phase: 'downloading',
    loadedBytes: 0,
    totalBytes: asset.fileSizeBytes,
    percent: 0,
    errorMessage: null,
  });
  const [contextLost, setContextLost] = useState(false);
  const [rendererName, setRendererName] = useState<string | null>(null);
  const canvasDomRef = useRef<HTMLCanvasElement | null>(null);

  const cappedDpr = useMemo(() => Math.min(Math.max(maxDpr, 1), 2), [maxDpr]);
  const initialCamera = useMemo(() => getCameraPresetConfig('Perspectiva'), []);

  const handleProgress = useCallback((next: DownloadProgressState) => {
    setProgress(next);
  }, []);

  useEffect(() => {
    const domEl = canvasDomRef.current;
    if (!domEl) return;

    const handleLost = (event: Event) => {
      event.preventDefault();
      setContextLost(true);
      onContextLost?.();
    };

    const handleRestored = () => {
      setContextLost(false);
      onContextRestored?.();
    };

    domEl.addEventListener('webglcontextlost', handleLost, false);
    domEl.addEventListener('webglcontextrestored', handleRestored, false);

    return () => {
      domEl.removeEventListener('webglcontextlost', handleLost, false);
      domEl.removeEventListener('webglcontextrestored', handleRestored, false);
    };
  }, [onContextLost, onContextRestored, rendererName]);

  const isLoading = progress.phase === 'downloading' || progress.phase === 'parsing';

  return (
    <div className="relative h-full w-full select-none bg-[#0A0C10]">
      <Canvas
        shadows
        frameloop="demand"
        dpr={[1, cappedDpr]}
        camera={{
          position: [...initialCamera.position],
          fov: initialCamera.fov,
          near: 0.1,
          far: 80,
        }}
        gl={{
          antialias: true,
          alpha: false,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.08,
        }}
        onCreated={({ gl }) => {
          gl.outputColorSpace = THREE.SRGBColorSpace;
          canvasDomRef.current = gl.domElement;

          try {
            const rawGl = gl.getContext();
            const debugExt = rawGl.getExtension('WEBGL_debug_renderer_info');
            const name = debugExt
              ? rawGl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL)
              : rawGl.getParameter(rawGl.RENDERER);
            if (typeof name === 'string' && name.trim().length > 0) {
              setRendererName(name.trim());
            } else {
              setRendererName('WebGL');
            }
          } catch {
            setRendererName('WebGL');
          }
        }}
      >
        <VehicleStageContent
          asset={asset}
          preset={preset}
          presetRevision={presetRevision}
          keyboardNudge={keyboardNudge}
          rendererName={rendererName}
          onProgress={handleProgress}
          onTelemetry={onTelemetry}
          onLoadError={onLoadError}
        />
      </Canvas>

      {/* Honest real-byte GLB download & parse progress overlay */}
      {isLoading ? (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#0A0C10]/82 px-6 text-center backdrop-blur-[3px]"
        >
          <div className="w-full max-w-xs space-y-2.5 rounded-[14px] border border-white/[0.1] bg-[#12161C]/95 p-4 shadow-2xl">
            <div className="flex items-center justify-between text-[11px] font-medium text-[#F2F1F0]">
              <span>
                {progress.phase === 'parsing'
                  ? 'Preparando geometria PBR…'
                  : 'Carregando modelo 3D…'}
              </span>
              <span className="font-mono text-[#DC7387] tabular-nums">{progress.percent}%</span>
            </div>

            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#8C1025] to-[#D1193E] transition-[width] duration-[150ms] ease-out"
                style={{ width: `${Math.max(4, progress.percent)}%` }}
              />
            </div>

            <div className="flex items-center justify-between font-mono text-[10px] text-[#A5A9B1] tabular-nums">
              <span>{asset.title}</span>
              <span>
                {formatAssetSizeMb(progress.loadedBytes)} / {formatAssetSizeMb(progress.totalBytes)}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {/* WebGL context-lost recovery notice */}
      {contextLost ? (
        <div
          role="alert"
          className="absolute inset-0 z-30 flex items-center justify-center bg-[#0A0C10]/90 px-6 text-center"
        >
          <div className="max-w-sm space-y-2 rounded-[14px] border border-[#F59E0B]/35 bg-[#171C24] p-4">
            <p className="font-[family-name:var(--font-display)] text-sm font-semibold text-[#F2F1F0]">
              Contexto WebGL interrompido
            </p>
            <p className="text-xs text-[#A5A9B1] leading-relaxed">
              A GPU suspendeu o contexto 3D temporariamente. Aguardando restauração automática ou
              alterne para o modo fotográfico sem perder seus dados da garagem.
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

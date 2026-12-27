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

/**
 * Centralized Three.js automotive studio lighting & material palette
 * (synchronized with RPM obsidian + metallic Ruby art direction; Tailwind classes do not apply inside WebGL).
 */
const STUDIO_3D_PALETTE = {
  cycloramaBg: '#090A0C',
  floorSatin: '#0F1218',
  floorOuter: '#0B0D11',
  turntableOuterMatte: '#3A3F49',
  rubyRimAccent: '#C8183A',
  rubyRingAccent: '#D45368',
  platinumRingAccent: '#E2E4EA',
  keyLightWarmWhite: '#FBFBFD',
  coolFillLeft: '#D6E2F5',
  warmKickRight: '#EDE6E9',
  rearContourNeutral: '#F4ECEF',
  hemiSky: '#E6EAF2',
  hemiGround: '#11141B',
  contactShadow: '#020305',
} as const;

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
        mat.roughness = Math.max(mat.roughness, 0.66);
      } else if (mat.transparent || name.includes('glass') || name.includes('window')) {
        mat.envMapIntensity = 1.62;
        mat.roughness = Math.min(Math.max(mat.roughness, 0.05), 0.16);
      } else if (mat.roughness <= 0.05 && mat.metalness < 0.1) {
        // Gloss dark trim or tinted glass: keep realistic studio reflections without mirror artifacts
        mat.envMapIntensity = 1.5;
        mat.roughness = 0.08;
      } else {
        // Bodywork paint & structural metal: preserve original textures/UVs and lift studio reflections
        mat.envMapIntensity = 1.38;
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

function StudioTurntableStage() {
  const resources = useMemo(() => {
    const innerDiscGeo = new THREE.CircleGeometry(3.22, 72);
    const innerDiscMat = new THREE.MeshStandardMaterial({
      color: STUDIO_3D_PALETTE.floorSatin,
      roughness: 0.3,
      metalness: 0.38,
      envMapIntensity: 0.68,
    });

    const outerFloorGeo = new THREE.CircleGeometry(20, 64);
    const outerFloorMat = new THREE.MeshStandardMaterial({
      color: STUDIO_3D_PALETTE.floorOuter,
      roughness: 0.86,
      metalness: 0.1,
      envMapIntensity: 0.28,
    });

    // Architectural turntable bezel: matte dark-silver anodized ring anchoring every vehicle
    const outerBezelRingGeo = new THREE.RingGeometry(3.16, 3.23, 96);
    const outerBezelRingMat = new THREE.MeshStandardMaterial({
      color: STUDIO_3D_PALETTE.turntableOuterMatte,
      roughness: 0.44,
      metalness: 0.68,
      envMapIntensity: 0.92,
    });

    // Signature Metallic Ruby calibration hairline ring
    const rubyHairlineGeo = new THREE.RingGeometry(2.42, 2.442, 96);
    const rubyHairlineMat = new THREE.MeshBasicMaterial({
      color: STUDIO_3D_PALETTE.rubyRingAccent,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });

    // Subtle outer platinum datum ring framing the turntable footprint
    const platinumDatumGeo = new THREE.RingGeometry(3.32, 3.335, 96);
    const platinumDatumMat = new THREE.MeshBasicMaterial({
      color: STUDIO_3D_PALETTE.platinumRingAccent,
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
    });

    return {
      innerDiscGeo,
      innerDiscMat,
      outerFloorGeo,
      outerFloorMat,
      outerBezelRingGeo,
      outerBezelRingMat,
      rubyHairlineGeo,
      rubyHairlineMat,
      platinumDatumGeo,
      platinumDatumMat,
    };
  }, []);

  useEffect(() => {
    return () => {
      resources.innerDiscGeo.dispose();
      resources.innerDiscMat.dispose();
      resources.outerFloorGeo.dispose();
      resources.outerFloorMat.dispose();
      resources.outerBezelRingGeo.dispose();
      resources.outerBezelRingMat.dispose();
      resources.rubyHairlineGeo.dispose();
      resources.rubyHairlineMat.dispose();
      resources.platinumDatumGeo.dispose();
      resources.platinumDatumMat.dispose();
    };
  }, [resources]);

  return (
    <group name="RubyStudioTurntableStage">
      <mesh
        geometry={resources.innerDiscGeo}
        material={resources.innerDiscMat}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.0012, 0]}
        receiveShadow
      />
      <mesh
        geometry={resources.outerFloorGeo}
        material={resources.outerFloorMat}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.004, 0]}
        receiveShadow
      />
      <mesh
        geometry={resources.outerBezelRingGeo}
        material={resources.outerBezelRingMat}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.001, 0]}
        receiveShadow
      />
      <mesh
        geometry={resources.rubyHairlineGeo}
        material={resources.rubyHairlineMat}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.0014, 0]}
      />
      <mesh
        geometry={resources.platinumDatumGeo}
        material={resources.platinumDatumMat}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.0008, 0]}
      />
    </group>
  );
}

function EnvironmentReadyNotifier() {
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    invalidate();
  }, [invalidate]);
  return null;
}

function shortestAngleDelta(fromRad: number, toRad: number): number {
  let delta = (toRad - fromRad) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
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
    fromSpherical: THREE.Spherical;
    toSpherical: THREE.Spherical;
    thetaDelta: number;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    fromFov: number;
    toFov: number;
  } | null>(null);

  const hasMountedRef = useRef(false);
  const reducedMotion = useMemo(() => prefersReducedMotion(), []);
  // Pre-allocated scratch math objects — ZERO per-frame allocations inside useFrame
  const scratchTargetRef = useRef(new THREE.Vector3());
  const scratchSphericalRef = useRef(new THREE.Spherical());
  const scratchOffsetRef = useRef(new THREE.Vector3());
  const keyboardUpAxisRef = useRef(new THREE.Vector3(0, 1, 0));

  // Trigger smooth spherical orbital (or instant when reduced motion) camera preset transition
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
    const fromOffset = camera.position.clone().sub(fromTarget);
    const toOffset = toPos.clone().sub(toTarget);

    const fromSpherical = new THREE.Spherical().setFromVector3(fromOffset);
    const toSpherical = new THREE.Spherical().setFromVector3(toOffset);

    transitionRef.current = {
      active: true,
      startedAt: performance.now(),
      durationMs: CAMERA_LIMITS.presetTransitionDurationMs,
      fromSpherical,
      toSpherical,
      thetaDelta: shortestAngleDelta(fromSpherical.theta, toSpherical.theta),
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
    scratchOffsetRef.current.copy(camera.position).sub(controls.target);
    scratchOffsetRef.current.applyAxisAngle(keyboardUpAxisRef.current, keyboardNudge.deltaRad);
    camera.position.copy(controls.target).add(scratchOffsetRef.current);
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
    // Weighted quintic-out studio dolly curve (cinematic deceleration, zero overshoot)
    const eased = 1 - Math.pow(1 - rawT, 5);

    const currentTarget = scratchTargetRef.current.lerpVectors(tr.fromTarget, tr.toTarget, eased);
    scratchSphericalRef.current.set(
      THREE.MathUtils.lerp(tr.fromSpherical.radius, tr.toSpherical.radius, eased),
      THREE.MathUtils.lerp(tr.fromSpherical.phi, tr.toSpherical.phi, eased),
      tr.fromSpherical.theta + tr.thetaDelta * eased,
    );
    const nextOffset = scratchOffsetRef.current.setFromSpherical(scratchSphericalRef.current);
    activeCamera.position.copy(currentTarget).add(nextOffset);

    if (activeCamera instanceof THREE.PerspectiveCamera) {
      activeCamera.fov = THREE.MathUtils.lerp(tr.fromFov, tr.toFov, eased);
      activeCamera.updateProjectionMatrix();
    }

    const controls = controlsRef.current;
    if (controls) {
      controls.target.copy(currentTarget);
      controls.update();
    } else {
      activeCamera.lookAt(currentTarget);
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
      enableDamping={!reducedMotion}
      dampingFactor={Math.min(CAMERA_LIMITS.dampingFactor, 0.055)}
      rotateSpeed={0.82}
      zoomSpeed={0.85}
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
      <color attach="background" args={[STUDIO_3D_PALETTE.cycloramaBg]} />
      <fog attach="fog" args={[STUDIO_3D_PALETTE.cycloramaBg, 9.5, 22]} />

      {/* Local licensed Poly Haven HDRI (CC0 1.0) + calibrated automotive photography softboxes */}
      <Suspense fallback={null}>
        <Environment
          files={asset.hdriUrl}
          environmentIntensity={0.92}
          resolution={256}
          frames={1}
        >
          {/* Overhead-front key softbox sculpting hood & roof highlights */}
          <Lightformer
            form="rect"
            intensity={2.45}
            color={STUDIO_3D_PALETTE.keyLightWarmWhite}
            position={[0.4, 6.0, 2.2]}
            rotation={[Math.PI / 2.25, 0, 0]}
            scale={[7.8, 3.2, 1]}
          />
          {/* Secondary overhead spine strip for crisp bodywork reflection line */}
          <Lightformer
            form="rect"
            intensity={1.45}
            color={STUDIO_3D_PALETTE.keyLightWarmWhite}
            position={[0, 5.4, -1.8]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={[5.8, 1.4, 1]}
          />
          {/* Subtle cool lateral fill panel (left) */}
          <Lightformer
            form="rect"
            intensity={1.15}
            color={STUDIO_3D_PALETTE.coolFillLeft}
            position={[-6.5, 2.5, 2.2]}
            rotation={[0, Math.PI / 2.2, 0]}
            scale={[6.8, 2.1, 1]}
          />
          {/* Gentle warm-platinum right kick strip revealing bodywork creases */}
          <Lightformer
            form="rect"
            intensity={0.72}
            color={STUDIO_3D_PALETTE.warmKickRight}
            position={[6.6, 2.2, 1.8]}
            rotation={[0, -Math.PI / 2.15, 0]}
            scale={[5.6, 1.6, 1]}
          />
          {/* Signature subtle Metallic Ruby rear rim accent */}
          <Lightformer
            form="ring"
            intensity={0.56}
            color={STUDIO_3D_PALETTE.rubyRimAccent}
            position={[5.4, 2.2, -4.8]}
            rotation={[0, -Math.PI / 1.35, 0]}
            scale={3.8}
          />
          {/* Rear contour rim strip separating dark bodywork from obsidian cyclorama */}
          <Lightformer
            form="rect"
            intensity={0.86}
            color={STUDIO_3D_PALETTE.rearContourNeutral}
            position={[0, 3.2, -6.6]}
            rotation={[0, 0, 0]}
            scale={[6.4, 1.4, 1]}
          />
        </Environment>
        <EnvironmentReadyNotifier />
      </Suspense>

      {/* Studio 3-point direct lighting rig: soft overhead key + subtle cool fill + Ruby rear rim */}
      <hemisphereLight args={[STUDIO_3D_PALETTE.hemiSky, STUDIO_3D_PALETTE.hemiGround, 0.4]} />
      <directionalLight
        position={[4.2, 8.2, 5.4]}
        intensity={1.25}
        color={STUDIO_3D_PALETTE.keyLightWarmWhite}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0003}
      />
      <pointLight
        position={[-3.6, 2.1, -4.8]}
        intensity={1.65}
        distance={14}
        decay={2}
        color={STUDIO_3D_PALETTE.rubyRimAccent}
      />
      <pointLight
        position={[-5.4, 2.8, 3.2]}
        intensity={0.48}
        distance={15}
        decay={2}
        color={STUDIO_3D_PALETTE.coolFillLeft}
      />

      {/* Architectural studio turntable floor + machined dark-silver bezel + Ruby calibration ring (disposed cleanly on unmount) */}
      <StudioTurntableStage />

      {/* Homologated vehicle mesh + crisp 1-frame baked ContactShadows after GLB mounts */}
      {loadedModel ? (
        <>
          <primitive object={loadedModel.group} />
          <ContactShadows
            key={loadedModel.key}
            position={[0, 0.0022, 0]}
            opacity={0.82}
            scale={8.2}
            blur={1.72}
            far={3.4}
            resolution={512}
            frames={1}
            color={STUDIO_3D_PALETTE.contactShadow}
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
    <div className="relative h-full w-full select-none bg-rpm-bg">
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
          toneMappingExposure: 1.06,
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
          className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center bg-rpm-bg/84 px-6 text-center backdrop-blur-[3px]"
        >
          <div className="w-full max-w-xs space-y-2.5 rounded-[14px] border border-white/[0.11] bg-rpm-surface/95 p-4 shadow-2xl">
            <div className="flex items-center justify-between text-[11px] font-medium text-rpm-text">
              <span>
                {progress.phase === 'parsing'
                  ? 'Preparando geometria PBR…'
                  : 'Carregando modelo 3D…'}
              </span>
              <span className="font-mono text-rpm-ruby-text tabular-nums">{progress.percent}%</span>
            </div>

            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-rpm-ruby to-rpm-ruby-light transition-[width] duration-[150ms] ease-out"
                style={{ width: `${Math.max(4, progress.percent)}%` }}
              />
            </div>

            <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-rpm-secondary tabular-nums">
              <span className="truncate">{asset.title}</span>
              <span className="shrink-0">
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
          className="absolute inset-0 z-30 flex items-center justify-center bg-rpm-bg/92 px-6 text-center"
        >
          <div className="max-w-sm space-y-2 rounded-[14px] border border-rpm-warning/35 bg-rpm-raised p-4">
            <p className="font-[family-name:var(--font-display)] text-sm font-semibold text-rpm-text">
              Contexto WebGL interrompido
            </p>
            <p className="text-xs text-rpm-secondary leading-relaxed">
              A GPU suspendeu o contexto 3D temporariamente. Aguardando restauração automática ou
              alterne para o modo fotográfico sem perder seus dados.
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

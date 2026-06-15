import { useRef, useMemo, useCallback, useEffect, useState } from 'react';
import { Canvas, useThree, useFrame, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls, Stars, Html } from '@react-three/drei';
import * as THREE from 'three';
import { useAppState } from '../store/AppContext';
import type { RawMemory, InsightMemory } from '../types';
import { isMemoryInCategory } from '../utils/navUtils';
import { computeTideLevel } from '../utils/valueUtils';
import { EMOTION_COLORS, Z_INDEX } from '../types';
import SpiralPathLines from './SpiralPathLines';
import { getRawMemoryColor, getRawMemoryLabel } from '../utils/spiralLinesUtils';

function createGlowTexture(): THREE.Texture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.Texture();
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.3, 'rgba(255,255,255,0.6)');
  gradient.addColorStop(0.7, 'rgba(255,255,255,0.15)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

const glowTexture = createGlowTexture();
let currentViewMode: string = '3d';
let orbitControlsRef: any = null;

function hashCode(s: string): number {
  let hash = 0;
  for (let i = 0; i < s.length; i++) {
    const chr = s.charCodeAt(i);
    hash = ((hash << 5) - hash) + chr;
    hash |= 0;
  }
  return hash;
}

function getNavPosition(mem: RawMemory, category?: string | null, subCategory?: string | null): [number, number, number] {
  const seed = mem.id + (category || 'default') + (subCategory || '');
  const h = Math.abs(hashCode(seed));

  if (currentViewMode === '2d') {
    const progress = ((h % 10000) / 10000);
    const radius = 1.5 + 4.5 * progress;

    const turns = 3;
    const scatter = 0.08 * (2 * ((Math.floor(h / 100000) % 10000) / 10000) - 1);
    const theta = turns * 2 * Math.PI * progress + scatter;

    return [
      radius * Math.cos(theta),
      0,
      radius * Math.sin(theta),
    ];
  }

  const y = -3 + 6 * ((h % 10000) / 10000);

  const baseRadius = 3.5;
  const radiusJitter = 0.4 * (2 * ((Math.floor(h / 100000) % 10000) / 10000) - 1);
  const radius = baseRadius + radiusJitter;

  const turns = 3;
  const angleJitter = 0.15 * (2 * ((Math.floor(h / 1000000) % 10000) / 10000) - 1);
  const theta = ((y + 3) / 6) * turns * 2 * Math.PI + angleJitter;

  return [
    radius * Math.cos(theta),
    y,
    radius * Math.sin(theta),
  ];
}

function getInsightNavPosition(ins: InsightMemory, category?: string | null, subCategory?: string | null): [number, number, number] {
  const seed = ins.id + (category || 'default') + (subCategory || '');
  const h = Math.abs(hashCode(seed));

  if (currentViewMode === '2d') {
    const progress = ((h % 10000) / 10000);
    const radius = 2.2 + 3.8 * progress;

    const turns = 3;
    const scatter = 0.08 * (2 * ((Math.floor(h / 100000) % 10000) / 10000) - 1);
    const theta = turns * 2 * Math.PI * progress + scatter + 0.2;

    return [
      radius * Math.cos(theta),
      0.3,
      radius * Math.sin(theta),
    ];
  }

  const y = -3 + 6 * ((h % 10000) / 10000);

  const baseRadius = 4.3;
  const radiusJitter = 0.3 * (2 * ((Math.floor(h / 100000) % 10000) / 10000) - 1);
  const radius = baseRadius + radiusJitter;

  const turns = 3;
  const angleJitter = 0.15 * (2 * ((Math.floor(h / 1000000) % 10000) / 10000) - 1);
  const theta = ((y + 3) / 6) * turns * 2 * Math.PI + angleJitter + 0.3;

  return [
    radius * Math.cos(theta),
    y,
    radius * Math.sin(theta),
  ];
}


type Theme = 'dark' | 'light';

function ParticleCloud({ theme }: { theme: Theme }) {
  const { rawMemories, navCategory, navSubCategory, selectMemory, hideRawOnly, searchQuery, timeRangeFilter, tagFilter, similarMemoryIds, traceHighlightIds, viewMode } = useAppState();
  const visibleRef = useRef<RawMemory[]>([]);
  const isLight = theme === 'light';

  const visible = useMemo(() => {
    let result: RawMemory[];
    if (!navCategory) {
      result = rawMemories.filter(m => m.type === 'raw') as RawMemory[];
    } else {
      result = rawMemories.filter(m => isMemoryInCategory(m, navCategory, navSubCategory) && m.type === 'raw') as RawMemory[];
    }
    if (tagFilter.length > 0) {
      result = result.filter(m => m.tags && tagFilter.some(t => m.tags!.includes(t)));
    }
    visibleRef.current = result;
    return result;
  }, [rawMemories, navCategory, navSubCategory, tagFilter]);

  const { positions, colors, sizes, filteredMems } = useMemo(() => {
    let mems = visible;
    if (timeRangeFilter) {
      mems = mems.filter(m => {
        const ts = m.dimensions.temporal.timestamp;
        return ts >= timeRangeFilter[0] && ts <= timeRangeFilter[1];
      });
    }

    const pos = new Float32Array(mems.length * 3);
    const col = new Float32Array(mems.length * 3);
    const sz = new Float32Array(mems.length);

    mems.forEach((m, i) => {
      const p = getNavPosition(m, navCategory, navSubCategory);
      pos[i * 3] = p[0];
      pos[i * 3 + 1] = p[1];
      pos[i * 3 + 2] = p[2];

      const c = new THREE.Color(m.color);

      if (isLight) {
        c.multiplyScalar(0.7);
        col[i * 3] = Math.min(c.r, 0.9);
        col[i * 3 + 1] = Math.min(c.g, 0.9);
        col[i * 3 + 2] = Math.min(c.b, 0.9);
      } else {
        col[i * 3] = c.r;
        col[i * 3 + 1] = c.g;
        col[i * 3 + 2] = c.b;
      }
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const haystack = `${m.id} ${m.label} ${m.summary}`.toLowerCase();
        const matches = q.split(/\s+/).filter(Boolean).every(kw => haystack.includes(kw));
        if (!matches) {
          col[i * 3] *= 0.2;
          col[i * 3 + 1] *= 0.2;
          col[i * 3 + 2] *= 0.2;
        }
      }

      // Similar memory highlight
      if (similarMemoryIds.length > 0) {
        if (similarMemoryIds.includes(m.id)) {
          col[i * 3] = Math.min(col[i * 3] * 1.5, 1);
          col[i * 3 + 1] = Math.min(col[i * 3 + 1] * 1.5, 1);
          col[i * 3 + 2] = Math.min(col[i * 3 + 2] * 1.5, 1);
        } else {
          col[i * 3] *= 0.15;
          col[i * 3 + 1] *= 0.15;
          col[i * 3 + 2] *= 0.15;
        }
      }

      // Trace highlight
      if (traceHighlightIds.length > 0) {
        if (traceHighlightIds.includes(m.id)) {
          col[i * 3] = Math.min(col[i * 3] * 1.3 + 0.2, 1);
          col[i * 3 + 1] = Math.min(col[i * 3 + 1] * 0.8, 1);
          col[i * 3 + 2] = Math.min(col[i * 3 + 2] * 1.5, 1);
        } else {
          col[i * 3] *= 0.2;
          col[i * 3 + 1] *= 0.2;
          col[i * 3 + 2] *= 0.2;
        }
      }

      const importance = m.dimensions.value.importance;
      const baseSize = 0.2 + importance * 0.6;
      const jitter = 0.8 + Math.random() * 0.4;
      const similarBoost = similarMemoryIds.includes(m.id) ? 1.8 : 1;
      const traceBoost = traceHighlightIds.includes(m.id) ? 1.5 : 1;

      const tideResult = computeTideLevel(m);
      const tideMultiplier = 0.8 + tideResult.tideLevel * 0.4;

      if (tideResult.status === 'high') {
        col[i * 3] = Math.min(col[i * 3] + 0.05, 1);
        col[i * 3 + 1] = Math.min(col[i * 3 + 1] + 0.1, 1);
        col[i * 3 + 2] = Math.min(col[i * 3 + 2] + 0.15, 1);
      } else if (tideResult.status === 'critical') {
        col[i * 3] *= 0.85;
        col[i * 3 + 1] *= 0.85;
        col[i * 3 + 2] *= 0.85;
      }

      const privacy = m.dimensions.value.privacyLevel;
      if (privacy === '仅自己') {
        col[i * 3] = col[i * 3] * 0.5 + 0.3;
        col[i * 3 + 1] = col[i * 3 + 1] * 0.5 + 0.3;
        col[i * 3 + 2] = col[i * 3 + 2] * 0.5 + 0.3;
      } else if (privacy === '加密') {
        col[i * 3] *= 0.15;
        col[i * 3 + 1] *= 0.15;
        col[i * 3 + 2] *= 0.15;
      }

      sz[i] = baseSize * jitter * (m.dimensions.narrative.isMilestone ? 1.5 : 1) * similarBoost * tideMultiplier * traceBoost;
    });

    return { positions: pos, colors: col, sizes: sz, filteredMems: mems };
  }, [visible, navCategory, navSubCategory, isLight, searchQuery, timeRangeFilter, similarMemoryIds, traceHighlightIds, viewMode]);

  if (hideRawOnly) return null;

  const pointsObj = useMemo(() => {
    if (positions.length === 0) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('size', new THREE.Float32BufferAttribute(sizes, 1));

    const material = new THREE.PointsMaterial({
      size: isLight ? 0.5 : 0.45,
      map: glowTexture,
      vertexColors: true,
      blending: isLight ? THREE.NormalBlending : THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: isLight ? 0.95 : 0.9,
      sizeAttenuation: true,
    });

    return new THREE.Points(geometry, material);
  }, [positions, colors, sizes, isLight]);

  if (!pointsObj) return null;

  const particleCount = positions.length / 3;

  return (
    <group>
      <primitive object={pointsObj} />
      {Array.from({ length: particleCount }).map((_, i) => (
        <mesh
          key={i}
          position={[positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]}
          onClick={(e: ThreeEvent<MouseEvent>) => {
            e.stopPropagation();
            if (i >= 0 && i < filteredMems.length) {
              selectMemory(filteredMems[i]);
            }
          }}
        >
          <sphereGeometry args={[0.2, 8, 8]} />
          <meshBasicMaterial transparent opacity={0} depthTest={false} />
        </mesh>
      ))}
    </group>
  );
}

function InsightRings({ theme }: { theme: Theme }) {
  const { insightMemories, rawMemories, navCategory, navSubCategory, selectMemory, hideInsightOnly, viewMode } = useAppState();
  const isLight = theme === 'light';

  const visibleInsights = useMemo(() => {
    if (!navCategory) return insightMemories;
    const categoryRawIds = new Set(
      rawMemories.filter(m => isMemoryInCategory(m, navCategory, navSubCategory)).map(m => m.id)
    );
    return insightMemories.filter(ins =>
      ins.sourceRawMemoryIds.some(id => categoryRawIds.has(id))
    );
  }, [insightMemories, rawMemories, navCategory, navSubCategory]);

  const handleInsightClick = useCallback((insight: InsightMemory) => (event: any) => {
    event.stopPropagation();
    event.nativeEvent?.stopPropagation();
    selectMemory(insight);
  }, [selectMemory]);

  if (hideInsightOnly) return null;

  const ringColor = isLight ? '#b8860b' : '#ffb800';
  const ringOpacity = isLight ? 0.85 : 0.7;

  return (
    <group key={`rings-${navCategory || 'all'}-${navSubCategory || 'none'}`}>
      {visibleInsights.map(ins => {
        let position: [number, number, number];
        position = getInsightNavPosition(ins, navCategory, navSubCategory);
        const pos = new THREE.Vector3(position[0], position[1], position[2]);
        const sz = ins.size * 0.4;
        return (
          <group key={ins.id}>
            <mesh position={pos} onClick={handleInsightClick(ins)}>
              <sphereGeometry args={[sz * 0.8, 16, 16]} />
              <meshBasicMaterial transparent opacity={0} depthTest={false} />
            </mesh>
            <mesh position={pos}>
              <torusGeometry args={[sz * 0.6, 0.05, 16, 32]} />
              <meshBasicMaterial color={ringColor} transparent opacity={ringOpacity} />
            </mesh>
            <mesh position={pos} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[sz * 0.6, 0.05, 16, 32]} />
              <meshBasicMaterial color={ringColor} transparent opacity={ringOpacity * 0.6} />
            </mesh>
            <mesh position={pos} rotation={[0, 0, Math.PI / 2]}>
              <torusGeometry args={[sz * 0.6, 0.05, 16, 32]} />
              <meshBasicMaterial color={ringColor} transparent opacity={ringOpacity * 0.6} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

function RippleEffect({ theme }: { theme: Theme }) {
  const { selectedMemory, rawMemories, viewMode, navCategory, navSubCategory } = useAppState();
  const isLight = theme === 'light';
  const ringRef = useRef<THREE.Mesh>(null);
  const glowRef = useRef<THREE.Mesh>(null);
  const timeRef = useRef(0);
  const [relatedPositions, setRelatedPositions] = useState<[number, number, number][]>([]);

  useEffect(() => {
    if (!selectedMemory || selectedMemory.type !== 'raw') {
      setRelatedPositions([]);
      return;
    }
    const mem = selectedMemory as RawMemory;
    const storyline = mem.dimensions.narrative.storyline;
    const persons = new Set(mem.dimensions.social.persons);

    const related = rawMemories.filter(m => {
      if (m.id === mem.id) return false;
      if (storyline && m.dimensions.narrative.storyline === storyline) return true;
      if (persons.size > 0 && m.dimensions.social.persons.some(p => persons.has(p))) return true;
      return false;
    }).slice(0, 8);

    setRelatedPositions(related.map(m => getNavPosition(m, navCategory, navSubCategory)));
  }, [selectedMemory, rawMemories, viewMode, navCategory, navSubCategory]);

  useFrame((_, delta) => {
    if (!selectedMemory || selectedMemory.type !== 'raw') return;
    timeRef.current += delta;

    // Pulse the glow sphere
    if (glowRef.current) {
      const scale = 1 + Math.sin(timeRef.current * 3) * 0.2;
      glowRef.current.scale.setScalar(scale);
    }

    // Expand the ring
    if (ringRef.current) {
      const ringScale = 1 + (timeRef.current % 2) * 0.8;
      ringRef.current.scale.setScalar(ringScale);
      const mat = ringRef.current.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0, 0.4 - (timeRef.current % 2) * 0.2);
    }
  });

  if (!selectedMemory || selectedMemory.type !== 'raw') return null;
  const mem = selectedMemory as RawMemory;
  const pos = getNavPosition(mem, navCategory, navSubCategory);
  const position = new THREE.Vector3(pos[0], pos[1], pos[2]);
  const color = isLight ? '#0088cc' : '#00f2ff';

  return (
    <group>
      {/* Glow sphere at selected position */}
      <mesh ref={glowRef} position={position}>
        <sphereGeometry args={[0.15, 16, 16]} />
        <meshBasicMaterial color={color} transparent opacity={0.3} />
      </mesh>

      {/* Expanding ring */}
      <mesh ref={ringRef} position={position} rotation={[Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.3, 0.35, 32]} />
        <meshBasicMaterial color={color} transparent opacity={0.4} side={THREE.DoubleSide} />
      </mesh>

      {/* Ripple dots on related memories */}
      {relatedPositions.map((rp, i) => (
        <mesh key={i} position={new THREE.Vector3(rp[0], rp[1], rp[2])}>
          <sphereGeometry args={[0.08, 8, 8]} />
          <meshBasicMaterial
            color={color}
            transparent
            opacity={0.2 + Math.sin(timeRef.current * 2 + i) * 0.15}
          />
        </mesh>
      ))}
    </group>
  );
}

function SceneLights({ theme }: { theme: Theme }) {
  const isLight = theme === 'light';
  const { rawMemories, navCategory, navSubCategory, viewMode } = useAppState();
  const lightRef = useRef<THREE.PointLight>(null);

  // Compute dominant emotion color
  const dominantColor = useMemo(() => {
    let mems = rawMemories;
    if (navCategory) mems = mems.filter(m => isMemoryInCategory(m, navCategory, navSubCategory));
    if (mems.length === 0) return isLight ? '#ffffff' : '#4488ff';

    const counts: Record<string, number> = {};
    for (const m of mems) {
      const e = m.dimensions.emotional.primary;
      counts[e] = (counts[e] || 0) + 1;
    }
    const top = Object.entries(counts).sort(([, a], [, b]) => b - a)[0]?.[0];
    return EMOTION_COLORS[top as keyof typeof EMOTION_COLORS] || (isLight ? '#ffffff' : '#4488ff');
  }, [rawMemories, navCategory, navSubCategory, isLight]);

  return (
    <>
      <ambientLight intensity={isLight ? 0.9 : 0.6} />
      <pointLight position={[10, 10, 10]} intensity={isLight ? 0.6 : 0.8} color="#ffffff" />
      <pointLight ref={lightRef} position={[-8, -4, -6]} intensity={isLight ? 0.3 : 0.4} color={dominantColor} />
    </>
  );
}

function InteractionLoop() {
  const { invalidate, gl } = useThree();
  const isActiveRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const lastInteractionRef = useRef(0);
  const { currentView, timeRangeFilter } = useAppState();

  const keepAlive = useCallback(() => {
    lastInteractionRef.current = Date.now();
    if (!isActiveRef.current) {
      isActiveRef.current = true;
      invalidate();
    }
  }, [invalidate]);

  useEffect(() => {
    invalidate();
  }, [currentView, invalidate]);

  useEffect(() => {
    invalidate();
  }, [timeRangeFilter, invalidate]);

  useEffect(() => {
    const canvas = gl.domElement;
    canvas.addEventListener('pointerdown', keepAlive);
    canvas.addEventListener('pointermove', keepAlive);
    canvas.addEventListener('wheel', keepAlive);
    window.addEventListener('demo-camera-move', keepAlive);

    return () => {
      canvas.removeEventListener('pointerdown', keepAlive);
      canvas.removeEventListener('pointermove', keepAlive);
      canvas.removeEventListener('wheel', keepAlive);
      window.removeEventListener('demo-camera-move', keepAlive);
      isActiveRef.current = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [gl, keepAlive]);

  return null;
}

function DemoCameraController() {
  const { camera, invalidate } = useThree();
  const animatingRef = useRef(false);
  const angleRef = useRef(0);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const zoomTargetRef = useRef<number | null>(null);

  useEffect(() => {
    const handleMove = (e: any) => {
      if (e.detail?.action === 'rotate') {
        animatingRef.current = true;
        if (timeoutRef.current) clearTimeout(timeoutRef.current);
        timeoutRef.current = setTimeout(() => {
          animatingRef.current = false;
        }, 5000);
        invalidate();
      } else if (e.detail?.action === 'zoom-out') {
        // Zoom out so all particles are visible (move camera further away)
        zoomTargetRef.current = 12;
        invalidate();
      }
    };
    window.addEventListener('demo-camera-move', handleMove);
    return () => {
      window.removeEventListener('demo-camera-move', handleMove);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [invalidate]);

  useFrame(() => {
    if (animatingRef.current) {
      angleRef.current += 0.005;
      const radius = 8;
      camera.position.x = THREE.MathUtils.lerp(camera.position.x, Math.sin(angleRef.current) * radius, 0.05);
      camera.position.z = THREE.MathUtils.lerp(camera.position.z, Math.cos(angleRef.current) * radius, 0.05);
      camera.lookAt(0, 0, 0);
      invalidate();
    }
    // Smooth zoom out animation
    if (zoomTargetRef.current !== null) {
      const currentDist = camera.position.length();
      const target = zoomTargetRef.current;
      if (Math.abs(currentDist - target) > 0.1) {
        const newDist = THREE.MathUtils.lerp(currentDist, target, 0.03);
        camera.position.normalize().multiplyScalar(newDist);
        camera.lookAt(0, 0, 0);
        invalidate();
      } else {
        zoomTargetRef.current = null;
      }
    }
  });

  return null;
}

function CameraFlyTo() {
  const { selectedMemory, viewMode, navCategory, navSubCategory } = useAppState();
  const { camera, invalidate } = useThree();
  const targetPos = useRef(new THREE.Vector3(0, 0, 0));
  const flyTarget = useRef(new THREE.Vector3(0, 0, 0));
  const isAnimating = useRef(false);
  const is2D = viewMode === '2d';

  useEffect(() => {
    if (!selectedMemory || !orbitControlsRef) {
      isAnimating.current = false;
      return;
    }
    const mem = selectedMemory;
    let pos: [number, number, number];
    if (mem.type === 'raw') {
      pos = getNavPosition(mem as RawMemory, navCategory, navSubCategory);
    } else {
      pos = getInsightNavPosition(mem as InsightMemory, navCategory, navSubCategory);
    }
    targetPos.current.set(pos[0], pos[1], pos[2]);

    if (is2D) {
      flyTarget.current.set(pos[0], 8, pos[2]);
    } else {
      const dir = new THREE.Vector3(pos[0], pos[1], pos[2]).sub(camera.position).normalize();
      flyTarget.current.set(pos[0], pos[1], pos[2]).sub(dir.multiplyScalar(3));
    }
    isAnimating.current = true;
    invalidate();
  }, [selectedMemory, invalidate, viewMode, navCategory, navSubCategory]);

  useFrame(() => {
    if (!isAnimating.current || !orbitControlsRef) return;
    const ctrl = orbitControlsRef;
    const dist = ctrl.target.distanceTo(targetPos.current);
    if (dist < 0.1) {
      isAnimating.current = false;
      return;
    }
    camera.position.lerp(flyTarget.current, 0.04);
    ctrl.target.lerp(targetPos.current, 0.04);
    ctrl.update();
    invalidate();
  });

  return null;
}

function SearchFlyTo() {
  const { rawMemories, insightMemories, searchQuery, navCategory, navSubCategory, viewMode } = useAppState();
  const { camera, invalidate } = useThree();
  const isAnimating = useRef(false);
  const targetPos = useRef(new THREE.Vector3(0, 0, 0));
  const flyTarget = useRef(new THREE.Vector3(0, 0, 0));
  const is2D = viewMode === '2d';

  useEffect(() => {
    if (!searchQuery || !orbitControlsRef) {
      isAnimating.current = false;
      return;
    }

    const q = searchQuery.toLowerCase();
    const keywords = q.split(/\s+/).filter(Boolean);
    if (keywords.length === 0) {
      isAnimating.current = false;
      return;
    }

    const matchingPositions: THREE.Vector3[] = [];

    rawMemories.forEach(m => {
      if (m.type !== 'raw') return;
      const haystack = `${m.id} ${m.label} ${m.summary}`.toLowerCase();
      if (!keywords.every(kw => haystack.includes(kw))) return;
      const pos = getNavPosition(m, navCategory, navSubCategory);
      matchingPositions.push(new THREE.Vector3(pos[0], pos[1], pos[2]));
    });

    insightMemories.forEach(ins => {
      const haystack = `${ins.id} ${ins.statement} ${ins.description}`.toLowerCase();
      if (!keywords.every(kw => haystack.includes(kw))) return;
      const pos = getInsightNavPosition(ins, navCategory, navSubCategory);
      matchingPositions.push(new THREE.Vector3(pos[0], pos[1], pos[2]));
    });

    if (matchingPositions.length === 0) {
      isAnimating.current = false;
      return;
    }

    const centroid = new THREE.Vector3();
    matchingPositions.forEach(p => centroid.add(p));
    centroid.divideScalar(matchingPositions.length);

    targetPos.current.copy(centroid);

    if (is2D) {
      flyTarget.current.set(centroid.x, 8, centroid.z);
    } else {
      const dir = new THREE.Vector3().copy(centroid).sub(camera.position).normalize();
      flyTarget.current.copy(centroid).sub(dir.multiplyScalar(3));
    }
    isAnimating.current = true;
    invalidate();
  }, [searchQuery, rawMemories, insightMemories, navCategory, navSubCategory, camera, invalidate, viewMode]);

  useFrame(() => {
    if (!isAnimating.current || !orbitControlsRef) return;
    const ctrl = orbitControlsRef;
    const dist = ctrl.target.distanceTo(targetPos.current);
    if (dist < 0.1) {
      isAnimating.current = false;
      return;
    }
    camera.position.lerp(flyTarget.current, 0.04);
    ctrl.target.lerp(targetPos.current, 0.04);
    ctrl.update();
    invalidate();
  });

  return null;
}

const DEMO_PARTICLE_IDS = ['mem_007', 'insight_001', 'chatgpt_001', 'chatgpt_insight_001'];

function ParticlePositionProjector() {
  const { camera, gl } = useThree();
  const { rawMemories, insightMemories, navCategory, navSubCategory, viewMode } = useAppState();

  useEffect(() => {
    const handler = () => {
      const canvas = gl.domElement;
      const rect = canvas.getBoundingClientRect();
      const positions: Record<string, { x: number; y: number }> = {};

      DEMO_PARTICLE_IDS.forEach(id => {
        const mem = rawMemories.find(m => m.id === id) || insightMemories.find(m => m.id === id);
        if (!mem) return;

        let pos: [number, number, number];
        if (mem.type === 'raw') {
          pos = getNavPosition(mem as RawMemory, navCategory, navSubCategory);
        } else {
          pos = getInsightNavPosition(mem as InsightMemory, navCategory, navSubCategory);
        }

        const worldPos = new THREE.Vector3(pos[0], pos[1], pos[2]);
        const screenPos = worldPos.clone().project(camera);
        const x = (screenPos.x * 0.5 + 0.5) * rect.width + rect.left;
        const y = (-screenPos.y * 0.5 + 0.5) * rect.height + rect.top;

        if (screenPos.z < 1) {
          positions[id] = { x, y };
        }
      });

      window.dispatchEvent(new CustomEvent('demo-particle-positions', { detail: positions }));
    };

    window.addEventListener('demo-request-particle-positions', handler);
    return () => window.removeEventListener('demo-request-particle-positions', handler);
  }, [camera, gl, rawMemories, insightMemories, navCategory, navSubCategory, viewMode]);

  return null;
}

function ClusterTags({ theme, heldMemoryId }: { theme: Theme; heldMemoryId: string | null }) {
  const { rawMemories, navCategory, navSubCategory, viewMode } = useAppState();
  const isLight = theme === 'light';

  const allRawMems = useMemo(() => {
    let mems = rawMemories.filter(m => m.type === 'raw') as RawMemory[];
    if (navCategory) {
      mems = mems.filter(m => isMemoryInCategory(m, navCategory, navSubCategory));
    }
    return mems;
  }, [rawMemories, navCategory, navSubCategory]);

  const defaultTags = useMemo(() =>
    allRawMems
      .filter(m => m.dimensions.narrative.isMilestone || m.dimensions.value.importance >= 7)
      .slice(0, 5),
  [allRawMems]);

  const heldMem = useMemo(() =>
    heldMemoryId ? allRawMems.find(m => m.id === heldMemoryId) : null,
  [heldMemoryId, allRawMems]);

  const tagBg = isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.06)';
  const tagColor = isLight ? '#555' : '#aaa';
  const tagBorder = isLight ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.08)';
  const heldBg = isLight ? 'rgba(0,0,0,0.85)' : 'rgba(10,16,31,0.92)';
  const heldColor = isLight ? '#fff' : '#ddd';
  const heldBorder = isLight ? 'rgba(255,255,255,0.3)' : 'rgba(255,255,255,0.15)';

  const renderTag = (mem: RawMemory, isHeld: boolean) => {
    const position = getNavPosition(mem, navCategory, navSubCategory);
    const imageUrl = mem.dimensions.sensory.images?.[0];
    const isMilestone = mem.dimensions.narrative.isMilestone;

    return (
      <Html
        key={mem.id}
        position={position}
        sprite={!isHeld}
        center={!isHeld}
        distanceFactor={isHeld ? 20 : 8}
        occlude={false}
        style={{ pointerEvents: 'none' }}
        zIndexRange={[1, 0]}
      >
        <div style={isHeld ? {
          background: heldBg,
          color: heldColor,
          fontSize: '11px',
          padding: '6px 8px',
          borderRadius: '6px',
          whiteSpace: 'nowrap',
          border: `1px solid ${heldBorder}`,
          pointerEvents: 'none',
          userSelect: 'none',
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          backdropFilter: 'blur(8px)',
          maxWidth: '220px',
        } : {
          background: tagBg,
          color: tagColor,
          fontSize: '9px',
          padding: '1px 6px',
          borderRadius: '3px',
          whiteSpace: 'nowrap',
          border: `1px solid ${tagBorder}`,
          pointerEvents: 'none',
          userSelect: 'none',
          display: 'flex',
          alignItems: 'center',
          gap: '3px',
        }}>
          {imageUrl && (
            <img
              src={imageUrl}
              alt=""
              style={{
                width: isHeld ? '32px' : '12px',
                height: isHeld ? '32px' : '12px',
                borderRadius: isHeld ? '4px' : '2px',
                objectFit: 'cover',
                flexShrink: 0,
              }}
            />
          )}
          <span>{isMilestone && !isHeld ? '⭐ ' : ''}{mem.label.slice(0, isHeld ? 20 : 8)}</span>
        </div>
      </Html>
    );
  };

  return (
    <>
      {defaultTags.map(mem => renderTag(mem, false))}
      {heldMem && !defaultTags.find(t => t.id === heldMem.id) && renderTag(heldMem, true)}
    </>
  );
}

type HoverInfo = { id: string; x: number; y: number } | null;

function HoverDetector({ onHover }: { onHover: (info: HoverInfo) => void }) {
  const { camera, gl } = useThree();
  const { rawMemories, navCategory, navSubCategory, viewMode } = useAppState();
  const raycaster = useMemo(() => new THREE.Raycaster(), []);

  useEffect(() => {
    const canvas = gl.domElement;
    let throttleTimer: ReturnType<typeof setTimeout> | null = null;
    let latestEvent: PointerEvent | null = null;

    const getMemoryPositions = () => {
      let raws = rawMemories.filter(m => m.type === 'raw') as RawMemory[];
      if (navCategory) {
        raws = raws.filter(m => isMemoryInCategory(m, navCategory, navSubCategory));
      }
      return raws.map(m => ({
        id: m.id,
        pos: new THREE.Vector3(...getNavPosition(m, navCategory, navSubCategory)),
      }));
    };

    const processHover = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const mouse = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(mouse, camera);

      const memPositions = getMemoryPositions();
      let nearestId: string | null = null;
      let nearestDist = Infinity;

      memPositions.forEach(({ id, pos }) => {
        const dist = raycaster.ray.distanceToPoint(pos);
        if (dist < nearestDist && dist < 1.5) {
          nearestDist = dist;
          nearestId = id;
        }
      });

      if (nearestId) {
        onHover({ id: nearestId, x: e.clientX, y: e.clientY });
      } else {
        onHover(null);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      latestEvent = e;
      if (throttleTimer === null) {
        throttleTimer = setTimeout(() => {
          throttleTimer = null;
          if (latestEvent) processHover(latestEvent);
        }, 100);
      }
    };

    const handlePointerLeave = () => {
      onHover(null);
      if (throttleTimer !== null) {
        clearTimeout(throttleTimer);
        throttleTimer = null;
      }
    };

    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerleave', handlePointerLeave);
    return () => {
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerleave', handlePointerLeave);
      if (throttleTimer !== null) clearTimeout(throttleTimer);
    };
  }, [camera, gl, rawMemories, navCategory, navSubCategory, raycaster, onHover, viewMode]);

  return null;
}

function DustParticles({ theme }: { theme: Theme }) {
  const isLight = theme === 'light';
  const { rawMemories, navCategory, navSubCategory, viewMode } = useAppState();

  const { positions, colors, sizes } = useMemo(() => {
    const count = 100;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const sz = new Float32Array(count);

    // Get dominant emotion color for dust
    let mems = rawMemories;
    if (navCategory) mems = mems.filter(m => isMemoryInCategory(m, navCategory, navSubCategory));
    const counts: Record<string, number> = {};
    for (const m of mems) {
      counts[m.dimensions.emotional.primary] = (counts[m.dimensions.emotional.primary] || 0) + 1;
    }
    const topEmotion = Object.entries(counts).sort(([, a], [, b]) => b - a)[0]?.[0] || '中性';
    const emColor = new THREE.Color(EMOTION_COLORS[topEmotion as keyof typeof EMOTION_COLORS] || '#888');

    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 20;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 12;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 16;

      const brightness = isLight ? 0.6 : 0.3;
      // Mix with dominant emotion color
      col[i * 3] = brightness * 0.5 + emColor.r * 0.5;
      col[i * 3 + 1] = brightness * 0.5 + emColor.g * 0.5;
      col[i * 3 + 2] = (brightness + (isLight ? 0.1 : 0.2)) * 0.5 + emColor.b * 0.5;

      sz[i] = 0.02 + Math.random() * 0.03;
    }

    return { positions: pos, colors: col, sizes: sz };
  }, [isLight, rawMemories, navCategory, navSubCategory]);

  const pointsObj = useMemo(() => {
    if (positions.length === 0) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

    const material = new THREE.PointsMaterial({
      size: 0.04,
      map: glowTexture,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: isLight ? 0.15 : 0.25,
      sizeAttenuation: true,
    });

    return new THREE.Points(geometry, material);
  }, [positions, colors, isLight]);

  useFrame(({ clock }) => {
    if (!pointsObj) return;
    const posAttr = pointsObj.geometry.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const t = clock.getElapsedTime();
    for (let i = 0; i < arr.length / 3; i++) {
      arr[i * 3 + 1] += Math.sin(t * 0.3 + i) * 0.001;
    }
    posAttr.needsUpdate = true;
  });

  if (!pointsObj) return null;

  return <primitive object={pointsObj} />;
}

function HoldTagController({ onHoldChange }: { onHoldChange: (id: string | null) => void }) {
  const { camera, gl } = useThree();
  const { rawMemories, navCategory, navSubCategory, viewMode } = useAppState();
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerDown = useRef(false);
  const onHoldChangeRef = useRef(onHoldChange);
  onHoldChangeRef.current = onHoldChange;

  useEffect(() => {
    const canvas = gl.domElement;

    const getMemoryPositions = () => {
      let raws = rawMemories.filter(m => m.type === 'raw') as RawMemory[];
      if (navCategory) {
        raws = raws.filter(m => isMemoryInCategory(m, navCategory, navSubCategory));
      }
      return raws.map(m => ({
        id: m.id,
        pos: new THREE.Vector3(...getNavPosition(m, navCategory, navSubCategory)),
      }));
    };

    const findNearest = (clientX: number, clientY: number): string | null => {
      const rect = canvas.getBoundingClientRect();
      const mouse = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(mouse, camera);

      const memPositions = getMemoryPositions();
      let nearestId: string | null = null;
      let nearestDist = Infinity;

      memPositions.forEach(({ id, pos }) => {
        const dist = raycaster.ray.distanceToPoint(pos);
        if (dist < nearestDist && dist < 1.8) {
          nearestDist = dist;
          nearestId = id;
        }
      });

      return nearestId;
    };

    const handlePointerDown = (e: PointerEvent) => {
      pointerDown.current = true;
      holdTimer.current = setTimeout(() => {
        if (pointerDown.current) {
          const nearest = findNearest(e.clientX, e.clientY);
          onHoldChangeRef.current(nearest);
        }
      }, 400);
    };

    const handlePointerUp = () => {
      pointerDown.current = false;
      if (holdTimer.current !== null) {
        clearTimeout(holdTimer.current);
        holdTimer.current = null;
      }
      onHoldChangeRef.current(null);
    };

    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('pointerleave', handlePointerUp);

    return () => {
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('pointerleave', handlePointerUp);
      if (holdTimer.current !== null) {
        clearTimeout(holdTimer.current);
      }
    };
  }, [camera, gl, rawMemories, navCategory, navSubCategory, viewMode]);

  return null;
}


function DynamicClearColor({ color }: { color: string }) {
  const { gl } = useThree();
  useEffect(() => {
    gl.setClearColor(new THREE.Color(color));
  }, [gl, color]);
  return null;
}

function OrbitControlsWithInvalidation(props: React.ComponentProps<typeof OrbitControls>) {
  const { invalidate } = useThree();
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.action === 'zoom-out') {
        setEnabled(false);
        setTimeout(() => setEnabled(true), 3000);
      }
    };
    window.addEventListener('demo-camera-move', handler);
    return () => window.removeEventListener('demo-camera-move', handler);
  }, []);

  return <OrbitControls ref={(r) => { orbitControlsRef = r; }} {...props} enabled={enabled} onChange={() => invalidate()} />;
}

function EvolutionEffect({ theme }: { theme: Theme }) {
  const { lastAction, rawMemories, insightMemories, viewMode, navCategory, navSubCategory } = useAppState();
  const isLight = theme === 'light';
  const [activeId, setActiveId] = useState<string | null>(null);
  const [effectType, setEffectType] = useState<'confirm' | 'reinforce' | 'correct' | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!lastAction) return;
    const { type, context } = lastAction;

    if (type === 'confirm' || type === 'correct') {
      setActiveId(context.id);
      setEffectType(type as 'confirm' | 'correct');
    } else if (type === 'reinforce') {
      setActiveId(context.id);
      setEffectType('reinforce');
    } else {
      return;
    }

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setActiveId(null);
      setEffectType(null);
    }, 1500);

    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, [lastAction]);

  if (!activeId || !effectType) return null;

  // Find the memory/insight position
  const rawMem = rawMemories.find(m => m.id === activeId);
  const insMem = insightMemories.find(m => m.id === activeId);
  const mem = rawMem || insMem;
  if (!mem) return null;

  const pos = rawMem
    ? getNavPosition(rawMem, navCategory, navSubCategory)
    : getInsightNavPosition(insMem!, navCategory, navSubCategory);

  const color = effectType === 'confirm' ? '#44ccaa' : effectType === 'correct' ? '#ff6b6b' : '#ffb800';

  return (
    <group>
      {/* Glow sphere */}
      <mesh position={pos}>
        <sphereGeometry args={[0.3, 16, 16]} />
        <meshBasicMaterial color={color} transparent opacity={0.4} />
      </mesh>
      {/* Expanding ring */}
      <mesh position={pos} rotation={[Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.3, 0.35, 32]} />
        <meshBasicMaterial color={color} transparent opacity={0.6} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function ButterflyEffect({ theme }: { theme: Theme }) {
  const { butterflyEffect, clearButterflyEffect, insightMemories, viewMode, navCategory, navSubCategory } = useAppState();
  const isLight = theme === 'light';
  const [phase, setPhase] = useState<'idle' | 'pulse' | 'ripple' | 'done'>('idle');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const flashIndexRef = useRef(0);

  useEffect(() => {
    if (!butterflyEffect) {
      setPhase('idle');
      return;
    }
    setPhase('pulse');
    // After pulse, show ripple
    timerRef.current = setTimeout(() => setPhase('ripple'), 800);
    // Auto-clear after 3 seconds
    const clearTimer = setTimeout(() => {
      setPhase('done');
      clearButterflyEffect();
    }, 3000);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      clearTimeout(clearTimer);
    };
  }, [butterflyEffect, clearButterflyEffect]);

  // Animate pulse ring expansion
  useFrame(() => {
    if (ringRef.current && phase === 'pulse') {
      const scale = ringRef.current.scale.x;
      if (scale < 5) {
        ringRef.current.scale.set(scale + 0.08, scale + 0.08, scale + 0.08);
        const mat = ringRef.current.material as THREE.MeshBasicMaterial;
        mat.opacity = Math.max(0, 0.5 - scale * 0.08);
      }
    }
  });

  if (!butterflyEffect || phase === 'idle' || phase === 'done') return null;

  // Find the corrected insight position (first affected = the corrected one itself)
  const correctedId = butterflyEffect.affectedIds[0];
  const correctedInsight = insightMemories.find(m => m.id === correctedId);
  if (!correctedInsight) return null;

  const pos = getInsightNavPosition(correctedInsight, navCategory, navSubCategory);
  const emColor = new THREE.Color('#ff6b6b');

  return (
    <group>
      {/* Shockwave pulse ring */}
      {phase === 'pulse' && (
        <mesh ref={ringRef} position={pos} rotation={[Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.3, 0.35, 48]} />
          <meshBasicMaterial
            color={emColor}
            transparent
            opacity={0.5}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}

      {/* Flash affected insights */}
      {phase === 'ripple' && butterflyEffect.affectedIds.map((id, i) => {
        const insight = insightMemories.find(m => m.id === id);
        if (!insight) return null;
        const iPos = getInsightNavPosition(insight, navCategory, navSubCategory);
        // Stagger flash by 0.3s each
        const delay = i * 300;
        const isFlashing = (Date.now() - butterflyEffect.timestamp - 800 - delay) % 600 < 300;

        return (
          <mesh key={id} position={iPos}>
            <sphereGeometry args={[0.25, 16, 16]} />
            <meshBasicMaterial
              color={isFlashing ? '#ff6b6b' : '#ffb800'}
              transparent
              opacity={isFlashing ? 0.6 : 0.15}
            />
          </mesh>
        );
      })}
    </group>
  );
}

interface MemCloud3DProps {
  bgColor: string;
  theme: Theme;
}

export default function MemCloud3D({ bgColor, theme }: MemCloud3DProps) {
  const { rawMemories, navCategory, navSubCategory, viewMode } = useAppState();
  currentViewMode = viewMode;
  const isLight = theme === 'light';
  const [heldClusterId, setHeldClusterId] = useState<string | null>(null);
  const [hovered, setHovered] = useState<HoverInfo>(null);
  const isDark = theme === 'dark';
  const is2D = viewMode === '2d';

  const visibleMemories = useMemo(() => {
    let result = rawMemories.filter(m => m.type === 'raw') as RawMemory[];
    if (navCategory) {
      result = result.filter(m => isMemoryInCategory(m, navCategory, navSubCategory));
    }
    return result;
  }, [rawMemories, navCategory, navSubCategory]);

  const sortedVisible = useMemo(() => {
    if (viewMode !== '2d') return visibleMemories;
    return [...visibleMemories].sort((a, b) => {
      const seedA = a.id + (navCategory || 'default') + (navSubCategory || '');
      const hA = Math.abs(hashCode(seedA));
      const seedB = b.id + (navCategory || 'default') + (navSubCategory || '');
      const hB = Math.abs(hashCode(seedB));
      return (hA % 10000) - (hB % 10000);
    });
  }, [visibleMemories, navCategory, navSubCategory, viewMode]);

  const handleHoldChange = useCallback((id: string | null) => {
    setHeldClusterId(id);
  }, []);

  const handleHover = useCallback((info: HoverInfo) => {
    setHovered(info);
  }, []);

  const hoveredMem = hovered ? rawMemories.find(m => m.id === hovered.id) : null;

  return (
    <div className="w-full h-full absolute inset-0 cursor-grab active:cursor-grabbing">
      <Canvas
        key={`canvas-${viewMode}`}
        id="mem-cloud-canvas"
        camera={{ position: is2D ? [0, 14, 0] : [0, 3, 12], fov: 60, near: 0.1, far: 50 }}
        gl={{ antialias: true, powerPreference: 'high-performance', alpha: false }}
        dpr={[0.75, 1.5]}
        performance={{ min: 0.3 }}
        style={{ background: bgColor }}
      >
        <DynamicClearColor color={bgColor} />
        <SceneLights theme={theme} />
        {!isLight && !is2D && <Stars radius={30} depth={50} count={300} factor={3} saturation={0.2} speed={0.1} />}
        {!is2D && <DustParticles theme={theme} />}
        <ParticleCloud theme={theme} />
        <SpiralPathLines
          items={sortedVisible}
          getPosition={m => getNavPosition(m, navCategory, navSubCategory)}
          getColor={m => getRawMemoryColor(m)}
          getLabel={m => getRawMemoryLabel(m)}
          opacity={isLight ? 0.15 : 0.12}
          presorted={is2D}
        />
        <InsightRings theme={theme} />
        <RippleEffect theme={theme} />
        <ButterflyEffect theme={theme} />
        <EvolutionEffect theme={theme} />
        <ClusterTags theme={theme} heldMemoryId={heldClusterId} />
        <HoldTagController onHoldChange={handleHoldChange} />
        <HoverDetector onHover={handleHover} />
        <DemoCameraController />
        <CameraFlyTo />
        <SearchFlyTo />
        <ParticlePositionProjector />
        <InteractionLoop />
        <OrbitControlsWithInvalidation
          enableDamping
          dampingFactor={0.08}
          minDistance={is2D ? 4 : 2}
          maxDistance={is2D ? 20 : 15}
          maxPolarAngle={is2D ? 0 : Math.PI * 0.75}
          minPolarAngle={is2D ? 0 : undefined}
          target={[0, 0, 0]}
        />
      </Canvas>
      {hoveredMem && hovered && (
        <div
          className={`fixed px-3 py-2 rounded-lg shadow-lg border text-xs whitespace-nowrap pointer-events-none ${
            isDark ? 'bg-[#0d1525] border-[#ffffff10] text-gray-300' : 'bg-white border-gray-200 text-gray-700'
          }`}
          style={{ left: hovered.x + 8, top: hovered.y - 28, zIndex: Z_INDEX.TOOLTIP }}
        >
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: hoveredMem.color }} />
            <span className="font-medium">{hoveredMem.label}</span>
          </div>
          <div className={`mt-0.5 ${isDark ? 'text-gray-500' : 'text-gray-400'}`}>
            {hoveredMem.dimensions.emotional.primary} · {hoveredMem.id}
          </div>
        </div>
      )}
    </div>
  );
}
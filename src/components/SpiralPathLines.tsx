import { useRef, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { sortByY } from '../utils/spiralLinesUtils';

interface SpiralPathLinesProps<T> {
  items: T[];
  getPosition: (item: T) => [number, number, number];
  getColor?: (item: T) => string;
  getLabel?: (item: T) => string;
  color?: string;
  opacity?: number;
  lineWidth?: number;
  dashed?: boolean;
  dashSize?: number;
  gapSize?: number;
  fadeOut?: boolean;
  fadeOutDuration?: number;
  presorted?: boolean;
}

function SpiralPathLinesInner<T>({
  items,
  getPosition,
  getColor,
  color: uniformColor,
  opacity = 0.3,
  lineWidth = 1,
  dashed = false,
  dashSize = 0.3,
  gapSize = 0.2,
  fadeOut = false,
  fadeOutDuration = 2000,
  presorted = false,
}: SpiralPathLinesProps<T>) {
  const startTimeRef = useRef(Date.now());

  const lineObj = useMemo(() => {
    if (items.length < 2) return null;

    const sorted = presorted ? items : sortByY(items, getPosition);

    const vertices: number[] = [];
    const colors: number[] = [];

    sorted.forEach((item, i) => {
      const p = getPosition(item);
      vertices.push(p[0], p[1], p[2]);

      if (!uniformColor && getColor) {
        const c = new THREE.Color(getColor(item));
        colors.push(c.r, c.g, c.b);
      }
    });

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));

    if (colors.length > 0) {
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    }

    if (dashed) {
      const material = new THREE.LineDashedMaterial({
        color: uniformColor || '#ffffff',
        vertexColors: colors.length > 0,
        transparent: true,
        opacity: 1,
        dashSize,
        gapSize,
        linewidth: lineWidth,
      });
      const line = new THREE.Line(geometry, material);
      line.computeLineDistances();
      return line;
    }

    const material = new THREE.LineBasicMaterial({
      color: uniformColor || '#ffffff',
      vertexColors: colors.length > 0,
      transparent: true,
      opacity: 1,
      linewidth: lineWidth,
    });
    return new THREE.Line(geometry, material);
  }, [items, getPosition, getColor, uniformColor, dashed, dashSize, gapSize, lineWidth]);

  useFrame(() => {
    if (!lineObj) return;

    if (fadeOut) {
      const elapsed = Date.now() - startTimeRef.current;
      const newOpacity = Math.max(0, opacity * (1 - elapsed / fadeOutDuration));
      (lineObj.material as THREE.LineBasicMaterial).opacity = newOpacity;
    }
  });

  if (!lineObj) return null;

  return <primitive object={lineObj} />;
}

export default function SpiralPathLines<T>(props: SpiralPathLinesProps<T>) {
  return <SpiralPathLinesInner {...props} />;
}

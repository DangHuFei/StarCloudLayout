import type { RawMemory, InsightMemory } from '../types';
import { EMOTION_COLORS } from '../types';

export function sortByY<T>(items: T[], getPosition: (item: T) => [number, number, number]): T[] {
  return [...items].sort((a, b) => getPosition(a)[1] - getPosition(b)[1]);
}

export function getRawMemoryPosition(mem: RawMemory): [number, number, number] {
  return [mem.position3D[0], mem.position3D[1], mem.position3D[2]];
}

export function getInsightPosition(ins: InsightMemory): [number, number, number] {
  return [ins.position3D[0], ins.position3D[1], ins.position3D[2]];
}

export function getRawMemoryColor(mem: RawMemory): string {
  return EMOTION_COLORS[mem.dimensions.emotional.primary] || '#888';
}

export function getRawMemoryLabel(mem: RawMemory): string {
  return mem.label;
}

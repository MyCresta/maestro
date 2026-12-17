import type { NormalizedLandmark } from '@mediapipe/tasks-vision';

export function inFrame(p: NormalizedLandmark): boolean {
  return p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
}

export function visible(p: NormalizedLandmark): boolean {
  return inFrame(p) && p.visibility >= 0.4;
}

export function validPose(points: NormalizedLandmark[]): boolean {
  // A wrist or a single shoulder near the lens isn't a player. Allow seated
  // players with cropped hips, and keep tracking through a brief head turn.
  const left = points[11];
  const right = points[12];
  return visible(left) && visible(right) &&
    Math.hypot(left.x - right.x, left.y - right.y) >= 0.035 &&
    (visible(points[0]) || (visible(points[23]) && visible(points[24])));
}

function validFace(points: NormalizedLandmark[]): boolean {
  const left = points[33];
  const right = points[263];
  return inFrame(left) && inFrame(right) && inFrame(points[1]) &&
    Math.hypot(left.x - right.x, left.y - right.y) >= 0.012;
}

export class PlayerLock {
  private last: { x: number; y: number; time: number } | null = null;

  reset(): void {
    this.last = null;
  }

  select(candidates: NormalizedLandmark[][], nowMs: number, kind: 'pose' | 'face'): NormalizedLandmark[] | null {
    const last = this.last && nowMs - this.last.time < 350 ? this.last : null;
    let best = null;
    let bestDistance = Infinity;
    for (const points of candidates) {
      if (kind === 'pose' ? !validPose(points) : !validFace(points)) continue;
      const a = points[kind === 'pose' ? 11 : 33];
      const b = points[kind === 'pose' ? 12 : 263];
      const x = (a.x + b.x) / 2;
      const y = (a.y + b.y) / 2;
      // Acquire near the middle. Once locked, follow the same player out to
      // the sides instead of jumping to a spectator during a missed frame.
      const distance = last ? Math.hypot(x - last.x, (y - last.y) * 0.5) : Math.abs(x - 0.5);
      if (distance > (last ? 0.20 : 0.32) || distance >= bestDistance) continue;
      bestDistance = distance;
      best = { points, x, y };
    }
    if (!best) return null;
    this.last = { x: best.x, y: best.y, time: nowMs };
    return best.points;
  }
}

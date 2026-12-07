import type { DistributionConfig } from './types';

/**
 * Deterministic 32-bit PRNG (Mulberry32) so simulation runs are reproducible by seed.
 */
export class SeededRandom {
  private state: number;

  constructor(seed: number) {
    this.state = (seed >>> 0) || 1;
  }

  /** Returns a float in [0, 1) */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Returns a float strictly in (0, 1) to avoid log(0) */
  nextOpen(): number {
    const u = this.next();
    return u <= 1e-12 ? 1e-12 : u >= 1 - 1e-12 ? 1 - 1e-12 : u;
  }
}

export function sampleDistribution(
  dist: DistributionConfig,
  rng: SeededRandom
): number {
  switch (dist.type) {
    case 'constant': {
      const val = Number.isFinite(dist.value) ? Number(dist.value) : 1;
      return Math.max(0, val);
    }

    case 'exponential': {
      const mean = Number.isFinite(dist.mean) && (dist.mean ?? 0) > 0 ? Number(dist.mean) : 1;
      return -mean * Math.log(rng.nextOpen());
    }

    case 'uniform': {
      const rawMin = Number.isFinite(dist.min) ? Number(dist.min) : 0;
      const rawMax = Number.isFinite(dist.max) ? Number(dist.max) : rawMin + 1;
      const lo = Math.max(0, Math.min(rawMin, rawMax));
      const hi = Math.max(lo, rawMax);
      return lo + (hi - lo) * rng.next();
    }

    case 'normal': {
      const mean = Number.isFinite(dist.mean) ? Number(dist.mean) : 1;
      const stdDev = Number.isFinite(dist.stdDev) && (dist.stdDev ?? 0) >= 0 ? Number(dist.stdDev) : 0.2;
      const u1 = rng.nextOpen();
      const u2 = rng.next();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      return Math.max(0, mean + z * stdDev);
    }

    case 'triangular': {
      const a = Math.max(0, Number.isFinite(dist.min) ? Number(dist.min) : 1);
      const b = Math.max(a, Number.isFinite(dist.max) ? Number(dist.max) : a + 2);
      const rawMode = Number.isFinite(dist.mode) ? Number(dist.mode) : (a + b) / 2;
      const c = Math.min(b, Math.max(a, rawMode));
      if (b === a) return a;
      const u = rng.next();
      const fc = (c - a) / (b - a);
      if (u < fc) {
        return a + Math.sqrt(u * (b - a) * (c - a));
      }
      return b - Math.sqrt((1 - u) * (b - a) * (b - c));
    }

    default:
      return 1;
  }
}

export function formatDistributionShort(dist: DistributionConfig): string {
  const fmt = (n: number | undefined, fallback: number) => {
    const v = Number.isFinite(n) ? Number(n) : fallback;
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
  };
  switch (dist.type) {
    case 'constant':
      return `Const(${fmt(dist.value, 1)})`;
    case 'exponential':
      return `Exp(${fmt(dist.mean, 1)})`;
    case 'uniform':
      return `Unif(${fmt(dist.min, 1)}, ${fmt(dist.max, 3)})`;
    case 'normal':
      return `Norm(${fmt(dist.mean, 3)}, ${fmt(dist.stdDev, 0.5)})`;
    case 'triangular':
      return `Tria(${fmt(dist.min, 1)}, ${fmt(dist.mode, 2)}, ${fmt(dist.max, 4)})`;
    default:
      return 'Const(1)';
  }
}

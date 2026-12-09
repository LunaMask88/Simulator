import { evaluateSafeFormula } from './expr.ts';
import type { DistributionConfig, EmpiricalDataConfig } from './types.ts';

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

export interface SampleContext {
  formulaVars?: Record<string, number>;
  empiricalCursorRef?: { index: number };
}

export function drawEmpiricalValue(
  emp: EmpiricalDataConfig | undefined,
  rng: SeededRandom,
  cursorRef?: { index: number }
): number {
  const vals = emp?.values;
  if (!vals || vals.length === 0) return 1;
  if (emp.mode === 'sequence-loop') {
    const idx = cursorRef ? cursorRef.index++ : 0;
    const picked = vals[idx % vals.length];
    return Number.isFinite(picked) ? picked : 1;
  }
  const idx = Math.floor(rng.next() * vals.length);
  const picked = vals[Math.min(vals.length - 1, Math.max(0, idx))];
  return Number.isFinite(picked) ? picked : 1;
}

export function sampleDistribution(
  dist: DistributionConfig,
  rng: SeededRandom,
  context?: SampleContext
): number {
  let raw: number;
  switch (dist.type) {
    case 'constant': {
      const val = Number.isFinite(dist.value) ? Number(dist.value) : 1;
      raw = Math.max(0, val);
      break;
    }

    case 'exponential': {
      const mean = Number.isFinite(dist.mean) && (dist.mean ?? 0) > 0 ? Number(dist.mean) : 1;
      raw = -mean * Math.log(rng.nextOpen());
      break;
    }

    case 'uniform': {
      const rawMin = Number.isFinite(dist.min) ? Number(dist.min) : 0;
      const rawMax = Number.isFinite(dist.max) ? Number(dist.max) : rawMin + 1;
      const lo = Math.max(0, Math.min(rawMin, rawMax));
      const hi = Math.max(lo, rawMax);
      raw = lo + (hi - lo) * rng.next();
      break;
    }

    case 'normal': {
      const mean = Number.isFinite(dist.mean) ? Number(dist.mean) : 1;
      const stdDev =
        Number.isFinite(dist.stdDev) && (dist.stdDev ?? 0) >= 0 ? Number(dist.stdDev) : 0.2;
      const u1 = rng.nextOpen();
      const u2 = rng.next();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      raw = Math.max(0, mean + z * stdDev);
      break;
    }

    case 'triangular': {
      const a = Math.max(0, Number.isFinite(dist.min) ? Number(dist.min) : 1);
      const b = Math.max(a, Number.isFinite(dist.max) ? Number(dist.max) : a + 2);
      const rawMode = Number.isFinite(dist.mode) ? Number(dist.mode) : (a + b) / 2;
      const c = Math.min(b, Math.max(a, rawMode));
      if (b === a) {
        raw = a;
        break;
      }
      const u = rng.next();
      const fc = (c - a) / (b - a);
      if (u < fc) {
        raw = a + Math.sqrt(u * (b - a) * (c - a));
      } else {
        raw = b - Math.sqrt((1 - u) * (b - a) * (b - c));
      }
      break;
    }

    case 'formula': {
      const expr = dist.formula?.trim();
      if (!expr) {
        raw = 1;
        break;
      }
      try {
        const val = evaluateSafeFormula(expr, context?.formulaVars ?? {}, {
          allowUnknownAttr: true,
          rng,
        });
        raw = Math.max(0, val);
      } catch {
        raw = 1;
      }
      break;
    }

    case 'empirical': {
      raw = Math.max(0, drawEmpiricalValue(dist.empirical, rng, context?.empiricalCursorRef));
      break;
    }

    default:
      raw = 1;
      break;
  }
  return dist.numberType === 'integer' ? Math.max(0, Math.round(raw)) : raw;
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
    case 'formula': {
      const raw = (dist.formula || '1').trim();
      const short = raw.length > 16 ? `${raw.slice(0, 15)}…` : raw;
      return `Fn(${short})`;
    }
    case 'empirical': {
      const cnt = dist.empirical?.values?.length ?? 0;
      const tag = dist.empirical?.mode === 'sequence-loop' ? '回放' : '抽样';
      return `实测(${cnt}点·${tag})`;
    }
    default:
      return 'Const(1)';
  }
}

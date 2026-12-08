import { PublicKey } from '@solana/web3.js';
import { pangoProgramId } from './index.js';

export const SIM_MARKET = 'SolSim' as const;
export const SIM_DURATION_INDEX = 4;
export const SIM_DURATION_SECONDS = 120;
export const SIM_CYCLE_SECONDS = 120;

export const simOracleAddress = () =>
  PublicKey.findProgramAddressSync([new TextEncoder().encode('sim_oracle')], pangoProgramId)[0];

export interface SimScenario {
  id: string;
  title: string;
  blurb: string;
  seconds: number;
  keys: [number, number][];
}

export const SIM_SCENARIOS: SimScenario[] = [
  {
    id: 'wick',
    title: 'Wick, then recovery',
    blurb: 'A 12% flush in half a minute liquidates a 10x perp, then price ends 3% up.',
    seconds: 120,
    keys: [[0, 0], [10, 0.006], [25, -0.06], [33, -0.12], [45, -0.05], [70, 0.015], [95, 0.035], [120, 0.03]],
  },
  {
    id: 'squeeze',
    title: 'Short squeeze',
    blurb: 'A 12% spike through short liquidation levels, then price ends 3% down.',
    seconds: 120,
    keys: [[0, 0], [10, -0.006], [25, 0.06], [33, 0.12], [45, 0.05], [70, -0.015], [95, -0.035], [120, -0.03]],
  },
  {
    id: 'rally',
    title: 'Rally past the cap',
    blurb: 'An 18% climb: high-leverage longs hit their cap and profit stops there.',
    seconds: 120,
    keys: [[0, 0], [20, 0.03], [50, 0.08], [85, 0.15], [110, 0.19], [120, 0.18]],
  },
  {
    id: 'breakdown',
    title: 'Breakdown',
    blurb: 'A 13% slide that stays down: longs below their floor end at $0.',
    seconds: 120,
    keys: [[0, 0], [20, -0.03], [50, -0.08], [85, -0.12], [110, -0.14], [120, -0.13]],
  },
  {
    id: 'fakeout',
    title: 'Fakeout',
    blurb: 'A 4.5% pop that traps longs, then a drop to 6.5% below entry.',
    seconds: 120,
    keys: [[0, 0], [20, 0.035], [35, 0.045], [60, -0.01], [90, -0.05], [120, -0.065]],
  },
  {
    id: 'chop',
    title: 'Chop',
    blurb: 'Fast 1 to 2% swings both ways: the fee and the vault edge decide the result.',
    seconds: 120,
    keys: [[0, 0], [12, 0.015], [24, -0.012], [36, 0.018], [48, -0.015], [60, 0.012], [72, -0.01], [84, 0.014], [96, -0.008], [108, 0.006], [120, 0.003]],
  },
];

export const simScenario = (id: string) => SIM_SCENARIOS.find((s) => s.id === id);

export function simScenarioAt(unixSeconds: number) {
  const cycle = Math.floor(unixSeconds / SIM_CYCLE_SECONDS);
  const scenario = SIM_SCENARIOS[((cycle % SIM_SCENARIOS.length) + SIM_SCENARIOS.length) % SIM_SCENARIOS.length];
  const elapsed = unixSeconds - cycle * SIM_CYCLE_SECONDS;
  return { cycle, scenario, elapsed, left: SIM_CYCLE_SECONDS - elapsed, start: cycle * SIM_CYCLE_SECONDS };
}

function noise(t: number) {
  const x = Math.sin(t * 12.9898) * 43758.5453;
  return x - Math.floor(x) - 0.5;
}

export function simMoveIn(scenario: SimScenario, elapsed: number, unixSeconds: number): number {
  const k = scenario.keys;
  const e = Math.min(Math.max(elapsed, 0), scenario.seconds);
  let i = 1;
  while (i < k.length - 1 && k[i][0] < e) i++;
  const [t0, m0] = k[i - 1];
  const [t1, m1] = k[i];
  const f = t1 === t0 ? 1 : Math.min(1, Math.max(0, (e - t0) / (t1 - t0)));
  return m0 + (m1 - m0) * f + noise(unixSeconds) * 0.006 + noise(unixSeconds * 1.7 + 3) * 0.004;
}

export function simMove(unixSeconds: number): number {
  const { scenario, elapsed } = simScenarioAt(unixSeconds);
  return simMoveIn(scenario, elapsed, unixSeconds);
}

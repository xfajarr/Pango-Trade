import { PublicKey } from '@solana/web3.js';
import { pangoProgramId } from './index.js';

export const SIM_MARKET = 'SolSim' as const;
export const SIM_DURATION_INDEX = 4;
export const SIM_DURATION_SECONDS = 120;
export const SIM_CYCLE_SECONDS = 240;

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
    blurb: 'An 11% flush that liquidates a 10x perp, then a rally into the 2-minute expiry.',
    seconds: 240,
    keys: [[0, 0], [20, 0.005], [45, -0.06], [55, -0.11], [70, -0.05], [100, 0.015], [120, 0.025], [240, 0]],
  },
  {
    id: 'squeeze',
    title: 'Short squeeze',
    blurb: 'An 11% spike through short liquidation levels, then a fade below entry.',
    seconds: 240,
    keys: [[0, 0], [20, -0.005], [45, 0.06], [55, 0.11], [70, 0.05], [100, -0.015], [120, -0.025], [240, 0]],
  },
  {
    id: 'rally',
    title: 'Rally past the cap',
    blurb: 'An 18% climb: high-leverage longs hit their cap, profit stops there.',
    seconds: 240,
    keys: [[0, 0], [30, 0.03], [70, 0.09], [110, 0.17], [120, 0.18], [240, 0]],
  },
  {
    id: 'breakdown',
    title: 'Breakdown',
    blurb: 'A 13% slide that stays down: longs below their floor end at $0.',
    seconds: 240,
    keys: [[0, 0], [30, -0.03], [70, -0.08], [110, -0.12], [120, -0.13], [240, 0]],
  },
  {
    id: 'fakeout',
    title: 'Fakeout',
    blurb: 'A 4% pop that traps longs, then a 6% drop into expiry.',
    seconds: 240,
    keys: [[0, 0], [30, 0.03], [50, 0.04], [80, -0.02], [120, -0.06], [240, 0]],
  },
  {
    id: 'chop',
    title: 'Chop',
    blurb: 'Small moves both ways: the fee and the vault edge decide the result.',
    seconds: 240,
    keys: [[0, 0], [20, 0.012], [40, -0.01], [60, 0.015], [80, -0.012], [100, 0.008], [120, 0.002], [240, 0]],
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
  return m0 + (m1 - m0) * f + noise(unixSeconds) * 0.0015;
}

export function simMove(unixSeconds: number): number {
  const { scenario, elapsed } = simScenarioAt(unixSeconds);
  return simMoveIn(scenario, elapsed, unixSeconds);
}

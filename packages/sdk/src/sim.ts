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
  keys: [number, number][];
}

export const SIM_SCENARIOS: SimScenario[] = [
  {
    id: 'wick',
    title: 'Wick, then recovery',
    blurb: 'A sharp drop through most floors, then a rally into the close.',
    keys: [[0, 0], [30, 0.006], [60, -0.04], [75, -0.085], [90, -0.06], [130, 0.005], [170, 0.02], [200, 0.025], [240, 0]],
  },
  {
    id: 'rally',
    title: 'Rally past the cap',
    blurb: 'A steady climb that runs through the caps of high-leverage longs.',
    keys: [[0, 0], [40, 0.02], [90, 0.07], [140, 0.12], [190, 0.14], [240, 0]],
  },
  {
    id: 'dump',
    title: 'Breakdown',
    blurb: 'Price falls and stays down: longs below their floor end at $0.',
    keys: [[0, 0], [40, -0.02], [90, -0.07], [140, -0.11], [190, -0.12], [240, 0]],
  },
  {
    id: 'chop',
    title: 'Chop',
    blurb: 'Small moves both ways: fees and the vault edge decide the result.',
    keys: [[0, 0], [30, 0.012], [60, -0.01], [90, 0.015], [120, -0.012], [150, 0.01], [180, -0.006], [210, 0.004], [240, 0]],
  },
];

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

export function simMove(unixSeconds: number): number {
  const { scenario, elapsed } = simScenarioAt(unixSeconds);
  const k = scenario.keys;
  let i = 1;
  while (i < k.length - 1 && k[i][0] < elapsed) i++;
  const [t0, m0] = k[i - 1];
  const [t1, m1] = k[i];
  const f = t1 === t0 ? 1 : Math.min(1, Math.max(0, (elapsed - t0) / (t1 - t0)));
  return m0 + (m1 - m0) * f + noise(unixSeconds) * 0.0015;
}

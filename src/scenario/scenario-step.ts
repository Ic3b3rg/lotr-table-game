import type { ScenarioAction } from '../shared/scenario';
import { digest } from '../map-freeze/hash';
type Step<T = ScenarioAction> = T extends ScenarioAction ? Omit<T, 'index' | 'origin'> : never;
export function step(index: number, actions: Step[], next: number | Record<string, number> = {}) {
  return {
    index,
    transitions: typeof next === 'number' ? { FINISHED: next } : next,
    actions: actions.map((a, n) => ({
      ...a,
      index: n,
      origin: { load: 'hash-match-positional', type: a.op, parameterHash: digest(a) },
    })),
  };
}

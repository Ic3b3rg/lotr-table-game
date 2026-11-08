import type { State } from '../server/state';
import type { ScenarioAction, ScenarioInstance } from '../shared/scenario';
import { invariant } from '../map-freeze/validate';

/** The single runtime accessor. Historical first-turn-only A3 has no main authority. */
export function journeyMain(state: State) {
  const sc = state.scenario;
  const cap = sc?.pack?.manifest?.journeyMain;
  const data = sc?.journeyMain;
  if (!cap && !data) return undefined;
  invariant(
    sc &&
      cap &&
      data &&
      state.schemaVersion === 37 &&
      (!state.physical?.cycle || state.physical.cycle.version === 5),
    'Missione principale fuori dalla propria autorità e generazione.',
  );
  return { sc, cap, data, actor: sc.play?.attempts.find((a) => a.id === sc.play?.active) };
}

/** A printed resource belongs to the source interaction's hero, including after a child return. */
export function completeMainMessage(
  state: State,
  instance: ScenarioInstance,
  action: ScenarioAction,
) {
  const main = journeyMain(state);
  if (
    !main ||
    instance.definition !== main.cap.owners[1].definition ||
    instance.state !== main.cap.harvest.state ||
    action.index !== main.cap.harvest.action
  )
    return;
  invariant(
    action.op === 'message' && main.actor?.instanceId === instance.id,
    'Risorsa principale senza il proprio attore fonte.',
  );
  const owner = main.data.tokens.find((row) => row.heroId === main.actor!.heroId);
  invariant(owner && owner.count < 3, 'Custodia della risorsa principale incoerente.');
  owner.count++;
}

/** The physical test owns cards and conversions; the source parent owns its printed token bonus. */
export function mainChallengeSuccesses(
  state: State,
  instance: ScenarioInstance,
  action: Extract<ScenarioAction, { op: 'challenge' }>,
  successes: number,
) {
  const main = journeyMain(state);
  if (
    !main ||
    instance.definition !== main.cap.owners[0].definition ||
    !main.cap.antidote.includes(instance.state)
  )
    return successes;
  invariant(
    action.stat === 'wisdom' && main.actor?.instanceId === instance.id,
    'Antidoto senza il proprio attore e prova fonte.',
  );
  const owner = main.data.tokens.find((row) => row.heroId === main.actor!.heroId);
  invariant(owner, 'Attore dell’antidoto fuori dalla compagnia.');
  return successes + owner.count;
}

/** Return to the source wait belonging to the interrupted main interaction. */
export function mainInteractionWait(state: State, instance: ScenarioInstance) {
  const main = journeyMain(state);
  if (!main) return undefined;
  if (instance.definition === main.cap.owners[0].definition) return instance.state === 22 ? 21 : 2;
  if (instance.definition === main.cap.owners[1].definition) return 2;
  return undefined;
}

/** This source popup has AddToLog=0 and returns straight to the same wait. */
export function mainInformation(state: State, instance: ScenarioInstance) {
  const main = journeyMain(state);
  if (
    !main ||
    instance.definition !== main.cap.owners[0].definition ||
    !instance.visible ||
    !instance.settled ||
    instance.stopped ||
    instance.state !== 2 ||
    instance.variables.ARROW !== false ||
    instance.variables.SUPPLIES !== false ||
    main.sc.globals[main.cap.bindings.found] !== false
  )
    return undefined;
  const action = main.sc.pack.definitions
    .find((d) => d.source === instance.definition)!
    .states.find((s) => s.index === 12)!.actions[0]!;
  invariant(action.op === 'message', 'Informazione principale diversa dalla fonte.');
  return action.text;
}

import { configureFixedCompany, checkFixedCompany } from './fixed-journey';
import { beginCampDeparture } from '../scenario/camp-departure';
import { randomBytes } from 'node:crypto';
import { boundPhysicalInput } from '../physical-content/validation';
import { CommandSchema } from '../shared/protocol';
import { applyScenario, allowScenarioPlay } from './scenario';
import { applyPhysicalCycle, isPhysicalCycle } from './physical-cycle';
import { loadLastStandSource } from '../scenario/physical';
import { syncPhysicalDefeat, defeatedHeroes } from './physical-defeat';
import { createHash, randomUUID } from 'node:crypto';
import type { Command } from '../shared/protocol';
import { ApiError } from './errors';
import { Store, advance } from './store';
import { applyPreparation } from './preparation';
import { applySkillTest } from './skill-tests';
import { applyScouting } from './scouting';
import { applyRoundCommand } from './rounds';
import { applyJourneyCommand } from './journey-map';
import { applyGroup } from './group';
import { generationReceipt } from './map-generation';

export function performCommand(store: Store, playerId: string, command: Command) {
  boundPhysicalInput(command);
  command = CommandSchema.parse(command);
  const { generation, requestId, ...intent } = command;
  const fingerprint = createHash('sha256').update(JSON.stringify(intent)).digest('hex');
  return store.once(playerId, requestId, generation, fingerprint, (state) => {
    if (state.scenario?.conclusion) allowScenarioPlay(state, command);
    if (
      'heroId' in command &&
      typeof command.heroId === 'string' &&
      defeatedHeroes(state).includes(command.heroId) &&
      command.type !== 'SCENARIO_INPUT'
    )
      throw new ApiError(
        409,
        'HERO_DEFEATED',
        'Questo eroe è sconfitto e non può effettuare altre azioni.',
      );
    if (command.type === 'GENERATE_ADVENTURE_MAP' || command.type === 'RESUME_ADVENTURE_MAP') {
      store.generator.apply(state, playerId, command);
      advance(state);
      return generationReceipt(state, requestId, command.type);
    }
    if (command.type === 'SCENARIO_INPUT' && command.input.kind === 'camp-depart') {
      const sc = state.scenario,
        q = sc?.pending;
      if (
        !sc ||
        !q ||
        command.expectedRevision !== state.revision ||
        command.scenarioId !== sc.id ||
        command.packFingerprint !== sc.packFingerprint ||
        command.projectionFingerprint !== sc.projectionFingerprint ||
        command.pendingId !== q.id ||
        command.sourceFingerprint !== q.fingerprint ||
        command.heroId !== null
      )
        throw new ApiError(
          409,
          'SCENARIO_REQUEST_CHANGED',
          'Il campo o la richiesta sono cambiati.',
        );
      const departure = beginCampDeparture(
        state,
        { playerId, requestId, pendingId: q.id, sourceFingerprint: q.fingerprint },
        command.input,
        sc.pack.manifest.campDeparture,
        () => randomBytes(32).toString('hex'),
      );
      advance(state);
      return {
        requestId,
        type: 'SCENARIO_INPUT',
        appliedRevision: state.revision,
        scenarioId: state.scenario!.id,
        pendingId: q.id,
        source: q.fingerprint,
        kind: 'camp-depart',
        phase: 'setup',
        departure,
      };
    }
    if (state.physical?.cycle && state.physical.cycle.version >= 2) {
      if (
        !isPhysicalCycle(state, command) &&
        command.type !== 'INTERACT_SCENARIO' &&
        command.type !== 'EXPLORE_SCENARIO' &&
        command.type !== 'SCENARIO_INPUT'
      )
        allowScenarioPlay(state, command);
      const result = applyPhysicalCycle(state, playerId, command);
      advance(state);
      return result;
    }
    if (command.type === 'START_ATTACK' || command.type === 'COMBAT_INPUT')
      throw new ApiError(
        409,
        'COMBAT_UNAVAILABLE',
        'Il combattimento non è disponibile in questa avventura salvata.',
      );
    if (command.type === 'INTERACT_SCENARIO' || command.type === 'EXPLORE_SCENARIO')
      throw new ApiError(
        409,
        'SCENARIO_CAPABILITY',
        'Questo segnalino non ha una continuazione originale certificata.',
      );
    if (command.type === 'START_SCENARIO' || command.type === 'SCENARIO_INPUT') {
      const result = applyScenario(
        state,
        playerId,
        command,
        store.scenarioPackPath,
        store.physicalPackPath,
      );
      syncPhysicalDefeat(state);
      advance(state);
      return { requestId, type: command.type, appliedRevision: state.revision, ...result };
    }
    if (isPhysicalCycle(state, command)) {
      const lastStand =
        command.type === 'CYCLE_INPUT' &&
        command.input.kind === 'physical-continue-last-stand' &&
        !state.physical!.lastStand
          ? loadLastStandSource(store.physicalPackPath, state.physical!.raw)
          : undefined;
      const result = applyPhysicalCycle(state, playerId, command, lastStand);
      advance(state);
      return result;
    }
    if (command.type === 'CYCLE_INPUT')
      throw new ApiError(409, 'CYCLE_REQUEST_CHANGED', 'Nessuna conseguenza ordinaria corrente.');
    if (state.scenario) allowScenarioPlay(state, command);
    if (
      (!state.scenario && state.mapGeneration) ||
      (!state.scenario &&
        store.generator.gatesPlay(state) &&
        command.type !== 'OPEN_DEMO' &&
        command.type !== 'RESOLVE_DEMO')
    )
      throw new ApiError(
        409,
        'ADVENTURE_STARTUP_PENDING',
        'La mappa dell’avventura va creata e il suo avvio deve essere completato prima di giocare.',
      );
    if (command.type === 'SET_GROUP_SIZE') {
      if (store.generator.fixed && command.playerCount !== store.generator.fixed.company.length)
        throw new ApiError(409, 'GROUP_CONFLICT', 'Questa avventura richiede tre giocatori.');
      const result = applyGroup(state, command);
      advance(state);
      return { requestId, type: command.type, appliedRevision: state.revision, ...result };
    }
    if (
      command.type === 'OPEN_JOURNEY_MAP' ||
      command.type === 'START_TRAVEL' ||
      command.type === 'MOVE_HERO'
    ) {
      const result = applyJourneyCommand(state, playerId, command, store.journeyPlan);
      advance(state);
      return { requestId, type: command.type, appliedRevision: state.revision, ...result };
    }
    if (
      command.type === 'START_ROUNDS' ||
      command.type === 'START_TURN' ||
      command.type === 'END_TURN' ||
      command.type === 'BEGIN_SHADOW' ||
      command.type === 'START_INTERACTION_TEST' ||
      command.type === 'CONFIRM_SHADOW_STEP' ||
      command.type === 'END_RALLY'
    ) {
      const result = applyRoundCommand(state, playerId, command);
      const source = state.scenario
        ? {
            heroId: 'heroId' in command ? command.heroId : null,
            sourceTurnId: command.type === 'END_TURN' ? command.turnId : result.turnId,
          }
        : {};
      advance(state);
      return {
        requestId,
        type: command.type,
        appliedRevision: state.revision,
        ...result,
        ...source,
      };
    }
    if (
      command.type === 'START_SCOUT' ||
      command.type === 'START_RALLY_SCOUT' ||
      command.type === 'RESOLVE_SCOUT' ||
      command.type === 'DISCARD_PREPARED_SKILL'
    ) {
      const result = applyScouting(state, playerId, command);
      advance(state);
      return { requestId, type: command.type, appliedRevision: state.revision, ...result };
    }
    if (
      command.type === 'START_SKILL_TEST' ||
      command.type === 'RESOLVE_SKILL_TEST' ||
      command.type === 'GAIN_INSPIRATION' ||
      command.type === 'CONVERT_FATE'
    ) {
      const hero = applySkillTest(state, playerId, command);
      advance(state);
      return {
        requestId,
        type: command.type,
        appliedRevision: state.revision,
        heroId: hero.heroId,
        testId: state.skillTest?.id ?? null,
        inspiration: hero.inspiration,
      };
    }
    if (
      command.type === 'SELECT_HEROES' ||
      command.type === 'CONFIGURE_HERO' ||
      command.type === 'PREPARE_COMPANY'
    ) {
      const fixed = store.generator.fixed;
      if (fixed) {
        if (command.type === 'CONFIGURE_HERO')
          throw new ApiError(
            409,
            'HERO_UNAVAILABLE',
            'Ruolo ed equipaggiamento sono già assegnati per questa mappa.',
          );
        if (command.type === 'SELECT_HEROES' && command.heroIds.length > 1)
          throw new ApiError(409, 'HERO_SELECTION', 'Scegli un solo eroe.');
        if (command.type === 'PREPARE_COMPANY') checkFixedCompany(state, fixed);
      }
      applyPreparation(state, playerId, command);
      if (fixed && command.type === 'SELECT_HEROES') configureFixedCompany(state, fixed);
      advance(state);
      return {
        requestId,
        type: command.type,
        appliedRevision: state.revision,
        preparationStatus: state.preparation!.status,
      };
    }
    if (command.type === 'OPEN_DEMO') {
      if (
        (state.demo?.id ?? null) !== command.expectedDemoId ||
        (state.demo && state.demo.choice === null)
      ) {
        throw new ApiError(
          409,
          'DEMO_CHANGED',
          'La prova è già aperta o è cambiata. Guarda lo stato aggiornato.',
        );
      }
      state.demo = { id: randomUUID(), choice: null, resolvedBy: null };
    } else {
      if (!state.demo || state.demo.id !== command.demoId || state.demo.choice !== null) {
        throw new ApiError(
          409,
          'DEMO_CLOSED',
          'Questa prova è già conclusa. Nessuna scelta è stata applicata di nuovo.',
        );
      }
      state.demo.choice = command.choice;
      state.demo.resolvedBy = playerId;
    }
    advance(state);
    return {
      requestId,
      type: command.type,
      appliedRevision: state.revision,
      demoId: state.demo.id,
      choice: state.demo.choice,
    };
  });
}

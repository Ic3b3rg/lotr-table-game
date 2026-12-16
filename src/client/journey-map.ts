import { compileSourceText } from '../scenario/text';
import { sourceText } from './source-text';
import { scenarioMapView } from '../shared/scenario-map';
import { createEncounterInspection } from './encounter-inspection';
import { createExplorationInspection } from './exploration-inspection';
import type { Catalog } from '../shared/catalog';
import { adjacent, JourneyPlanSchema, type JourneyPlan } from '../shared/journey-map';
import type { Player, Session } from '../shared/protocol';
import { refreshActions } from './actions';
import { request } from './api';
import { element, text } from './dom';
import { createGameActions } from './game-actions';
import { createMapBoard } from './map-board';

export function createJourneyMap(sync: () => Promise<void>) {
  const root = element('#journey-map');
  const status = element('#map-status');
  const select = element<HTMLSelectElement>('#map-destination');
  const agreed = element<HTMLInputElement>('#map-agreed');
  const start = element<HTMLButtonElement>('#start-travel');
  const move = element<HTMLButtonElement>('#move-hero');
  let current: Session | null = null;
  let player: Player | null = null;
  let catalog: Catalog | null = null;
  let plan: JourneyPlan | null = null;
  let planKey = '';
  let loading = false;
  let mapKey = '';
  let contextKey = '';
  let positionsKey = '';
  const commands = createGameActions(
    () => current,
    sync,
    root,
    status,
    element('#map-error'),
    controls,
  );
  const inspection = createEncounterInspection(root, async (intent) => {
    const done = await commands.submit(intent);
    if (done) element('#scenario-status').focus();
    return done;
  });
  const exploration = createExplorationInspection(root, async (intent) => {
    const done = await commands.submit(intent);
    if (done) element('#scenario-status').focus();
    return done;
  });
  const tokens = element('#map-nodes');
  const visibleHeroes = (session: Session) =>
    session.scenario?.battle && !session.scenario.battle.placements.some((p) => p.kind === 'hero')
      ? []
      : (session.journey?.heroes ?? []);
  const board = createMapBoard((id) => {
    select.value = id;
    commands.clear();
    controls();
  });

  function controls() {
    if (!current || !catalog) return;
    const journey = current.journey;
    const round = current.round;
    const pending = Boolean(
      current.combat?.current ||
        current.combat?.pending ||
        current.scenario?.pending ||
        current.physical?.active ||
        current.physical?.lastStand?.terminal ||
        current.scout ||
        current.skillTest?.status === 'converting',
    );
    const active = current.preparation?.heroes.find((hero) => hero.heroId === round?.activeHeroId);
    const own = Boolean(active && active.playerId === player?.id && round?.phase === 'action');
    const progress = round?.heroes.find((hero) => hero.heroId === active?.heroId);
    const position = journey?.heroes.find((hero) => hero.heroId === active?.heroId);
    const remaining = journey?.travel?.remaining ?? 0;
    const grant =
      current.physical?.cycle?.heroes.find((h) => h.heroId === active?.heroId)?.travelMoves ?? 2;
    start.textContent = `Inizia viaggio · 1 azione, ${grant} ${grant === 1 ? 'movimento' : 'movimenti'}`;
    element('#map-view').hidden = !journey;
    element('#map-open-form').hidden = Boolean(journey) || !plan || !player;
    const beforeTurns =
      !round ||
      (round.phase === 'action' &&
        !round.activeHeroId &&
        round.heroes.every((hero) => !hero.turnEnded && hero.actionsUsed === 0));
    element<HTMLButtonElement>('#map-open').dataset.blocked = String(
      !agreed.checked || pending || !beforeTurns,
    );
    element('#map-title').textContent =
      journey?.definition.label ?? plan?.definition.label ?? 'La mappa del viaggio';
    element('#map-personal-controls').hidden = !journey || !own;
    start.dataset.blocked = String(
      !own || !journey || pending || (progress?.actionsUsed ?? 2) >= 2,
    );
    const destination = journey?.definition.spaces.find((space) => space.id === select.value);
    const view = scenarioMapView(current);
    const provocation = view?.groups.some((g) => !g.exhausted && g.spaceId === position?.spaceId);
    if (provocation && !current.combat) start.dataset.blocked = 'true';
    const unexplored = !!destination && !!view?.unexplored.includes(destination.id);
    const explorationBlocked = unexplored && !current.explorationFingerprints[destination!.id];
    move.textContent = unexplored ? 'Entra ed esplora · 1 movimento' : 'Conferma movimento';
    const canMove =
      !explorationBlocked &&
      Boolean(
        position &&
          destination &&
          journey &&
          adjacent(journey.definition, position.spaceId, destination.id),
      );
    move.dataset.blocked = String(
      !own || pending || (provocation && !current.combat) || remaining < 1 || !canMove,
    );
    element('#map-budget').textContent =
      `Azioni disponibili: ${2 - (progress?.actionsUsed ?? 0)} · Movimenti del viaggio: ${remaining}`;
    const origin = journey?.definition.spaces.find((space) => space.id === position?.spaceId);
    element('#map-preview').textContent =
      provocation && current.combat
        ? 'Prima di uscire, risolvi una provocazione da ogni gruppo pronto nella casella. Il movimento riprende dopo tutte le conseguenze e usa il residuo una sola volta.'
        : provocation
          ? 'Un gruppo nemico pronto è nella casella dell’eroe. Viaggiare o interagire richiede una provocazione; il combattimento non è ancora disponibile. Puoi concludere il turno senza spendere altre azioni.'
          : !destination
            ? 'Seleziona una casella prima di confermare il movimento.'
            : explorationBlocked
              ? 'Questa tessera è da esplorare. La sua esplorazione fonte non è ancora disponibile: nessun movimento viene consumato.'
              : canMove
                ? unexplored
                  ? `${origin!.label} → ${destination.label}. Prima dell’ingresso leggi la conferma: puoi annullare gratuitamente. Entrare usa 1 movimento; completa l’esplorazione prima di riprendere il viaggio.`
                  : `${origin!.label} → ${destination.label}. Il movimento usa un residuo del viaggio; non consuma un’altra azione.`
                : 'La destinazione deve essere adiacente alla posizione attuale, attraverso un collegamento valido.';
    let message = !journey
      ? plan
        ? beforeTurns
          ? 'Il tratto è disponibile. Concordate insieme la collocazione iniziale.'
          : 'Potete aprire il tratto all’inizio di un round, prima dei turni.'
        : loading
          ? 'Caricamento della mappa…'
          : 'La mappa non è ancora caricata su questo PC.'
      : pending
        ? current.scenario?.explorations?.active
          ? `Completa l’esplorazione nell’avventura. L’ingresso è già pagato; movimenti residui salvati: ${remaining}.`
          : round?.phase === 'shadow'
            ? 'L’Ombra è in corso. Seguite l’istruzione dell’avventura qui sotto.'
            : 'Concludi la richiesta corrente: il viaggio rimane salvato.'
        : own
          ? `${catalog.heroes.find((hero) => hero.id === active!.heroId)!.name.text} · ${origin!.label} · ${remaining} ${remaining === 1 ? 'movimento disponibile' : 'movimenti disponibili'}.`
          : round?.activeHeroId
            ? 'Il proprietario dell’eroe di turno conferma i movimenti dalla vista personale.'
            : round?.heroes.every((hero) => hero.turnEnded)
              ? 'I turni sono conclusi. Le posizioni sono salvate; consulta il prossimo passo nella guida al tavolo.'
              : 'Le posizioni sono salvate. Inizia un turno nella Fase di Azione per viaggiare.';
    if (status.textContent !== message) status.textContent = message;
    if (journey) board.update(visibleHeroes(current), round?.activeHeroId ?? null, select.value);
    refreshActions();
  }

  async function load(generation: string) {
    loading = true;
    try {
      const next = JourneyPlanSchema.nullable().parse(await request('/api/journey-map-plan'));
      if (current?.generation === generation) {
        plan = next;
        planKey = generation;
      }
    } catch {
      planKey = '';
    } finally {
      loading = false;
      controls();
    }
  }
  agreed.oninput = () => {
    commands.clear();
    controls();
  };
  select.onchange = () => {
    commands.clear();
    controls();
  };
  element<HTMLFormElement>('#map-open-form').onsubmit = (event) => {
    event.preventDefault();
    if (plan && agreed.checked) {
      void commands
        .submit({
          type: 'OPEN_JOURNEY_MAP',
          planId: plan.definition.id,
          planHash: plan.hash,
          agreed: true,
        })
        .then(() => {
          if (current?.journey && element('#map-error').hidden) element('#map-viewport').focus();
        });
    }
  };
  start.onclick = () => {
    const round = current?.round;
    const journey = current?.journey;
    if (journey && round?.turnId && round.activeHeroId)
      void commands.submit(
        {
          type: 'START_TRAVEL',
          mapId: journey.id,
          roundId: round.id,
          turnId: round.turnId,
          heroId: round.activeHeroId,
        },
        true,
      );
  };
  element<HTMLFormElement>('#map-move-form').onsubmit = (event) => {
    event.preventDefault();
    const journey = current?.journey;
    const round = current?.round;
    const position = journey?.heroes.find((hero) => hero.heroId === round?.activeHeroId);
    if (journey && round?.turnId && position) {
      if (scenarioMapView(current!)?.unexplored.includes(select.value)) {
        exploration.open(select.value);
        return;
      }
      void commands.submit(
        {
          type: 'MOVE_HERO',
          mapId: journey.id,
          roundId: round.id,
          turnId: round.turnId,
          heroId: position.heroId,
          fromSpaceId: position.spaceId,
          destinationSpaceId: select.value,
        },
        true,
      );
    }
  };
  return {
    update(session: Session, identity: Player | null, content: Catalog | null) {
      current = session;
      player = identity;
      inspection.update(session, identity, content);
      exploration.update(session, identity, content);
      catalog = content;
      root.hidden = !content || session.preparation?.status !== 'prepared';
      if (root.hidden || !catalog) return;
      if (!session.journey && planKey !== session.generation && !loading)
        void load(session.generation);
      const view = scenarioMapView(session);
      element('#map-scope').textContent = session.scenario?.battle
        ? 'Mappa di battaglia: dieci caselle. I muri segnati bloccano i passaggi; scegli una casella adiacente attraverso un collegamento libero. Piazzamenti e posizioni restano salvati.'
        : session.scenario
          ? 'La mappa mostra le tessere rivelate dall’avventura. Le tessere tratteggiate sono ancora da esplorare. Seleziona una casella adiacente per entrarvi; le posizioni e i collegamenti provengono dalla mappa salvata.'
          : 'Questa mappa permette di provare il movimento. Seleziona una casella collegata per spostare il tuo eroe.';
      const nextMap = `${session.generation}:${session.journey?.id}:${JSON.stringify(session.scenario?.tiles)}:${session.scenario?.instances
        .filter((i) => i.visible)
        .map((i) => i.id)
        .join(
          ',',
        )}:${JSON.stringify(session.scenario?.enemies?.groups)}:${JSON.stringify(session.scenario?.explorationMarkers)}:${JSON.stringify(session.scenario?.battle?.placements)}`;
      if (mapKey !== nextMap) {
        mapKey = nextMap;
        agreed.checked = false;
        if (session.journey) {
          element('#map-view').hidden = false;
          const visibleDefinition = view?.definition ?? session.journey.definition;
          board.draw(
            visibleDefinition,
            visibleHeroes(session),
            catalog,
            new Set(view?.unexplored ?? []),
            view?.markers ?? [],
          );
          tokens.replaceChildren(
            ...(view?.nodes ?? []).map((n) => {
              const cap = session.scenario?.pack.manifest.battleStartup;
              const kind = n.content.nodeType;
              let label =
                kind === 'person' ? 'Persona' : kind === 'threat' ? 'Minaccia' : 'Ricerca';
              if (cap?.version === 'source-camp-departure-A4-v1') {
                const guest = cap.story.guests.find((g) => g.handler === n.content.fsmSource);
                const search = cap.instructions
                  .filter((i) => i.op === 'lead' && i.kind === 'search')
                  .findIndex((i) => i.op === 'lead' && i.handler === n.content.fsmSource);
                if (kind === 'person') label = guest?.name ?? 'Locandiera';
                if (kind === 'threat') label = 'Incendio';
                if (kind === 'search')
                  label = ['Cortile', 'Gatto', 'Libri', 'Finestra'][search] ?? label;
              }
              const b = text(
                'button',
                `${label} · ${visibleDefinition.spaces.find((s) => s.id === n.spaceId)!.label}`,
                'map-node',
              ) as HTMLButtonElement;
              b.type = 'button';
              b.dataset.instanceId = n.instanceId;
              b.onclick = () => {
                inspection.open(n.instanceId);
              };
              return b;
            }),
          );
          for (const group of view?.groups ?? []) {
            const details = document.createElement('details');
            const summary = text(
              'summary',
              `${group.figures.length} ${group.name} · ${group.exhausted ? 'Esaurito' : 'Pronto'}${group.tokenId >= 0 ? ` · Stendardo ${group.tokenId + 1}` : ''}`,
            );
            details.append(
              summary,
              text('p', visibleDefinition.spaces.find((s) => s.id === group.spaceId)!.label),
            );
            for (const [index, figure] of group.figures.entries())
              details.append(
                text(
                  'p',
                  `Figura ${index + 1}: salute ${figure.health}, armatura ${figure.armor}, stregoneria ${figure.sorcery}.`,
                ),
              );
            for (const bonus of group.bonuses) {
              details.append(
                text('strong', bonus.name),
                sourceText(compileSourceText(bonus.description)),
              );
            }
            details.append(
              text(
                'p',
                session.combat
                  ? 'Gruppo in gioco. Un eroe nella sua casella deve provocare prima di viaggiare o interagire. Seguite la richiesta di combattimento fino al ritorno.'
                  : 'Gruppo in gioco. Combattimento e attivazioni richiedono le rispettive capacità. Un eroe nella sua casella deve provocare prima di viaggiare o interagire; quel seguito resta bloccato.',
              ),
            );
            tokens.append(details);
          }
          select.replaceChildren(
            ...[
              '',
              ...(view?.definition ?? session.journey.definition).spaces.map((space) => space.id),
            ].map((id) => {
              const option = document.createElement('option');
              option.value = id;
              option.textContent =
                session.journey!.definition.spaces.find((space) => space.id === id)?.label ??
                'Scegli una casella sulla mappa';
              return option;
            }),
          );
        }
      }
      const nextContext = `${nextMap}:${identity?.id}:${session.round?.id}:${session.round?.phase}:${session.round?.turnId}:${session.journey?.heroes.find((hero) => hero.heroId === session.round?.activeHeroId)?.spaceId}`;
      if (contextKey !== nextContext) {
        select.value = '';
        agreed.checked = false;
        commands.clear();
        contextKey = nextContext;
      }
      const nextPositions = `${nextMap}:${JSON.stringify(session.journey?.heroes)}`;
      if (positionsKey !== nextPositions) {
        element('#map-positions').replaceChildren(
          ...visibleHeroes(session).map((hero) =>
            text(
              'li',
              `${catalog!.heroes.find((entry) => entry.id === hero.heroId)!.name.text} · ${hero.removed ? 'Sconfitto · figura rimossa' : session.journey!.definition.spaces.find((space) => space.id === hero.spaceId)!.label}`,
            ),
          ),
        );
        positionsKey = nextPositions;
      }
      controls();
    },
  };
}

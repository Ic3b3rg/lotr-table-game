import type { Catalog } from '../shared/catalog';
import type { Player, Session } from '../shared/protocol';
import type { ScenarioOfferSchema } from '../shared/scenario';
import type { z } from 'zod';
import { findSkillCard } from '../shared/skill-cards';
import { element, text } from './dom';
import { sourceText } from './source-text';
import { createGameActions } from './game-actions';
import { campaignSkillCards, cardButton, type CardReader } from './cards';
import { refreshActions } from './actions';
import { createPhysicalControls } from './physical';
import { STAT_LABELS } from '../shared/skill-tests';
export function createScenario(sync: () => Promise<void>, reader: CardReader) {
  const root = element('#scenario'),
    status = element('#scenario-status'),
    body = element('#scenario-message');
  const start = element<HTMLFormElement>('#scenario-start-form'),
    agreed = element<HTMLInputElement>('#scenario-agreed'),
    next = element<HTMLButtonElement>('#scenario-next');
  let current: Session | null = null,
    player: Player | null = null,
    catalog: Catalog | null = null,
    offer: z.infer<typeof ScenarioOfferSchema> | null = null,
    key = '',
    resultsKey = '',
    progressKey = '';
  const commands = createGameActions(
    () => current,
    sync,
    root,
    status,
    element('#scenario-error'),
    controls,
  );
  const physical = createPhysicalControls((intent) => {
    void commands.submit(intent, true);
  }, reader);
  function controls() {
    if (!current) return;
    const sc = current.scenario,
      q = sc?.pending;
    root.hidden = !sc && current.mapGeneration?.status !== 'frozen';
    start.hidden = !!sc || !offer?.available || !player;
    element<HTMLButtonElement>('#scenario-start').dataset.blocked = String(
      !agreed.checked || !offer?.available,
    );
    const own = !!player && (!q?.actorPlayerId || q.actorPlayerId === player.id);
    const openCards = !!q && (q.kind === 'scout' || q.kind === 'test') && q.stage === 'revealed';
    next.hidden =
      !q ||
      !own ||
      openCards ||
      q.kind === 'physical' ||
      q.kind === 'choice' ||
      q.kind === 'sprint' ||
      q.kind === 'source-attack' ||
      q.kind === 'hero-choice';
    if (sc?.conclusion) next.hidden = true;
    next.textContent =
      q?.kind === 'scout'
        ? 'Rivela Scoperta 2'
        : q?.kind === 'test'
          ? 'Rivela per Spirito 1'
          : q?.kind === 'handoff'
            ? 'Inizia la Fase di Azione'
            : q?.kind === 'placement' ||
                q?.kind === 'deployment' ||
                q?.kind === 'exploration-markers'
              ? 'Conferma il piazzamento'
              : q?.kind === 'objective'
                ? 'Conferma l’obiettivo'
                : 'Continua';
    const hero = catalog?.heroes.find((h) => h.id === q?.heroId),
      actor = current.players.find((p) => p.id === q?.actorPlayerId);
    const active = current.round?.activeHeroId;
    const activeHero = catalog?.heroes.find((h) => h.id === active);
    const turnsEnded =
      sc?.pack.manifest.scope === 'original-encounter-v1' &&
      current.round?.heroes.every((h) => h.turnEnded);
    const sourcePhases =
      !!sc?.pack.manifest.rounds || !!sc?.battleRound || !!sc?.mainMission || !!sc?.patrol;
    const explorer =
      sc?.explorations?.attempts.find((a) => a.id === sc.explorations?.active) ||
      (sc?.mainMission ?? sc?.patrol)?.exploring;
    const searchOwner =
      q &&
      sc?.pack.manifest.searches?.encounters.some((e) =>
        sc.instances.some((i) => i.id === q.instanceId && i.prefab === e.prefab),
      );
    const tokenOwner =
      q &&
      sc?.pack.manifest.threatTokens?.encounters.find((e) =>
        sc.instances.some((i) => i.id === q.instanceId && i.prefab === e.prefab),
      );
    const lastAttempt = sc?.play?.attempts.at(-1);
    const lastToken =
      lastAttempt &&
      sc?.pack.manifest.threatTokens?.encounters.find((e) =>
        sc.instances.some((i) => i.id === lastAttempt.instanceId && i.prefab === e.prefab),
      );
    const returnedInCurrentTurn =
      lastAttempt?.returned &&
      current.round?.phase === 'action' &&
      active === lastAttempt.heroId &&
      current.round.id === lastAttempt.roundId &&
      current.round.turnId === lastAttempt.turnId;
    const lastTest = sc?.play?.tests.filter((t) => t.attemptId === lastAttempt?.id).at(-1);
    const retryFailed =
      tokenOwner?.role === 'retry' &&
      lastTest &&
      lastTest.target !== null &&
      lastTest.successes < lastTest.target;
    const message = !sc
      ? (offer?.reason ?? 'Controllo del materiale dell’avventura…')
      : current.physical?.cycle?.pending
        ? `${current.players.find((p) => p.id === current!.physical!.active?.actorPlayerId)?.name ?? 'Il proprietario indicato'} completa la capacità qui sotto. Il comando ordinario riprende soltanto dopo tutti i figli.`
        : current.combat?.current?.kind === 'provocation' &&
            (sc?.pack.manifest.baseProducts || sc?.pack.manifest.threatTokens)
          ? 'Completa la provocazione nella sezione Combattimento. La richiesta dell’incontro resta sospesa fino al ritorno; segui le carte e le conseguenze indicate.'
          : q?.kind === 'physical'
            ? current.physical?.active?.kind === 'gate'
              ? 'La conseguenza è sospesa. Carte e costi sono salvati; consulta il motivo qui sotto.'
              : sc.phase === 'setup' && (sc.pack.manifest.startupPreparation || sc.battle)
                ? `${hero?.name.text ?? 'L’eroe indicato'} · agisce ${actor?.name ?? 'il suo proprietario'}. Completa le carte e l’eventuale capacità di preparazione qui sotto. Gli altri eroi attendono; l’avvio riprende dallo stesso passo.`
                : tokenOwner
                  ? `${hero?.name.text ?? 'L’eroe indicato'} · agisce ${actor?.name ?? 'il suo proprietario'}. L’azione è già pagata. Risolvi la prova con le carte e le conversioni qui sotto; poi segui l’esito e le conseguenze del segnalino.`
                  : searchOwner
                    ? `${hero?.name.text ?? 'L’eroe indicato'} · agisce ${actor?.name ?? 'il suo proprietario'}. L’azione è già pagata. Completa l’effetto con le carte qui sotto, poi conferma il messaggio per rimuovere il segnalino e riprendere il viaggio.`
                    : `${actor?.name ?? 'Il proprietario indicato'} risolve la decisione qui sotto. La fonte riprende dopo le conseguenze.`
            : q?.kind === 'sprint'
              ? current.combat?.current
                ? 'Completa la provocazione qui sotto. Lo Scatto attende; azione e carte della prova restano salvate.'
                : `${hero?.name.text ?? 'L’eroe indicato'} · agisce ${actor?.name ?? 'il suo proprietario'}. Prova fallita, azione già pagata. Puoi scattare di 1 casella oppure rimanere qui; poi rimuovi il segnalino e riprendi il turno. Il viaggio conserva i suoi movimenti.`
              : q?.kind === 'source-attack'
                ? `${actor?.name ?? 'Il proprietario indicato'} può attaccare con ${hero?.name.text ?? 'il suo eroe'} il gruppo appena collocato, senza un’altra azione. Scegli le armi nel Combattimento oppure rinuncia qui; gli altri partecipanti attendono il ritorno all’incontro.`
                : q?.kind === 'deployment' && sc.pack.manifest.firstCombat
                  ? `${actor?.name ?? 'Il proprietario indicato'} conferma il gruppo e la casella indicati qui sotto. Il costo dell’interazione è già pagato; la collocazione non usa un’altra azione.`
                  : q?.kind === 'hero-choice'
                    ? `${actor?.name ?? 'Il proprietario indicato'} registra l’eroe destinatario concordato dalla Compagnia. Può essere diverso da ${hero?.name.text ?? 'chi ha agito'}. Il titolo si prepara subito; il costo dell’interazione è già pagato.`
                    : q?.kind === 'choice'
                      ? `${actor?.name ?? 'Il proprietario indicato'} sceglie come proseguire. L’azione è già pagata; la scelta è obbligatoria.`
                      : q?.kind === 'message' && tokenOwner
                        ? retryFailed
                          ? `${hero?.name.text ?? 'L’eroe indicato'} · agisce ${actor?.name ?? 'il suo proprietario'}. Prova fallita e azione già pagata. Conferma il messaggio: il segnalino resta visibile. Un nuovo tentativo richiede una nuova azione.`
                          : `${hero?.name.text ?? 'L’eroe indicato'} · agisce ${actor?.name ?? 'il suo proprietario'}. Conseguenza completata e azione già pagata. Conferma il messaggio per rimuovere il segnalino e riprendere il turno, conservando i movimenti del viaggio.`
                        : q?.kind === 'message' && searchOwner
                          ? `${hero?.name.text ?? 'L’eroe indicato'} · agisce ${actor?.name ?? 'il suo proprietario'}. Effetto completato e azione già pagata. Conferma il messaggio: il segnalino viene rimosso e il viaggio riprende con i movimenti residui.`
                          : q && explorer
                            ? `${actor?.name ?? 'Il proprietario indicato'} continua l’esplorazione con ${hero?.name.text ?? 'l’eroe di turno'}. L’ingresso ha usato 1 movimento, senza altre azioni. Movimenti residui: ${current.journey?.travel?.remaining ?? 0}. Segui l’istruzione qui sotto.`
                            : q?.heroId
                              ? `${hero?.name.text ?? 'L’eroe indicato'} · agisce ${actor?.name ?? 'il suo proprietario'}. ${openCards ? 'Completa le carte rivelate qui sotto.' : 'Rivela le carte richieste.'}`
                              : q
                                ? 'Un partecipante conferma per il gruppo.'
                                : lastToken && returnedInCurrentTurn
                                  ? lastToken.role === 'retry' &&
                                    sc.instances.find((i) => i.id === lastAttempt.instanceId)
                                      ?.visible
                                    ? 'Il segnalino resta in attesa. Puoi ispezionarlo gratuitamente; riprovare richiede una nuova azione nel turno di un eroe nella sua casella.'
                                    : 'Interazione conclusa e progressi salvati. Continua il turno dalla mappa oppure scegli il prossimo eroe quando il turno termina.'
                                  : activeHero
                                    ? `Avvio completato · ${activeHero.name.text} è di turno. Apri la mappa per viaggiare.`
                                    : sourcePhases && current.round?.phase === 'rally'
                                      ? 'Riorganizzazione · ogni proprietario completa Scoperta. Il nuovo round attende tutti gli eroi.'
                                      : sourcePhases && current.round?.phase === 'shadow'
                                        ? 'Ombra · leggete il prossimo passo nella sezione del round.'
                                        : sourcePhases && turnsEnded
                                          ? 'I turni sono conclusi. Il gruppo può iniziare l’Ombra nella sezione del round.'
                                          : turnsEnded
                                            ? 'I turni sono conclusi. I progressi sono salvati; la Fase di Ombra originale non è ancora disponibile.'
                                            : 'Avvio completato · scegliete il prossimo eroe di turno.';
    const atInn = sc?.pack.manifest.battleStartup?.version === 'source-camp-departure-A4-v1';
    const fires = atInn
      ? (sc.battle?.placements.filter((p) => p.kind === 'threat').length ?? 0)
      : 0;
    const battleMessage =
      sc?.battleRound && sc.phase === 'action'
        ? q
          ? `${actor?.name ?? 'La compagnia'} completa l’istruzione indicata. La fase riprende dopo tutte le conseguenze.`
          : current.round?.phase === 'shadow'
            ? 'Ombra · seguite attivazioni, oscurità, eventi e aumento della minaccia nel pannello del round.'
            : current.round?.phase === 'rally'
              ? 'Riorganizzazione · ogni proprietario completa la propria Scoperta.'
              : atInn
                ? fires
                  ? `Restano ${fires} incendi. Raggiungi una fiamma e selezionala sulla mappa per tentare di spegnerla.`
                  : activeHero
                    ? `${activeHero.name.text} è di turno. Raggiungi un ospite sulla mappa e tocca il suo nome per scegliere come interagire.`
                    : 'Scegliete il prossimo eroe. Potete leggere le opzioni di ogni ospite senza spendere azioni.'
                : message
        : sc?.battle
          ? sc.phase === 'setup'
            ? q?.actorPlayerId
              ? `${actor?.name ?? 'Il proprietario indicato'} completa le carte di ${hero?.name.text ?? 'questo eroe'}. ${current.physical?.active?.kind === 'decision' ? current.physical.active.title : 'Segui la capacità indicata.'} Le altre viste attendono. Ricaricare conserva questa scelta.`
              : `Avventura ${atInn ? 4 : 2} · seguite il piazzamento sulla mappa. Le scelte vengono salvate automaticamente.`
            : activeHero
              ? current.combat
                ? `Avventura2 · ${activeHero.name.text} è di turno. Attacca dal pannello dei nemici oppure viaggia dalla mappa; i muri bloccano il passaggio.`
                : `Avventura2 · ${activeHero.name.text} è di turno. Viaggia dalla mappa; i muri bloccano il passaggio.`
              : 'Avventura2 · allestimento completato. Scegliete il primo eroe di turno. Il seguito degli incontri richiede le proprie capacità.'
          : message;
    const phaseMessage =
      current.physical?.nextShadow?.enabled === false
        ? 'Ombra in attesa. Leggete il motivo nella sezione del round.'
        : battleMessage;
    if (status.textContent !== phaseMessage) status.textContent = phaseMessage;
    root.dataset.request = q?.id ?? '';
    root.dataset.kind = q?.kind ?? '';
    element('#scenario-cards-link').hidden = !openCards;
    element<HTMLAnchorElement>('#scenario-cards-link').href =
      q?.kind === 'scout' ? '#scouting' : '#skill-tests';
    element('#scenario-turn-link').hidden = sc?.phase !== 'action';
    const turnLink = element<HTMLAnchorElement>('#scenario-turn-link');
    turnLink.hidden ||= !!turnsEnded && !sourcePhases;
    turnLink.textContent = active
      ? 'Apri la mappa del turno'
      : sourcePhases && turnsEnded
        ? 'Apri il round'
        : 'Scegli il prossimo turno';
    turnLink.href = active ? '#journey-map' : '#rounds';
    element('#scenario-limit').hidden = sc?.phase !== 'action';
    if (current.physical?.cycle)
      element('#scenario-limit').textContent =
        'Turni, viaggio e Riorganizzazione usano gli effetti attivi. Gli incontri originali, il combattimento e l’Ombra originale restano da implementare; le conferme Ombra della fonte sintetica sono manuali.';
    if (sc?.pack.manifest.scope === 'original-encounter-v1')
      element('#scenario-limit').textContent = sc.pack.manifest.exploration
        ? 'Puoi esplorare le tessere abilitate e rivelarne i segnalini. Il segnalino iniziale è giocabile; gli altri incontri, combattimento, Ombra e seguito dell’avventura richiedono ancora i loro effetti.'
        : 'Il segnalino iniziale certificato è giocabile. Ulteriori incontri ed esplorazioni, combattimento, Ombra e seguito dell’avventura richiedono ancora i loro effetti.';
    if (sourcePhases)
      element('#scenario-limit').textContent =
        'Il passaggio senza nemici a Ombra e Riorganizzazione è disponibile. Altri incontri, combattimento ed eventi successivi mantengono i propri limiti: l’avventura completa è ancora in sviluppo.';
    if (sc?.pack.manifest.followup)
      element('#scenario-limit').textContent =
        'Il seguito del timer e i piazzamenti obbligatori della minaccia sono disponibili. I gruppi apparsi attendono la prossima Ombra: non si attivano in questa fase. Combattimento, provocazione, successive attivazioni e altri incontri conservano i propri limiti.';
    if (current.combat)
      element('#scenario-limit').textContent = sc?.pack.manifest.combat?.source.shadow
        ? 'Attacchi, provocazioni e attivazioni dell’Ombra usano carte, capacità e conseguenze reali. Seguite le richieste fino alle Scoperte e al prossimo turno. L’avventura completa è ancora in sviluppo.'
        : 'Attacchi e provocazioni usano carte, capacità e conseguenze reali. Le successive attivazioni dell’Ombra e il seguito dell’avventura richiedono ancora i loro effetti.';
    if (sc?.pack.manifest.clues)
      element('#scenario-limit').textContent = sc.pack.manifest.lair
        ? 'Seguite gli indizi fino al covo. Cercate un passaggio, completate le prove con le carte e conservate il progresso fra i tentativi. Il successo conduce ai premi e al primo campo.'
        : 'I quattro incontri che custodiscono gli indizi sono giocabili. Ogni traccia aggiorna la missione e rivela i luoghi previsti. Seguite le richieste fino al ritorno al turno. L’interazione finale del covo e la conclusione dell’avventura richiedono ancora i loro effetti.';
    if (sc?.pack.manifest.threatContinuations)
      element('#scenario-limit').textContent =
        (sc.pack.manifest.clues ? 'Gli incontri degli indizi restano giocabili. ' : '') +
        `Le soglie abilitate seguono messaggi e collocazioni fino al ritorno al round oppure alla conclusione per minaccia. I gruppi appena collocati attendono la prossima Ombra. Altri incontri e benefici non disponibili conservano i propri limiti.${sc.pack.manifest.lair ? '' : ' La vittoria attende il proprio seguito.'}`;
    if (sc?.pack.manifest.linked)
      element('#scenario-limit').textContent +=
        ' Nei due luoghi collegati, seguite visita, recupero e ritorno. La consegna indicata costa 1 azione; chi ha agito sceglie il destinatario del titolo, che lo prepara subito.';
    if (sc?.battle && !sc.battleRound)
      element('#scenario-limit').textContent =
        `Minaccia ${sc.globals.battleThreat ?? 0} · soglia ${sc.globals.battleThreshold ?? 0} · limite ${sc.globals.battleLimit ?? 0}. Sapienza ${sc.play?.lore ?? sc.battle.campaign.lore}. ${
          current.combat
            ? 'Attacchi e provocazioni seguono carte, risposta nemica e conseguenze fino al ritorno al turno. Il pannello indica i terreni o le riserve ancora necessari prima dei costi. Incontri e prossima Ombra attendono le proprie istruzioni.'
            : 'I turni e il viaggio sulla mappa sono disponibili. Incontri, combattimento e prossima Ombra richiedono le proprie istruzioni prima di proseguire.'
        }`;
    if (sc?.battleRound)
      element('#scenario-limit').textContent =
        `Minaccia ${sc.battleRound.threat} · limite ${sc.battleRound.limit}. Sapienza ${sc.play?.lore ?? 0}. ${atInn ? (fires ? 'Ogni incendio aumenta la minaccia di 1 durante l’Ombra. Per spegnerlo spendi 1 azione e supera la prova di Agilità.' : 'Interagire costa 1 azione. Confrontate gli indizi prima di confermare l’accusa.') : 'Le attivazioni, gli eventi e le Scoperte seguono l’ordine dell’avventura. Le interazioni dei segnalini restano in attesa delle proprie istruzioni.'}`;
    if (sc?.journeyStartup)
      element('#scenario-limit').textContent = sc.pack.manifest.journeyStartup?.provocationPolicy
        ? 'Il primo turno, il viaggio e le provocazioni sono disponibili. Il seguito degli incontri, gli attacchi e la prossima Ombra attendono le proprie istruzioni.'
        : 'Il primo turno e il viaggio sono disponibili. Il seguito degli incontri, le provocazioni e la prossima Ombra attendono le proprie istruzioni.';
    if (sc?.patrol)
      element('#scenario-limit').textContent =
        sc.phase === 'setup'
          ? 'Seguite le indicazioni sul PC. Ogni giocatore sceglie sul proprio telefono quali carte tenere.'
          : `Minaccia ${sc.patrol.threat} / ${sc.patrol.limit} · Sapienza ${sc.play?.lore ?? 0}. ${sc.objective?.id === 0 ? 'Sconfiggete il capitano e raggiungete il suo segnalino.' : sc.objective?.id === 1 ? 'Interrogate il capitano nella sua casella.' : 'Esplorate le rovine e cercate il lago. Al lago agisce chi custodisce uno scettro.'}`;
    if (sc?.mainMission)
      element('#scenario-limit').textContent =
        `Aiutate la raminga e seguite l’obiettivo. Minaccia ${sc.mainMission.threat} / ${sc.mainMission.limit} · frutti ancora da raccogliere ${sc.mainMission.remaining}. Attacchi, esplorazione, prove e Ombra seguono carte e conseguenze fino all’esito e al terzo campo. Gli altri incontri indicano gli effetti ancora in sviluppo prima di spendere azioni.`;
    refreshActions();
  }
  agreed.oninput = () => {
    commands.clear();
    controls();
  };
  start.onsubmit = (e) => {
    e.preventDefault();
    if (offer?.packFingerprint && offer.projectionFingerprint && agreed.checked)
      void commands.submit(
        {
          type: 'START_SCENARIO',
          packFingerprint: offer.packFingerprint,
          projectionFingerprint: offer.projectionFingerprint,
          agreed: true,
        },
        true,
      );
  };
  next.onclick = () => {
    const sc = current?.scenario,
      q = sc?.pending;
    if (!sc || !q) return;
    void commands.submit(
      {
        type: 'SCENARIO_INPUT',
        scenarioId: sc.id,
        packFingerprint: sc.packFingerprint,
        projectionFingerprint: sc.projectionFingerprint,
        pendingId: q.id,
        sourceFingerprint: q.fingerprint,
        heroId: q.heroId,
        input: {
          kind: q.kind === 'scout' ? 'scout-reveal' : q.kind === 'test' ? 'test-reveal' : 'ack',
        },
      },
      true,
    );
  };
  return {
    update(
      session: Session,
      identity: Player | null,
      content: Catalog | null,
      plan: z.infer<typeof ScenarioOfferSchema>,
    ) {
      current = session;
      player = identity;
      catalog = content;
      offer = plan;
      physical.update(session, identity, content);
      const sc = session.scenario,
        q = sc?.pending,
        nextKey = `${session.generation}:${sc?.id}:${q?.id}:${identity?.id}`;
      element('#scenario-title').textContent = sc?.pack.name ?? plan.name ?? 'Avvia l’avventura';
      if (key !== nextKey) {
        agreed.checked = false;
        commands.clear();
        element('#scenario-error').hidden = true;
        body.replaceChildren(...(q ? [sourceText(q.text)] : []));
        if (q?.kind === 'physical') {
          const instance = sc!.instances.find((i) => i.id === q.instanceId),
            action = sc!.pack.definitions
              .find((d) => d.source === instance?.definition)
              ?.states.find((s) => s.index === q.state)
              ?.actions.find((a) => a.index === q.action);
          if (action?.op === 'challenge' && 'scope' in action.sum) {
            const total = (action.sum.scope === 'global' ? sc!.globals : instance!.variables)[
              action.sum.name
            ];
            body.append(
              text(
                'p',
                `Progresso dell’incontro: ${total} successi accumulati. I successi di questa prova si aggiungono al totale.`,
                'company-help',
              ),
            );
          }
        }
        if (q?.kind === 'deployment') {
          const task = sc!.tasks.find(
            (t) =>
              t.kind === 'spawnRandom' &&
              t.instanceId === q.instanceId &&
              t.entry === q.entry &&
              t.action === q.action,
          );
          const attempt =
            task?.kind === 'spawnRandom'
              ? sc!.enemies!.attempts.find((a) => a.effectId === task.effectId)
              : null;
          const group =
            task?.kind === 'spawnRandom'
              ? sc!.enemies!.groups.find((g) => g.id === attempt?.groups[task.groupIndex])
              : null;
          const space = session.journey?.definition.spaces.find(
            (s) =>
              s.id ===
              (sc!.battleRound?.placement?.spaceId ??
                sc!.spaceBindings.find((b) => b.sourceId === group?.spaceId)?.id),
          );
          if (space)
            body.append(
              text(
                'p',
                `Posizione del gruppo: ${space.label}. Il segnalino sulla mappa indica questa casella.`,
                'company-help',
              ),
            );
        }
        if (
          (q?.kind === 'choice' ||
            q?.kind === 'hero-choice' ||
            q?.kind === 'sprint' ||
            q?.kind === 'source-attack') &&
          !(q.kind === 'sprint' && current.combat?.current) &&
          (!q.actorPlayerId || q.actorPlayerId === identity?.id)
        ) {
          const fields = document.createElement('fieldset'),
            legend = text(
              'legend',
              q.kind === 'source-attack'
                ? 'Attacco facoltativo · nessuna altra azione'
                : q.kind === 'sprint'
                  ? 'Scatto 1 facoltativo: scegli dove proseguire'
                  : q.kind === 'hero-choice'
                    ? 'Scegli l’eroe che riceve il titolo'
                    : 'Scegli come proseguire',
            );
          fields.append(legend);
          if (q.kind === 'source-attack') {
            const link = text(
              'a',
              'Vai al Combattimento e scegli le armi',
              'text-button',
            ) as HTMLAnchorElement;
            link.href = '#combat';
            fields.append(link);
          }
          for (const o of q.options ?? []) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'company-action';
            b.dataset.write = '';
            b.dataset.event = o.event;
            b.append(sourceText(o.label));
            b.onclick = () =>
              void commands.submit(
                {
                  type: 'SCENARIO_INPUT',
                  scenarioId: sc!.id,
                  packFingerprint: sc!.packFingerprint,
                  projectionFingerprint: sc!.projectionFingerprint,
                  pendingId: q.id,
                  sourceFingerprint: q.fingerprint,
                  heroId: q.heroId,
                  input:
                    q.kind === 'sprint'
                      ? {
                          kind: 'source-sprint',
                          destinationSpaceId: o.event === 'stay' ? null : o.event.slice(5),
                        }
                      : q.kind === 'hero-choice'
                        ? { kind: 'choose-hero', heroId: o.event }
                        : { kind: 'choice', event: o.event },
                },
                true,
              );
            fields.append(b);
          }
          body.append(fields);
        }
        const objective = element('#scenario-objective');
        objective.replaceChildren(
          ...(sc?.objective
            ? [
                text('strong', 'Obiettivo attuale: '),
                sourceText(sc.objective.text),
                ...(sc.pack.manifest.followup && sc.objective.id > 0
                  ? [
                      text(
                        'p',
                        'Per seguire la missione, consulta sempre l’obiettivo attuale qui sopra.',
                        'company-help',
                      ),
                    ]
                  : []),
              ]
            : []),
        );
        objective.hidden = !sc?.objective;
        key = nextKey;
      }
      const results = element('#scenario-results');
      const nextResults = `${session.generation}:${content?.id}:${JSON.stringify(sc?.completedSetup)}`;
      if (resultsKey !== nextResults) {
        resultsKey = nextResults;
        results.replaceChildren();
        for (const c of sc?.completedSetup ?? []) {
          const row = document.createElement('li'),
            hero = content?.heroes.find((h) => h.id === c.heroId);
          const details = document.createElement('details'),
            summary = document.createElement('summary');
          summary.textContent = `${hero?.name.text ?? c.heroId} · ${c.kind === 'scout' ? `Scoperta ${sc?.battle ? 3 : 2} completata` : `Spirito 1 ${c.outcome === 'pass' ? 'superata' : 'fallita'} · ${c.converted} conversioni · +${c.reward} ispirazione`}`;
          details.append(summary);
          const cards = text('ul', '', 'scenario-result-cards');
          for (const copy of c.revealed) {
            const card = content
              ? findSkillCard(content, copy, campaignSkillCards(session))
              : undefined;
            const li = document.createElement('li');
            if (card) li.append(cardButton(card, (caller) => reader.card(card, caller)));
            else li.textContent = copy;
            cards.append(li);
          }
          details.append(cards);
          row.append(details);
          results.append(row);
        }
      }
      const progress = element('#scenario-play-progress');
      progress.hidden = !sc?.play;
      const nextProgress = JSON.stringify([
        session.generation,
        content?.id,
        sc?.play,
        sc?.mainMission,
        sc?.patrol?.holders,
        sc?.pack.manifest.clues ? sc.globals[sc.pack.manifest.clues.counter.name] : null,
        sc?.instances.map((i) => [i.id, i.variables, i.stopped]),
        session.round?.heroes,
        session.journey?.travel,
      ]);
      if (sc?.play && progressKey !== nextProgress) {
        progressKey = nextProgress;
        const summary = [];
        if (sc.patrol)
          for (const id of new Set(sc.patrol.holders)) {
            const count = sc.patrol.holders.filter((h) => h === id).length;
            summary.push(
              text(
                'p',
                `${content?.heroes.find((h) => h.id === id)?.name.text ?? id} · ${count === 1 ? '1 scettro' : count + ' scettri'}`,
                'company-help',
              ),
            );
          }
        if (sc.mainMission) {
          const mission = sc.mainMission;
          summary.push(
            text(
              'p',
              `Frutti ancora da raccogliere: ${mission.remaining}. ${mission.found ? 'La cura può essere tentata dopo aver rimosso la freccia e preso le provviste.' : 'Aiutate la raminga e cercate i frutti indicati dall’obiettivo.'}`,
              'company-help',
            ),
          );
          for (const token of mission.tokens)
            summary.push(
              text(
                'p',
                `${content?.heroes.find((h) => h.id === token.heroId)?.name.text ?? token.heroId} · frutti posseduti: ${token.count}. Ogni frutto del personaggio che prepara l’antidoto aggiunge 1 successo alla prova.`,
                'company-help',
              ),
            );
          if (mission.lastTest) {
            const t = mission.lastTest;
            summary.push(
              text(
                'p',
                `${content?.heroes.find((h) => h.id === t.heroId)?.name.text ?? t.heroId} · ${STAT_LABELS[t.stat]} · ${t.successes} successi · totale conservato ${t.total ?? t.successes}.`,
                'company-help',
              ),
            );
          }
        }
        const clues = sc.pack.manifest.clues;
        if (clues) {
          const remaining = sc.globals[clues.counter.name];
          if (typeof remaining === 'number')
            summary.push(
              text(
                'p',
                remaining > 0
                  ? `Indizi ancora da trovare: ${remaining}.`
                  : 'Indizi raccolti: seguite l’obiettivo attuale per il covo.',
                'company-help',
              ),
            );
        }
        for (const source of sc.pack.manifest.playablePrefabs ?? []) {
          const m = sc.pack.manifest.prefabs.find((p) => p.source === source)!,
            i = sc.instances.find((i) => i.prefab === source);
          if (i && m.progress)
            summary.push(
              text(
                'p',
                `${i.stopped ? 'Segnalino concluso' : 'Ricerca disponibile'} · ${i.variables[m.progress.firstPass.name] ? 'Primo controllo superato per la Compagnia' : 'Primo controllo da superare'} · Successi accumulati: ${i.variables[m.progress.total.name]}.`,
                'company-help',
              ),
            );
        }
        const attempt = sc.play.attempts.find((a) => a.id === sc.play!.active);
        if (attempt)
          summary.push(
            text(
              'p',
              `Interazione di ${content?.heroes.find((h) => h.id === attempt.heroId)?.name.text ?? 'un eroe'} · 1 azione pagata · ${2 - (session.round?.heroes.find((h) => h.heroId === attempt.heroId)?.actionsUsed ?? 0)} azioni disponibili · ${session.journey?.travel?.remaining ?? 0} movimenti residui.`,
              'company-help',
            ),
          );
        else if (sc.play.attempts.at(-1)?.interrupted === 'hero-defeated')
          summary.push(text('p', 'Interazione terminata: l’eroe è sconfitto.', 'company-help'));
        summary.push(text('p', `Sapienza ottenuta: ${sc.play.lore}.`, 'company-help'));
        for (const t of sc.play.tests.slice(-5)) {
          const effect = sc.effects.find((e) => e.id === t.source),
            instance = sc.instances.find((i) => i.id === effect?.instanceId),
            a = sc.pack.definitions
              .find((d) => d.source === instance?.definition)
              ?.states.find((s) => s.index === effect?.state)
              ?.actions.find((a) => a.index === effect?.action),
            accumulated = a?.op === 'challenge' && 'scope' in a.sum;
          summary.push(
            text(
              'p',
              `${content?.heroes.find((h) => h.id === t.heroId)?.name.text ?? t.heroId} · ${STAT_LABELS[t.stat]}${t.target === null ? '' : ` ${t.target}`} · ${t.successes} successi${t.total === null ? '' : ` · ${accumulated ? 'totale condiviso' : 'risultato della prova'} ${t.total}`}.`,
              'company-help',
            ),
          );
        }
        progress.replaceChildren(...summary);
      }
      element('#scenario-results-details').hidden = !sc?.completedSetup.length;
      controls();
    },
  };
}

import type { Session, Player, Command } from '../shared/protocol';
import type { ScenarioInstance } from '../shared/scenario';
import type { Catalog } from '../shared/catalog';
import { encounterEntry, encounterOptions } from '../shared/encounter-entry';
import { playableScenarioPrefab } from '../shared/clues';
import { sourceText } from './source-text';
import { text } from './dom';
import { refreshActions } from './actions';

type Intent = Omit<
  Extract<Command, { type: 'INTERACT_SCENARIO' }>,
  'generation' | 'requestId' | 'expectedRevision'
>;
export function createEncounterInspection(
  root: HTMLElement,
  submit: (intent: Intent) => Promise<unknown>,
) {
  const dialog = document.createElement('dialog');
  dialog.className = 'scenario-node-dialog';
  dialog.setAttribute('aria-label', 'Ispeziona il segnalino');
  const body = document.createElement('div'),
    info = text('p', '', 'company-help'),
    choices = document.createElement('div'),
    commit = text('button', '', 'company-action') as HTMLButtonElement,
    close = text('button', 'Annulla · chiudi ispezione', 'company-action') as HTMLButtonElement;
  commit.type = 'button';
  commit.dataset.write = '';
  commit.id = 'confirm-encounter';
  choices.id = 'encounter-choices';
  close.type = 'button';
  close.onclick = () => dialog.close();
  choices.append(commit);
  dialog.append(body, info, choices, close);
  root.append(dialog);
  let session: Session | null = null,
    player: Player | null = null,
    catalog: Catalog | null = null,
    selected: string | null = null,
    confirming = false;
  const node = () => session?.scenario?.instances.find((i) => i.id === selected);
  const confirmation = (i: ScenarioInstance) =>
    (session!.scenario!.mainMission ?? session!.scenario!.patrol)?.entries.find(
      (e) => e.instanceId === i.id,
    )?.action ?? encounterEntry(session!.scenario!.pack, i, session!.scenario!.globals)?.action;
  function controls() {
    const sc = session?.scenario,
      i = node();
    if (!sc || !i) return;
    const m = sc.pack.manifest.prefabs.find((m) => m.source === i.prefab)!,
      a = confirmation(i),
      option =
        a?.op === 'choice'
          ? encounterOptions(a, i, sc.globals).find((o) => o.cost === 'interact')
          : null,
      round = session!.round,
      hero = session!.preparation?.heroes.find((h) => h.heroId === round?.activeHeroId),
      progress = round?.heroes.find((h) => h.heroId === hero?.heroId),
      position = session!.journey?.heroes.find((h) => h.heroId === hero?.heroId),
      space = sc.spaceBindings.find((b) => b.sourceId === i.spaceId)?.id;
    const cost =
      m.nodeType === 'threat'
        ? (session!.physical?.cycle?.heroes.find((h) => h.heroId === hero?.heroId)
            ?.interactInspiration ?? 0)
        : 0;
    const before = session!.physical?.cycle?.heroes.find((h) => h.heroId === hero?.heroId)
      ?.beforeInteract?.[m.nodeType === 'threat' ? 'threat' : 'other'];
    const inn =
      sc.pack.manifest.battleStartup?.version === 'source-camp-departure-A4-v1'
        ? sc.pack.manifest.battleStartup.story
        : null;
    const supported =
      (inn || sc.pack.manifest.scope === 'original-encounter-v1') &&
      playableScenarioPrefab(sc.pack, i.prefab!) &&
      !!a;
    const needsScepter =
      sc.patrol && m.encounterId === 100806 && !sc.patrol.holders.includes(hero?.heroId ?? '');
    const allowed =
      !needsScepter &&
      supported &&
      sc.phase === 'action' &&
      !!hero &&
      hero.playerId === player?.id &&
      round?.phase === 'action' &&
      position?.spaceId === space &&
      !position?.removed &&
      (progress?.actionsUsed ?? 2) < 2 &&
      (before ? before.available : (hero?.inspiration ?? 0) >= cost) &&
      !sc.pending &&
      !session!.physical?.active &&
      i.visible &&
      !i.stopped &&
      i.settled &&
      !!session!.encounterFingerprints[i.id];
    commit.dataset.blocked = String(!allowed);
    commit.hidden = !supported || (a?.op === 'choice' && !option);
    commit.replaceChildren(
      ...(a?.op === 'confirm' ? [sourceText(a.label)] : option ? [sourceText(option.label)] : []),
    );
    choices.replaceChildren(commit);
    commit.onclick = () => submitChoice();
    delete commit.dataset.encounterChoice;
    body.replaceChildren(sourceText(a?.text ?? m.inspection));
    if (
      (inn || sc.mainMission || sc.patrol || sc.pack.manifest.firstCombat?.prefab === i.prefab) &&
      a?.op === 'choice'
    ) {
      const options = encounterOptions(a, i, sc.globals).filter((o) => o.cost === 'interact');
      for (const [index, option] of options.entries()) {
        const button = index === 0 ? commit : document.createElement('button');
        button.type = 'button';
        button.className = 'company-action';
        button.dataset.write = '';
        button.dataset.blocked = String(!allowed);
        button.dataset.encounterChoice = option.event;
        button.replaceChildren(sourceText(option.label));
        if (inn && option.event === 'accuse' && confirming && allowed) {
          body.textContent = inn.confirm;
          button.textContent = 'Conferma accusa · 1 azione';
          choices.replaceChildren(button);
          button.onclick = () => submitChoice(option.event);
          break;
        }
        button.onclick = () => {
          if (inn && option.event === 'accuse') {
            confirming = true;
            controls();
            choices.querySelector('button')?.focus();
          } else void submitChoice(option.event);
        };
        if (index) choices.append(button);
      }
    }
    const remaining = session!.journey?.travel?.remaining ?? 0;
    info.textContent = needsScepter
      ? 'Per esaminare il riflesso deve agire un eroe che custodisce uno scettro. Potete chiudere senza spendere azioni.'
      : inn && !a && m.nodeType === 'search' && sc.globals.innFriendly === false
        ? 'Parlate con la locandiera prima di consultare i libri. Chiudere qui non costa azioni.'
        : sc.mainMission && m.capabilities.includes('journey-main-information')
          ? 'Leggere e chiudere è gratuito. Tornate quando avete ciò che serve per proseguire.'
          : !supported
            ? sc.pack.manifest.clues?.fort.prefab === i.prefab
              ? 'Il covo è individuato. L’interazione finale e la conclusione dell’avventura richiedono ancora i loro effetti. Ispezionare e annullare è gratuito; nessuna azione viene consumata.'
              : 'Ispezionare e annullare è gratuito. Questo segnalino richiede effetti ancora in sviluppo.'
            : a?.op === 'choice' && !option
              ? 'Questo luogo attende ciò che serve per proseguire. Leggere e allontanarsi è gratuito; la Compagnia può tornare più tardi.'
              : allowed
                ? `${catalog?.heroes.find((h) => h.id === hero?.heroId)?.name.text ?? 'Eroe di turno'} · conferma: 1 azione${cost ? ` e ${cost} ispirazione richiesta dalle carte attive` : ``}. Movimenti del viaggio conservati: ${remaining}. Le prove e le scelte sono la continuazione dell’interazione.`
                : sc.pending
                  ? 'Completa la richiesta dell’avventura. L’ispezione è gratuita.'
                  : !hero
                    ? 'Inizia il turno di un eroe e raggiungi questa casella. L’ispezione è gratuita.'
                    : hero.playerId !== player?.id
                      ? 'Conferma dal posto del proprietario dell’eroe di turno.'
                      : position?.spaceId !== space
                        ? 'Raggiungi questa casella prima di confermare. L’ispezione è gratuita.'
                        : before && !before.available
                          ? (before.reason ??
                            'Una capacità prima di interagire non è ancora disponibile.')
                          : hero.inspiration < cost
                            ? `Le carte attive richiedono ${cost} ispirazione prima di interagire.`
                            : 'Questo eroe ha concluso le azioni disponibili.';
    if (!i.visible && dialog.open) dialog.close();
    refreshActions();
  }
  async function submitChoice(event?: string) {
    const s = session,
      sc = s?.scenario,
      i = node(),
      round = s?.round;
    if (!s || !sc || !i || !round?.turnId || !round.activeHeroId || commit.disabled) return;
    const sourceFingerprint = s.encounterFingerprints[i.id];
    if (!sourceFingerprint) return;
    const a = confirmation(i);
    const option =
      a?.op === 'choice'
        ? encounterOptions(a, i, sc.globals).find(
            (o) => o.cost === 'interact' && (event === undefined || o.event === event),
          )
        : null;
    if (a?.op === 'choice' && !option) return;
    dialog.close();
    await submit({
      type: 'INTERACT_SCENARIO',
      scenarioId: sc.id,
      packFingerprint: sc.packFingerprint,
      projectionFingerprint: sc.projectionFingerprint,
      instanceId: i.id,
      heroId: round.activeHeroId,
      roundId: round.id,
      turnId: round.turnId,
      sourceFingerprint,
      ...(option ? { choiceEvent: option.event } : {}),
    });
  }
  commit.onclick = () => submitChoice();
  return {
    open(instanceId: string) {
      confirming = false;
      selected = instanceId;
      const i = node();
      if (!i || !session?.scenario) return;
      const m = session.scenario.pack.manifest.prefabs.find((m) => m.source === i.prefab)!;
      body.replaceChildren(sourceText(confirmation(i)?.text ?? m.inspection));
      controls();
      dialog.showModal();
    },
    update(s: Session, p: Player | null, content: Catalog | null = null) {
      if (
        s.generation !== session?.generation ||
        s.revision !== session.revision ||
        p?.id !== player?.id
      )
        confirming = false;
      session = s;
      player = p;
      catalog = content;
      if (dialog.open) controls();
    },
  };
}

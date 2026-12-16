import { JoinSchema, type Player, type Session } from '../shared/protocol';
import type { z } from 'zod';
import { randomIntent, request, RequestError } from './api';
import { action } from './actions';
import { element } from './dom';

export function needsRecovery(session: Session, fixedSize?: number) {
  const capacity = fixedSize ?? session.group?.expectedPlayers ?? 5;
  return session.preparation?.status === 'prepared' || session.players.length >= capacity;
}

export function personalView(sync: () => Promise<void>) {
  let generation = '';
  let pendingJoin: z.infer<typeof JoinSchema> | null = null;
  let previousPlayer: string | null = null;
  const error = element('#form-error');
  const showError = (cause: unknown) => {
    error.textContent =
      cause instanceof RequestError
        ? cause.message
        : 'Collegamento interrotto. Attendi la riconnessione e riprova la stessa richiesta.';
    error.hidden = false;
  };
  element<HTMLFormElement>('#join-form').addEventListener('submit', (event) => {
    event.preventDefault();
    void action(async () => {
      error.hidden = true;
      pendingJoin ??= {
        name: element<HTMLInputElement>('#player-name').value.trim(),
        requestId: randomIntent(),
        recoveryCode: randomIntent(),
        generation,
      };
      const code = element<HTMLInputElement>('#my-code');
      code.value = pendingJoin.recoveryCode.match(/.{4}/g)?.join('-') ?? pendingJoin.recoveryCode;
      try {
        await request('/api/players', pendingJoin);
        element('#recovery-note').hidden = false;
        pendingJoin = null;
        await sync();
        element('#start-title').focus();
      } catch (cause) {
        showError(cause);
        if (cause instanceof RequestError) {
          element('#recovery-note').hidden = true;
          code.value = '';
          pendingJoin = null;
        } else {
          // A lost response can still mean the PC saved this seat.
          element('#recovery-note').hidden = false;
        }
      }
    });
  });
  element<HTMLFormElement>('#recover-form').addEventListener('submit', (event) => {
    event.preventDefault();
    void action(async () => {
      error.hidden = true;
      try {
        await request('/api/recover', {
          recoveryCode: element<HTMLInputElement>('#recover-code').value,
          generation,
        });
        element<HTMLInputElement>('#recover-code').value = '';
        element<HTMLDetailsElement>('#recover-details').open = false;
        await sync();
        element('#start-title').focus();
      } catch (cause) {
        showError(cause);
      }
    });
  });
  element<HTMLInputElement>('#my-code').addEventListener('click', (event) => {
    if (event.target instanceof HTMLInputElement) event.target.select();
  });
  return {
    update(session: Session, player: Player | null, fixedSize?: number) {
      const full = needsRecovery(session, fixedSize);
      if (generation && generation !== session.generation) {
        pendingJoin = null;
        element('#recovery-note').hidden = true;
        element<HTMLInputElement>('#my-code').value = '';
        element('#notice').textContent =
          'La sessione è cambiata. Recupera il tuo posto con il codice personale.';
        element('#notice').hidden = false;
      }
      generation = session.generation;
      element('#join-form').hidden = Boolean(player) || full;
      element('#joined').hidden = !player;
      element('#recover-details').hidden = Boolean(player);
      element('#personal-title').textContent = player
        ? 'Il tuo posto è pronto.'
        : full
          ? 'Riprendi il tuo posto.'
          : 'Come ti chiami?';
      element('#welcome').textContent = player?.name ?? '';
      if (previousPlayer && !player) element('#recovery-note').hidden = true;
      previousPlayer = player?.id ?? null;
    },
  };
}

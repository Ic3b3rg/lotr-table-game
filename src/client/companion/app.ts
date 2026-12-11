import {
  Outcome,
  TableView,
  type TableView as View,
  type UpdateInput,
} from '../../companion/protocol';
import { randomIntent, request, RequestError } from '../api';
import { element, text } from '../dom';

const isJoinPage = location.pathname === '/join';
const invitedTable = new URLSearchParams(location.search).get('session');
const form = (id: string) => element<HTMLFormElement>(id);
const input = (id: string) => element<HTMLInputElement>(id);
const select = (id: string) => element<HTMLSelectElement>(id);
const noteInput = element<HTMLTextAreaElement>('#set-note');
const error = element('#error');
const connection = element('#connection');

let current: View | undefined;
let updating = false;
let pollVersion = 0;
let code: { tableId: string; value: string } | undefined;
let pendingJoin: { tableId: string; name: string; code: string } | undefined;
let statusEdited = false;
let renderedRoster = '';
let renderedInvites = '';
let renderedHistory = '';

function say(id: string, value: string) {
  const node = element(id);
  if (node.textContent !== value) node.textContent = value;
}

function show(id: string, visible: boolean) {
  element(id).hidden = !visible;
}

function render(view: View) {
  const { table, invites, history } = view;
  const host = view.isHost && !isJoinPage;
  const player = table.players.find(({ id }) => id === view.viewerId);
  const oldInvite = Boolean(invitedTable && invitedTable !== table.id);
  const setup = table.status === 'setup';
  const playing = table.status === 'playing';
  const finished = table.status === 'finished';
  const roster = JSON.stringify([table.id, table.players.map(({ id, name }) => [id, name])]);
  const newRoster = roster !== renderedRoster;
  if (current?.table.id !== table.id) {
    statusEdited = false;
    show('#enrollment-code', false);
    element<HTMLDetailsElement>('#finish').open = false;
    form('#set-outcome').reset();
    if (current && host && setup) form('#start').reset();
  }
  const currentStatus = current?.table.status;
  current = view;

  say('#screen', host ? 'Vista principale · PC' : 'Postazione giocatore');
  show('#lobby', host && setup);
  show('#invite-panel', host && !finished);
  if (host && currentStatus !== table.status)
    element<HTMLDetailsElement>('#invite-panel').open = setup;
  show('#entry', !host && !player && !oldInvite && !finished);
  show('#join', setup);
  show('#closed', !setup);
  show('#personal', !host && Boolean(player) && !finished);
  show('#board', (host || Boolean(player)) && !finished);
  show('#score', playing);
  show('#controls', host && playing);
  show('#result', finished || oldInvite);
  show('#new-table', host && finished);
  show('#new-join', oldInvite);
  show('#history', host && history.length > 0);

  if (oldInvite || finished) {
    say('#result-title', oldInvite ? 'Questo invito è scaduto' : 'Partita conclusa');
    say(
      '#result-text',
      oldInvite
        ? 'Sul PC è aperto un altro tavolo. Usa il nuovo invito per entrare.'
        : [table.title, table.outcome === 'won' ? 'Vittoria' : 'Sconfitta', `Round ${table.round}`]
            .filter(Boolean)
            .join(' · '),
    );
  }

  if (host && !finished) {
    show('#invite', invites.length > 0);
    show('#no-network', invites.length === 0);
    const key = JSON.stringify(invites);
    if (key !== renderedInvites) {
      renderedInvites = key;
      const menu = select('#network');
      const selected = menu.value;
      menu.replaceChildren(...invites.map(({ label, address }) => new Option(label, address)));
      if (invites.some(({ address }) => address === selected)) menu.value = selected;
      renderInvite();
    }
  }

  if (host && JSON.stringify(history) !== renderedHistory) {
    renderedHistory = JSON.stringify(history);
    element('#past-tables').replaceChildren(
      ...history.map((item) =>
        text(
          'li',
          [
            item.title || 'Partita',
            item.outcome === 'won' ? 'Vittoria' : 'Sconfitta',
            `Round ${item.round}`,
          ].join(' · '),
        ),
      ),
    );
  }

  say('#board-title', table.title || 'La compagnia');
  const active = table.players.find(({ id }) => id === table.activePlayerId);
  say(
    '#turn',
    setup
      ? `${table.players.length} ${table.players.length === 1 ? 'giocatore entrato' : 'giocatori entrati'}`
      : active
        ? `Turno di ${active.name}`
        : 'In attesa del prossimo turno',
  );
  say('#round', String(table.round));
  say('#threat', String(table.threat));
  say('#note', table.note);
  show('#note', Boolean(table.note));

  if (newRoster) {
    renderedRoster = roster;
    const turn = select('#turn-player');
    const chosen = turn.value;
    turn.replaceChildren(
      new Option('Nessuno', ''),
      ...table.players.map(({ id, name }) => new Option(name, id)),
    );
    turn.value = table.players.some(({ id }) => id === chosen)
      ? chosen
      : (table.activePlayerId ?? '');
  }
  const lines = table.players.map(
    ({ name, damage, fear, inspiration, id }) =>
      `${name}${id === view.viewerId ? ' (tu)' : ''}${playing ? ` · Ispirazione ${inspiration}, Danno ${damage}, Paura ${fear}` : ''}`,
  );
  const list = element('#players');
  const listKey = JSON.stringify([roster, lines, host, setup]);
  if (listKey !== list.dataset.lines) {
    list.dataset.lines = listKey;
    list.replaceChildren(
      ...table.players.map(({ name, id }, index) => {
        const row = text('li', lines[index] ?? name);
        if (host && setup) {
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.textContent = 'Libera posto';
          remove.className = 'secondary remove-seat';
          remove.setAttribute('aria-label', `Libera il posto di ${name}`);
          remove.addEventListener(
            'click',
            () =>
              void action(async (view) => {
                await update(view, { type: 'remove-seat', playerId: id });
              }, remove),
          );
          row.append(' ', remove);
        }
        return row;
      }),
    );
  }
  if (!statusEdited) {
    input('#set-threat').value = String(table.threat);
    noteInput.value = table.note;
  }
  if (player) {
    say('#personal-title', player.name);
    say(
      '#personal-status',
      setup
        ? 'Attendi l’avvio dal PC.'
        : active?.id === player.id
          ? 'È il tuo turno.'
          : 'Aggiorna qui i tuoi contatori.',
    );
    show('#seat-code', code?.tableId === table.id);
    say('#saved-code', code?.tableId === table.id ? code.value : '');
    show('#counter-controls', playing);
    for (const counter of ['inspiration', 'damage', 'fear'] as const) {
      say(`#${counter}`, String(player[counter]));
      element<HTMLButtonElement>(`[data-counter="${counter}"][data-delta="-1"]`).disabled =
        player[counter] === 0;
      element<HTMLButtonElement>(`[data-counter="${counter}"][data-delta="1"]`).disabled =
        player[counter] === 999;
    }
  }
}

function renderInvite() {
  if (!current) return;
  const invite = current.invites.find(({ address }) => address === select('#network').value);
  if (!invite) return;
  const link = element<HTMLAnchorElement>('#invite-link');
  link.href = invite.joinUrl;
  link.textContent = invite.joinUrl;
  const query = new URLSearchParams({ address: invite.address, session: current.table.id });
  element<HTMLImageElement>('#qr').src = `/api/qr?${query}`;
}

async function refresh() {
  render(TableView.parse(await request('/api/table')));
  say('#connection', 'Collegato al PC');
}

async function poll() {
  const version = pollVersion;
  try {
    if (!updating) {
      const view = TableView.parse(await request('/api/table'));
      if (version === pollVersion && !updating) {
        render(view);
        say('#connection', 'Collegato al PC');
      }
    }
  } catch {
    if (version === pollVersion && !updating) say('#connection', 'Riconnessione al PC…');
  } finally {
    setTimeout(() => void poll(), 1200);
  }
}

async function action(work: (view: View) => Promise<void>, button?: HTMLButtonElement) {
  if (updating || !current) return;
  updating = true;
  pollVersion++;
  if (button) button.disabled = true;
  error.hidden = true;
  try {
    await work(current);
    await refresh();
  } catch (problem) {
    error.textContent =
      problem instanceof RequestError
        ? problem.message
        : 'Connessione interrotta. Controlla lo stato del tavolo prima di riprovare.';
    error.hidden = false;
    await refresh().catch(() => say('#connection', 'Riconnessione al PC…'));
  } finally {
    if (button && !button.dataset.counter) button.disabled = false;
    if (button?.dataset.counter && current) render(current);
    updating = false;
  }
}

function submit(id: string, work: (view: View, fields: FormData) => Promise<void>) {
  const node = form(id);
  node.addEventListener('submit', (event) => {
    event.preventDefault();
    void action(
      (view) => work(view, new FormData(node)),
      node.querySelector('button') ?? undefined,
    );
  });
}

function update(view: View, body: UpdateInput) {
  return request('/api/update', { tableId: view.table.id, revision: view.table.revision, ...body });
}

submit('#join', async ({ table }, fields) => {
  const name = String(fields.get('name')).trim();
  if (pendingJoin?.tableId !== table.id || pendingJoin.name !== name)
    pendingJoin = { tableId: table.id, name, code: randomIntent() };
  code = { tableId: table.id, value: pendingJoin.code };
  const enrollment = element('#enrollment-code');
  enrollment.textContent = `Conserva il tuo codice personale: ${code.value}`;
  enrollment.hidden = false;
  await request('/api/join', pendingJoin);
  enrollment.hidden = true;
  element<HTMLDetailsElement>('#seat-code').open = true;
  form('#join').reset();
});
submit('#recover', async ({ table }, fields) => {
  const value = String(fields.get('code'));
  await request('/api/recover', { tableId: table.id, code: value });
  code = { tableId: table.id, value: value.replace(/[\s-]/g, '').toUpperCase() };
  form('#recover').reset();
  element<HTMLDetailsElement>('#recovery').open = false;
});
submit('#start', async (view, fields) => {
  await update(view, {
    type: 'start',
    playerCount: Number(fields.get('count')),
    title: String(fields.get('title')),
  });
});
submit('#set-turn', async (view) => {
  await update(view, { type: 'turn', playerId: select('#turn-player').value || null });
});
submit('#set-status', async (view, fields) => {
  await update(view, {
    type: 'status',
    threat: Number(fields.get('threat')),
    note: String(fields.get('note')),
  });
  statusEdited = false;
});
submit('#set-outcome', async (view, fields) => {
  await update(view, { type: 'finish', outcome: Outcome.parse(fields.get('outcome')) });
});
form('#set-status').addEventListener('input', () => (statusEdited = true));
select('#network').addEventListener('change', renderInvite);

function commandClick(id: string, body: UpdateInput) {
  const button = element<HTMLButtonElement>(id);
  button.addEventListener(
    'click',
    () =>
      void action(async (view) => {
        await update(view, body);
      }, button),
  );
}
commandClick('#next-round', { type: 'next-round' });
commandClick('#new-table', { type: 'new-table' });

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-counter]')) {
  const counter = button.dataset.counter;
  if (counter !== 'inspiration' && counter !== 'damage' && counter !== 'fear') continue;
  const delta = button.dataset.delta === '1' ? 1 : -1;
  button.addEventListener(
    'click',
    () =>
      void action(async (view) => {
        await update(view, { type: 'counter', counter, delta });
      }, button),
  );
}

void poll();

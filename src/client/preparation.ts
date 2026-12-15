import type { GenerationOffer } from '../shared/generated-map';
import type { Catalog } from '../shared/catalog';
import type { Player, Session } from '../shared/protocol';
import { definitionId, rosterProblem } from '../shared/preparation';
import { findSkillCard } from '../shared/skill-cards';
import { action } from './actions';
import { randomIntent, request, RequestError } from './api';
import { campaignSkillCards, cardButton, picture, type CardReader } from './cards';
import { element, text } from './dom';

export function createPreparation(sync: () => Promise<void>, reader: CardReader) {
  const root = element('#company-preparation');
  const error = text('p', '', 'company-error');
  error.setAttribute('role', 'alert');
  error.tabIndex = -1;
  error.hidden = true;
  let company: GenerationOffer['company'];
  let current: Session | null = null;
  let player: Player | null = null;
  let catalog: Catalog | null = null;
  let rendered = '';
  let viewRevision = -1;
  let dirty = false;
  let forceRender = false;
  let pending: { signature: string; body: object } | null = null;
  const reload = document.createElement('button');
  reload.type = 'button';
  reload.className = 'company-link';
  reload.textContent = 'Ricarica le scelte';
  reload.hidden = true;
  function reloadChoices() {
    dirty = false;
    pending = null;
    error.hidden = true;
    reload.hidden = true;
    forceRender = true;
    rendered = '';
    void sync();
  }
  reload.onclick = reloadChoices;
  function editForm(form: HTMLFormElement) {
    dirty = true;
    pending = null;
    for (const other of root.querySelectorAll<HTMLFormElement>('form')) {
      if (other === form) continue;
      for (const control of other.querySelectorAll<
        HTMLInputElement | HTMLSelectElement | HTMLButtonElement
      >('input, select, button')) {
        control.disabled = true;
        if (control instanceof HTMLButtonElement) control.dataset.blocked = 'true';
      }
    }
    const cancel = form.querySelector<HTMLElement>('.cancel-edit');
    if (cancel) cancel.hidden = false;
    error.textContent =
      'Salva o annulla queste modifiche prima di continuare con gli altri eroi o preparare i mazzi.';
    error.hidden = false;
  }
  function cancelButton() {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'company-link cancel-edit';
    button.hidden = true;
    button.textContent = 'Annulla modifiche';
    button.onclick = reloadChoices;
    return button;
  }
  async function submit(intent: { type: string; [key: string]: unknown }) {
    if (!current) return;
    await action(async () => {
      error.hidden = true;
      reload.hidden = true;
      const signature = JSON.stringify({ ...intent, generation: current!.generation });
      if (pending?.signature !== signature)
        pending = {
          signature,
          body: {
            ...intent,
            requestId: randomIntent(),
            generation: current!.generation,
            expectedRevision: viewRevision,
          },
        };
      const controls = [
        ...root.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>(
          'input, select, button',
        ),
      ].map((control) => ({ control, disabled: control.disabled }));
      for (const { control } of controls) control.disabled = true;
      try {
        await request('/api/commands', pending.body);
        pending = null;
        dirty = false;
        forceRender = true;
        rendered = '';
        await sync();
      } catch (cause) {
        error.textContent =
          cause instanceof RequestError
            ? cause.message
            : 'Il PC non ha risposto. Riprova: la stessa richiesta non verrà applicata due volte.';
        error.hidden = false;
        if (cause instanceof RequestError) {
          pending = null;
          if (cause.code === 'TABLE_CHANGED' || (company && cause.code === 'HERO_UNAVAILABLE')) {
            error.textContent += company
              ? ' Premi “Ricarica le scelte” per vedere gli eroi liberi, poi conferma il tuo eroe.'
              : ' Le tue modifiche sono ancora qui. Premi di nuovo Salva per verificarle con il tavolo aggiornato, oppure ricarica per annullarle.';
            reload.hidden = false;
          }
          await sync();
          viewRevision = current!.revision;
        }
      } finally {
        for (const { control, disabled } of controls)
          if (control.isConnected) control.disabled = disabled;
      }
      if (error.isConnected && !error.hidden) {
        error.focus({ preventScroll: true });
        error.scrollIntoView({ block: 'center', behavior: 'instant' });
      }
    });
  }
  function configuration(hero: NonNullable<Session['preparation']>['heroes'][number]) {
    const content = catalog!;
    const definition = content.heroes.find((entry) => entry.id === hero.heroId)!;
    const section = document.createElement('article');
    section.className = 'company-hero';
    section.dataset.owned = String(player?.id === hero.playerId);
    const intro = text('div', '', 'company-hero-intro');
    intro.append(picture(definition.portrait, '', 'company-miniature'));
    const title = document.createElement('div');
    title.append(
      text('h3', definition.name.text),
      text(
        'p',
        `${content.roles.find((entry) => entry.id === hero.roleId)?.name.text ?? 'Ruolo da scegliere'} · ${current!.players.find((entry) => entry.id === hero.playerId)?.name ?? ''}`,
        'company-hero-owner',
      ),
    );
    intro.append(title);
    section.append(intro);
    const inspect = document.createElement('button');
    inspect.type = 'button';
    inspect.className = 'company-link';
    inspect.textContent = 'Caratteristiche e capacità';
    inspect.onclick = () => reader.hero(definition, content, inspect);
    section.append(inspect);
    const gear = text('div', '', 'company-equipment');
    for (const copy of hero.itemCopies) {
      const item = content.items.find((entry) => entry.id === definitionId(copy));
      if (!item) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'equipment-link';
      button.textContent = `${item.name.text} · ${['', 'I', 'II', 'III'][item.rank]}`;
      button.onclick = () => reader.card(item, button);
      gear.append(button);
    }
    section.append(gear);
    if (current!.preparation?.status === 'prepared') {
      const prepared = text('div', '', 'prepared-card-area');
      prepared.append(text('h4', `Carte preparate · ${hero.prepared.length} / 4`));
      prepared.append(
        text(
          'p',
          `Ispirazione: ${hero.inspiration} / ${definition.stats.inspiration} · Scarti: ${hero.discardCount}`,
          'company-help',
        ),
      );
      for (const copy of hero.prepared) {
        const card = findSkillCard(content, copy, campaignSkillCards(current));
        if (card) prepared.append(cardButton(card, (button) => reader.card(card, button)));
      }
      const deck = document.createElement('details');
      deck.className = 'deck-summary';
      deck.append(
        text('summary', `Mazzo coperto · ${hero.deckCount} carte`),
        text('p', 'Composizione del mazzo; l’ordine resta coperto.'),
      );
      const list = document.createElement('ul');
      for (const copy of hero.composition.filter((value) => !hero.prepared.includes(value))) {
        const card = findSkillCard(content, copy, campaignSkillCards(current));
        if (!card) continue;
        const row = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'company-link';
        button.textContent =
          card.number === null ? card.name.text : `${card.name.text} · ${card.number}`;
        button.onclick = () => reader.card(card, button);
        row.append(button);
        list.append(row);
      }
      deck.append(list);
      prepared.append(deck);
      section.append(prepared);
    } else if (!company && player?.id === hero.playerId) {
      const edit = document.createElement('details');
      edit.open = !hero.roleId;
      edit.append(text('summary', `Configura ${definition.name.text}`));
      const form = document.createElement('form');
      const field = (
        name: string,
        options: { value: string; label: string; disabled?: boolean }[],
        selected: string,
      ) => {
        const label = document.createElement('label');
        label.append(text('span', name));
        const select = document.createElement('select');
        select.setAttribute('aria-label', `${name} di ${definition.name.text}`);
        for (const entry of options) {
          const option = document.createElement('option');
          option.value = entry.value;
          option.textContent = entry.label;
          option.disabled = Boolean(entry.disabled);
          select.append(option);
        }
        select.value = selected;
        select.onchange = () => editForm(form);
        label.append(select);
        form.append(label);
        return select;
      };
      const others = current!.preparation!.heroes.filter((entry) => entry.heroId !== hero.heroId);
      const roles = [
        { value: '', label: 'Scegli un ruolo' },
        ...content.roles.map((role) => ({
          value: role.id,
          label: role.name.text,
          disabled: others.some((entry) => entry.roleId === role.id),
        })),
      ];
      const role = field('Ruolo', roles, hero.roleId ?? '');
      const reserved = new Set(others.flatMap((entry) => entry.itemCopies));
      const choices = (slot: 'hand' | 'armor') => [
        { value: '', label: 'Nessuno' },
        ...content.items
          .filter(
            (item) => item.rank === 1 && item.slot === slot && item.hands <= definition.maxHands,
          )
          .flatMap((item) =>
            Array.from({ length: item.quantity }, (_, i) => ({
              value: `${item.id}:${i + 1}`,
              label: `${item.name.text}${item.quantity > 1 ? ` · copia ${i + 1}` : ''}${slot === 'hand' ? ` · ${item.hands} ${item.hands === 1 ? 'mano' : 'mani'}` : ''}`,
              disabled: reserved.has(`${item.id}:${i + 1}`),
            })),
          ),
      ];
      const equipped = hero.itemCopies.map((copy) => ({
        copy,
        item: content.items.find((item) => item.id === definitionId(copy))!,
      }));
      const hands = equipped.filter((entry) => entry.item.slot === 'hand');
      const first = field('Prima mano / arma', choices('hand'), hands[0]?.copy ?? '');
      const second = field('Seconda mano', choices('hand'), hands[1]?.copy ?? '');
      const armor = field(
        'Armatura',
        choices('armor'),
        equipped.find((entry) => entry.item.slot === 'armor')?.copy ?? '',
      );
      const updateHands = () => {
        const twoHanded =
          content.items.find((item) => item.id === definitionId(first.value))?.hands === 2;
        if (twoHanded || definition.maxHands === 1) second.value = '';
        second.disabled = twoHanded || definition.maxHands === 1;
      };
      first.addEventListener('change', updateHands);
      updateHands();
      const save = document.createElement('button');
      save.className = 'company-action';
      save.type = 'submit';
      save.dataset.write = '';
      save.textContent = `Salva ${definition.name.text}`;
      form.append(save, cancelButton());
      form.onsubmit = (event) => {
        event.preventDefault();
        void submit({
          type: 'CONFIGURE_HERO',
          heroId: hero.heroId,
          roleId: role.value || null,
          itemCopies: [first.value, second.value, armor.value].filter(Boolean),
        });
      };
      edit.append(form);
      section.append(edit);
    }
    return section;
  }
  function render() {
    if (!current || !catalog) {
      root.replaceChildren();
      return;
    }
    const session = current;
    const prepared = session.preparation?.status === 'prepared';
    const heading = text('h3', prepared ? 'La compagnia è pronta.' : 'Prepara la tua compagnia.');
    const description = text(
      'p',
      prepared
        ? 'Eroi e mazzi sono salvati. Il gruppo può aprire la mappa e iniziare i round; il tavolo indica le azioni disponibili.'
        : company
          ? 'Mappa prestabilita per tre giocatori. Ognuno sceglie un eroe. Ruolo e oggetti iniziali sono inclusi. I mazzi verranno mescolati ora.'
          : player
            ? (session.group?.expectedPlayers ?? session.players.length) === 1
              ? 'Se giochi da solo, scegli da due a quattro eroi. Ogni eroe avrà il suo mazzo.'
              : 'Scegli un eroe per persona. Proponiamo il suo ruolo e gli oggetti iniziali: apri Configura per controllarli o cambiarli, poi concordateli con il gruppo.'
            : 'Consulta gli eroi o entra al tavolo per scegliere i tuoi.',
      'company-help',
    );
    root.replaceChildren(heading, description, error, reload);
    if (player && !prepared) {
      const form = document.createElement('form');
      form.className = 'hero-selection';
      const fields = document.createElement('fieldset');
      fields.append(text('legend', company ? 'Il tuo eroe' : 'I tuoi eroi'));
      for (const hero of catalog.heroes) {
        const preset = company?.find((c) => c.heroId === hero.id);
        if (company && !preset) continue;
        const assigned = session.preparation?.heroes.find((entry) => entry.heroId === hero.id);
        const label = document.createElement('label');
        label.className = 'hero-choice';
        const box = document.createElement('input');
        box.type = company ? 'radio' : 'checkbox';
        box.required = Boolean(company);
        box.name = 'hero';
        box.value = hero.id;
        box.checked = assigned?.playerId === player.id;
        box.disabled = Boolean(assigned && assigned.playerId !== player.id);
        box.onchange = () => editForm(form);
        const role = catalog.roles.find((r) => r.id === preset?.roleId);
        label.append(
          box,
          text(
            'span',
            hero.name.text +
              (role ? ' · ' + role.name.text : '') +
              (box.disabled ? ' · già scelto' : ''),
          ),
        );
        fields.append(label);
      }
      form.append(fields);
      const save = document.createElement('button');
      save.type = 'submit';
      save.dataset.write = '';
      save.className = 'company-action';
      save.textContent = company ? 'Conferma eroe' : 'Salva gli eroi';
      form.append(save, cancelButton());
      form.onsubmit = (event) => {
        event.preventDefault();
        const heroIds = [...new FormData(form).getAll('hero')].map(String);
        void submit({ type: 'SELECT_HEROES', heroIds });
      };
      root.append(form);
    }
    const party = text('div', '', 'company-heroes');
    for (const hero of session.preparation?.heroes ?? []) party.append(configuration(hero));
    root.append(party);
    if (player && !prepared && session.preparation?.heroes.length) {
      const form = document.createElement('form');
      form.className = 'prepare-company';
      const label = document.createElement('label');
      label.className = 'hero-choice';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.required = true;
      label.append(check, text('span', 'Il gruppo ha concordato eroi, ruoli ed equipaggiamento.'));
      const button = document.createElement('button');
      button.type = 'submit';
      button.dataset.write = '';
      button.className = 'company-action';
      button.textContent = 'Prepara i mazzi della compagnia';
      const waiting = Boolean(
        company
          ? session.players.length < company.length
          : session.group && session.players.length < session.group.expectedPlayers,
      );
      const incomplete = Boolean(
        rosterProblem(
          session.players.map((person) => person.id),
          session.preparation,
        ),
      );
      button.dataset.blocked = String(waiting || incomplete);
      form.append(
        label,
        button,
        text(
          'p',
          waiting
            ? `Aspettate i compagni: presenti ${session.players.length} su ${company?.length ?? session.group!.expectedPlayers}.`
            : incomplete
              ? company
                ? 'Ogni giocatore deve confermare il proprio eroe dal suo telefono.'
                : 'Ogni giocatore deve avere il proprio eroe e ogni eroe deve avere un ruolo. In solitario servono da due a quattro eroi.'
              : 'Tutti pronti? La prima carta ruolo resterà preparata. Le altre quattordici carte saranno mescolate e salvate. Dopo la conferma gli eroi sono fissati.',
          'company-help',
        ),
      );
      form.onsubmit = (event) => {
        event.preventDefault();
        if (dirty) {
          error.textContent = 'Salva o annulla le modifiche prima di preparare i mazzi.';
          error.hidden = false;
          return;
        }
        void submit({ type: 'PREPARE_COMPANY', agreed: true });
      };
      root.append(form);
    }
    element('#hero-catalog').hidden = prepared;
  }
  return {
    update(
      session: Session,
      identity: Player | null,
      content: Catalog | null,
      preset?: GenerationOffer['company'],
    ) {
      company = preset;
      const next = `${JSON.stringify(company)}:${session.generation}:${session.revision}:${identity?.id ?? ''}:${content?.id ?? ''}`;
      if (
        current?.generation !== session.generation ||
        player?.id !== identity?.id ||
        (current.preparation?.status !== session.preparation?.status &&
          session.preparation?.status === 'prepared')
      ) {
        dirty = false;
        pending = null;
        error.hidden = true;
        reload.hidden = true;
        forceRender = true;
      }
      current = session;
      player = identity;
      catalog = content;
      if (
        rendered !== next &&
        (forceRender ||
          (!dirty &&
            !(
              root.contains(document.activeElement) &&
              document.activeElement?.matches('input,select,button,a,summary')
            )))
      ) {
        render();
        rendered = next;
        viewRevision = session.revision;
        if (forceRender) {
          const heading = root.querySelector('h3');
          if (heading) {
            heading.tabIndex = -1;
            heading.focus({ preventScroll: true });
          }
          forceRender = false;
        }
      }
    },
  };
}

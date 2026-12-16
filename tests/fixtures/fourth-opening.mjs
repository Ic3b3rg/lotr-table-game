import { f32 } from './battle-map.mjs';
import { departureBoardSource, hash } from './camp-departure.mjs';
import { compileBattleMapSource } from '../../dist/battle-map-library.mjs';

export function fourthBoardSource() {
  const s = departureBoardSource();
  const add = (id, kind, position, order = null) => {
    const anchor = s.anchors.find((a) => a.kind === kind);
    const transform = structuredClone(s.transforms.find((t) => t.record === anchor.transform));
    const record = structuredClone(s.records.find((r) => r.id === anchor.record));
    const tr = structuredClone(s.records.find((r) => r.id === anchor.transform));
    for (const r of [record, tr]) {
      r.id += '-' + id;
      r.locator += '/' + id;
      r.sha256 = hash(r.id);
      s.records.push(r);
    }
    transform.record = tr.id;
    if (position) transform.position = position.map(f32);
    s.transforms.push(transform);
    s.anchors.push({ ...anchor, id, transform: tr.id, record: record.id, order });
  };
  add('divider-d', 'wall', [2, 3, 0]);
  for (let n = 0; n < 7; n++)
    add('furniture-' + n, 'terrain', [1 + (n % 6) * 2, 1 + 2 * Math.floor(n / 6), 0]);
  for (let n = 0; n < 7; n++)
    add(
      'lead-' + n,
      'search',
      [3, 5, 6].includes(n) ? [1, 3, 0] : [1 + (n % 6) * 2, 3 + 2 * Math.floor(n / 6), 0],
    );
  for (let n = 0; n < 4; n++) add('danger-' + n, 'threat', [1 + n * 2, 3, 0]);
  for (let n = 0; n < 2; n++) add('extra-' + n, 'spawn', [1 + n * 2, 3, 0], n + 3);
  for (const [i, anchor] of s.anchors.filter((a) => a.kind === 'threat').entries()) {
    const record = s.records.find((r) => r.id === anchor.record);
    record.id = anchor.record = 'example.assets:' + (4900 + i);
    record.sha256 = hash(record.id);
  }
  return s;
}
export function attachFourthOpening(departure, alternative = 'amber') {
  const c = departure.continuation,
    manifest = c.startup.pack.manifest;
  const { combat, battleRounds, continuation, ...s } = structuredClone(departure);
  const board = compileBattleMapSource({
    ...fourthBoardSource(),
    selectedAlternative: alternative,
  });
  let n = 0;
  const step = (op, fields = {}) => ({
    op,
    origin: { state: ++n, action: 0, parameterHash: hash([op, fields]) },
    text: 'Passo di prova ' + n,
    ...fields,
  });
  const group = (anchors, kinds) => step('furnish', { anchors, kinds });
  const lead = (i, kind) =>
    step('lead', {
      anchor: i === 0 ? 'clue' : 'lead-' + (i - 1),
      kind,
      node: 'example.assets:' + (4100 + i),
      handler: 'example.assets:' + (4200 + i),
    });
  Object.assign(s, {
    version: 'source-camp-departure-A4-v1',
    carryCamp: true,
    ...(combat?.testTerrain ? { testTerrain: combat.testTerrain } : {}),
    story: {
      guests: [4, 6, 7].map((n) => ({
        handler: 'example.assets:' + (4200 + n),
        name: 'Visitatore ' + n,
        prompt: 'Parla con il visitatore ' + n,
        smallTalk: 'Parla del tempo',
        reply: 'Piove.',
        question: 'Chiedi della ferita',
        test: 'Prova personale',
        pass: 'Vedi un segno.',
        fail: 'Nessun segno.',
        statements: ['Non so', 'La prima persona', 'La seconda persona'],
      })),
      others: 'Chiedi degli altri visitatori',
      otherTest: 'Prova di gruppo',
      otherFail: 'Ti notano.',
      accuse: 'Accusa',
      confirm: 'Vuoi accusare?',
      mistaken: 'Non era la persona cercata.',
      danger: 'Scoppia il caos.',
      fire: 'Fiamme di prova',
      searches: Array.from({ length: 4 }, (_, n) => ({
        prompt: 'Cerca ' + n,
        label: 'Cerca',
        normal: 'Niente',
        clue: 'Segreto ' + n,
      })),
      keeper: {
        prompt: 'Domanda',
        options: ['Cibo', 'Ospiti', 'Stanza', 'Parla'],
        food: 'Pane',
        flirt: 'Saluto',
        friendly: 'Amica',
        guests: 'Ospiti',
        guestsPass: 'Sì',
        guestsFail: 'No',
        room: 'Camera',
        roomPass: 'Sì',
        roomFail: 'No',
        catTest: 'Gatto',
        catFail: 'Fallito',
        booksLocked: 'Chiuso',
        poison: 'Veleno',
      },
      fires: board.compiled.layouts[0].placements
        .filter((p) => p.kind === 'threat')
        .map((p, n) => ({ anchor: p.id, node: p.record, handler: 'example.assets:' + (4800 + n) })),
      extinguish: {
        prompt: 'Incendio di prova',
        label: 'Spegni',
        test: 'Prova di agilità',
        pass: 'Spento',
        fail: 'Brucia ancora',
      },
      objective: 'Salva la sala.',
      won: 'innVictory',
      victory: ['Hai trovato la risposta.', 'La sala è salva.'],
      partial: 'Fuga',
      defeat: 'Sconfitti',
      next: {
        source: 'example.assets:5900',
        modelHash: hash('fifth'),
        name: 'Quinta prova',
        location: 'Al molo',
        story: 'La barca parte.',
      },
    },
    board,
    boardFingerprint: board.artifactFingerprint,
    target: {
      id: 4,
      model: manifest.failure.next.source,
      principal: 'example.assets:4300',
      name: 'Quarta prova',
    },
    preparationHash: hash(manifest.campPreparation),
    instructions: [
      step('investigation', {
        informant: 'secretA',
        route: 'secretB',
        threshold: 'example.assets:4400',
        warning: 'example.assets:4401',
        brawl: 'example.assets:4402',
      }),
      step('board'),
      step('heroes', { anchor: 'heroes' }),
      step('scout', { count: 3 }),
      group(['stone', 'shrub-a', 'shrub-b'], ['statue', 'bush', 'bush']),
      group(['divider-a', 'divider-b', 'divider-c', 'divider-d'], Array(4).fill('wall')),
      group(
        ['furniture-0', 'furniture-1', 'furniture-2', 'flame'],
        ['table', 'table', 'table', 'fire'],
      ),
      group(['furniture-3', 'furniture-4'], ['barrels', 'statue']),
      step('welcome'),
      step('message'),
      step('objective', { id: 0, objectiveText: 'Obiettivo di prova' }),
      lead(0, 'search'),
      lead(1, 'person'),
      step('previous-victory', {
        binding: manifest.journeyMain.bindings.won,
        text: 'Esclusivo del successo',
      }),
      lead(2, 'search'),
      lead(3, 'search'),
      lead(4, 'person'),
      lead(5, 'search'),
      lead(6, 'person'),
      lead(7, 'person'),
      step('message'),
      step('handoff'),
    ],
  });
  manifest.campDeparture = s;
  c.startup.campDepartureCertificate = { instructionHash: hash(s) };
  c.startupHash = hash(c.startup);
  return s;
}

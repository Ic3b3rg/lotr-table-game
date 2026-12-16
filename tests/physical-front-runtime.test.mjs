import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compilePhysicalFronts,
  freezePhysical,
  openPhysical,
  answerPhysical,
  validatePhysical,
  physicalView,
} from '../dist/physical-resolution-library.mjs';
import { frontFixture, binding, evidence, hash } from './fixtures/physical-fronts.mjs';
import { source, suffer } from './fixtures/physical-resolution.mjs';
function fresh(edit = () => {}) {
  const f = frontFixture();
  edit(f);
  const artifact = compilePhysicalFronts(f.raw, f.ir, f.catalog);
  const p = freezePhysical(f.raw, binding, f.heroes, '1'.repeat(64), undefined, {
    artifact,
    catalog: f.catalog,
  });
  return { ...f, p };
}
test('faceup front resolves its entire nested fear before next damage and preserves replay and privacy', () => {
  const f = fresh(({ ir }) => {
    for (const d of ir.definitions.filter((d) => d.cardId.includes('damage')))
      d.body = [
        { op: 'suffer', hero: 'self', family: 'fear', n: 1, face: 'down' },
        { op: 'self-flip-down' },
      ];
  });
  const id = openPhysical(
    f.p,
    source,
    f.program([{ ...suffer(0, 2, 0), face: 'faceup' }]),
    f.context,
  );
  assert.equal(f.p.version, 2);
  assert.equal(f.p.snapshot.parents[0].status, 'completed');
  assert.equal(f.p.snapshot.areas[0].damage.length, 2);
  assert.equal(f.p.snapshot.areas[0].fear.length, 2);
  assert.deepEqual(f.p.snapshot.resolution.faceup, []);
  assert.deepEqual(f.p.snapshot.resolution.frames, []);
  assert.equal(f.p.snapshot.parents[0].returnCount, 1);
  assert.doesNotThrow(() => validatePhysical(JSON.parse(JSON.stringify(f.p))));
  const view = JSON.stringify(physicalView(f.p));
  assert.ok(!view.includes('invented-damage-'));
  assert.ok(!view.includes('invented-fear-'));
  assert.ok(!view.includes('entropy'));
  assert.ok(id);
});
test('alternative suspends with current front and real prepared cost before resuming the remaining source', () => {
  const f = fresh(({ ir }) => {
    for (const d of ir.definitions.filter((d) => d.cardId.includes('damage')))
      d.body = [
        {
          op: 'choose-alternative',
          branches: [
            { op: 'discard-prepared', hero: 'self', n: 1 },
            { op: 'suffer', hero: 'self', family: 'fear', n: 1, face: 'down' },
          ],
        },
        { op: 'discard-self' },
      ];
  });
  const id = openPhysical(
    f.p,
    source,
    f.program([{ ...suffer(0, 2, 0), face: 'faceup' }]),
    f.context,
  );
  assert.equal(f.p.snapshot.active.mode, 'choose');
  assert.equal(f.p.snapshot.areas[0].damage.length, 1);
  assert.equal(f.p.snapshot.decks.damage.length, 27);
  const before = structuredClone(f.p);
  assert.throws(() =>
    answerPhysical(
      f.p,
      id,
      { kind: 'physical-choice', option: 'invented-wrong' },
      evidence(0, f.heroes[0].playerId),
    ),
  );
  assert.deepEqual(f.p, before);
  answerPhysical(
    f.p,
    id,
    { kind: 'physical-choice', option: '0' },
    evidence(1, f.heroes[0].playerId),
  );
  assert.equal(f.p.snapshot.resolution.resources.preparation.heroes[0].prepared.length, 0);
  assert.equal(f.p.snapshot.resolution.resources.preparation.heroes[0].discard.length, 1);
  // The second card has only the feasible suffering alternative, so no fake ACK.
  assert.equal(f.p.snapshot.parents[0].status, 'completed');
  assert.equal(f.p.snapshot.areas[0].fear.length, 1);
  assert.equal(f.p.snapshot.areas[0].damage.length, 0);
  assert.equal(f.p.snapshot.decks.damage.length, 28);
  const changed = structuredClone(f.p);
  changed.snapshot.resolution.resources.preparation.heroes[0].inspiration++;
  assert.throws(() => validatePhysical(changed));
});

test('composed alternatives reserve shared resources and offer only fully payable branches', () => {
  for (const shared of [false, true])
    for (const available of [1, 2]) {
      const f = fresh(({ ir, context }) => {
        if (available === 2) {
          const h = context.preparation.heroes[0];
          h.prepared.push(h.deck.shift());
        }
        for (const d of ir.definitions.filter((d) => d.cardId.includes('damage')))
          d.body = [
            {
              op: 'choose-alternative',
              branches: [
                {
                  op: 'simultaneous',
                  parts: shared
                    ? [1, 1].map((n) => ({ op: 'discard-prepared', hero: 'self', n }))
                    : [
                        { op: 'discard-prepared', hero: 'self', n: 2 },
                        { op: 'discard-inspiration', hero: 'self', n: 1 },
                      ],
                },
                { op: 'suffer', hero: 'self', family: 'fear', n: 1, face: 'down' },
              ],
            },
            { op: 'discard-self' },
          ];
      });
      const id = openPhysical(
        f.p,
        source,
        f.program([{ ...suffer(0, 1, 0), face: 'faceup' }]),
        f.context,
      );
      if (available === 1) {
        assert.equal(f.p.snapshot.active, null);
        assert.equal(f.p.snapshot.areas[0].fear.length, 1);
        assert.equal(f.p.snapshot.resolution.resources.preparation.heroes[0].prepared.length, 1);
      } else {
        assert.deepEqual(
          f.p.snapshot.active.options.map((o) => o.id),
          ['0', '1'],
        );
        for (let n = 0; f.p.snapshot.active && n < 8; n++) {
          const q = f.p.snapshot.active;
          const input =
            q.mode === 'choose'
              ? { kind: 'physical-choice', option: '0' }
              : { kind: 'physical-select', ids: q.options.slice(0, q.minimum).map((o) => o.id) };
          answerPhysical(f.p, id, input, evidence(n, f.heroes[0].playerId));
        }
        assert.equal(f.p.snapshot.resolution.resources.preparation.heroes[0].prepared.length, 0);
        assert.equal(f.p.snapshot.areas[0].fear.length, 0);
      }
      assert.equal(f.p.snapshot.parents[0].returnCount, 1);
      assert.doesNotThrow(() => validatePhysical(JSON.parse(JSON.stringify(f.p))));
    }
});

test('once-per-amount prevention stays spent when a prepared Guard changes the policy list', () => {
  const f = fresh(({ ir, catalog, context }) => {
    context.preparation.heroes[0].itemCopies = ['armor:1'];
    for (const [id, kind, effect] of [
      ['role-1-skill-1', 'skill', { op: 'guard', n: 1 }],
      ['armor', 'item', { op: 'facedown-prevent', family: 'damage', n: 1 }],
    ]) {
      const d = catalog[kind === 'skill' ? 'skills' : 'items'].find((c) => c.id === id);
      ir.policies.push({
        id,
        kind,
        definitionHash: hash(d),
        source: { sourceId: 'invented', locator: 'Policy!stable' },
        effects: [effect],
      });
    }
  });
  const id = openPhysical(f.p, source, f.program([suffer(0, 4, 0)]), f.context);
  let n = 0;
  const activate = (copy) => {
    const offer = f.p.snapshot.active.options.find((o) => o.id.includes(copy)).id;
    answerPhysical(
      f.p,
      id,
      { kind: 'physical-choice', option: offer },
      evidence(n++, f.heroes[0].playerId),
    );
    answerPhysical(
      f.p,
      id,
      { kind: 'physical-allocate', ability: offer, damage: 1, fear: 0 },
      evidence(n++, f.heroes[0].playerId),
    );
  };
  activate('armor:1');
  activate('role-1-skill-1:1');
  assert.equal(f.p.snapshot.active, null);
  assert.equal(f.p.snapshot.areas[0].damage.length, 2);
  assert.equal(f.p.snapshot.parents[0].results[0].prevented.damage, 2);
  assert.equal(f.p.snapshot.resolution.resources.preparation.heroes[0].prepared.length, 0);
  assert.doesNotThrow(() => validatePhysical(JSON.parse(JSON.stringify(f.p))));
});

test('a descendant that turns down a prohibition restores legal negation immediately', () => {
  const f = fresh(({ ir, catalog }) => {
    for (const d of ir.definitions.filter((d) => d.cardId.includes('fear'))) {
      d.body = [{ op: 'keep-faceup' }];
      d.persistent = [
        { op: 'prohibit', window: 'continuous', operation: 'prevent-damage-including-negate' },
      ];
    }
    for (const [id, effect] of [
      ['role-1-skill-1', { op: 'convert-one-scout', scout: 1 }],
      ['basic-3', { op: 'after-prepare-flip-fear' }],
    ]) {
      const d = catalog.skills.find((c) => c.id === id);
      ir.policies.push({
        id,
        kind: 'skill',
        definitionHash: hash(d),
        source: { sourceId: 'invented', locator: 'Policy!flip' },
        effects: [effect],
      });
    }
  });
  const id = openPhysical(
    f.p,
    source,
    f.program([
      { ...suffer(0, 0, 1), face: 'faceup' },
      { ...suffer(0, 1, 0), negate: 'spirit' },
    ]),
    f.context,
  );
  let n = 0;
  const answer = (input) => answerPhysical(f.p, id, input, evidence(n++, f.heroes[0].playerId));
  answer({ kind: 'physical-choice', option: 'role-1-skill-1:1' });
  answer({
    kind: 'physical-scout',
    prepare: f.p.snapshot.active.options[0].id,
    discard: null,
    top: [],
    bottom: [],
  });
  answer({ kind: 'physical-choice', option: 'resolve' });
  assert.equal(f.p.snapshot.resolution.faceup.length, 0);
  assert.deepEqual(f.p.snapshot.active.remaining, { damage: 1, fear: 0 });
  answer({ kind: 'physical-allocate', ability: null, damage: 1, fear: 0 });
  assert.equal(f.p.snapshot.areas[0].damage.length, 0);
  assert.equal(f.p.snapshot.parents[0].returnCount, 1);
  assert.doesNotThrow(() => validatePhysical(f.p));
});

test('real Guard uses the prepared owner in the same space and pays once without synthetic credits', () => {
  const f = fresh(({ ir, catalog }) => {
    const d = catalog.skills.find((c) => c.id === 'role-2-skill-1');
    ir.policies.push({
      id: d.id,
      kind: 'skill',
      definitionHash: hash(d),
      source: { sourceId: 'invented', locator: 'Policy!1' },
      effects: [{ op: 'guard', n: 2 }],
    });
  });
  const id = openPhysical(f.p, source, f.program([suffer(0, 3, 0)]), f.context);
  assert.equal(f.p.snapshot.active.mode, 'choose');
  const ability = f.p.snapshot.active.options.find((o) => o.id !== 'close').id;
  answerPhysical(
    f.p,
    id,
    { kind: 'physical-choice', option: ability },
    evidence(0, f.heroes[0].playerId),
  );
  assert.equal(f.p.snapshot.active.actorPlayerId, f.heroes[1].playerId);
  assert.equal(f.p.snapshot.resolution.resources.preparation.heroes[1].prepared.length, 1);
  const before = structuredClone(f.p);
  assert.throws(() =>
    answerPhysical(
      f.p,
      id,
      { kind: 'physical-allocate', ability, damage: 2, fear: 0 },
      evidence(1, f.heroes[0].playerId),
    ),
  );
  assert.deepEqual(f.p, before);
  answerPhysical(
    f.p,
    id,
    { kind: 'physical-allocate', ability, damage: 2, fear: 0 },
    evidence(2, f.heroes[1].playerId),
  );
  assert.equal(f.p.snapshot.resolution.resources.preparation.heroes[1].prepared.length, 0);
  assert.equal(f.p.snapshot.resolution.resources.preparation.heroes[1].discard.length, 1);
  assert.equal(f.p.snapshot.areas[0].damage.length, 1);
  assert.deepEqual(f.p.snapshot.credits, [0, 0, 0]);
  assert.doesNotThrow(() => validatePhysical(f.p));
});

test('a paid Guard preserves the continuation printed on its discarded copy', () => {
  const f = fresh(({ ir, catalog }) => {
    const d = catalog.skills.find((s) => s.id === 'role-1-skill-1');
    ir.policies.push({
      id: d.id,
      kind: 'skill',
      definitionHash: hash(d),
      source: { sourceId: 'invented', locator: 'Policy!followup' },
      effects: [{ op: 'guard', n: 1 }, { op: 'after-guard-inspiration' }],
    });
  });
  const id = openPhysical(f.p, source, f.program([suffer(0, 1, 0)]), f.context);
  const offer = f.p.snapshot.active.options.find((o) => o.id.includes('role-1-skill-1')).id;
  answerPhysical(
    f.p,
    id,
    { kind: 'physical-choice', option: offer },
    evidence(0, f.heroes[0].playerId),
  );
  answerPhysical(
    f.p,
    id,
    { kind: 'physical-allocate', ability: offer, damage: 1, fear: 0 },
    evidence(1, f.heroes[0].playerId),
  );
  assert.equal(f.p.snapshot.resolution.resources.preparation.heroes[0].inspiration, 3);
  assert.equal(f.p.snapshot.resolution.resources.preparation.heroes[0].prepared.length, 0);
});

test('a source freezes current movement adjacency without widening same-space Guard', () => {
  const f = fresh(({ ir, catalog }) => {
    for (const d of ir.definitions.filter((d) => d.cardId.includes('damage')))
      d.body = [
        { op: 'suffer', hero: 'each-nearby-excluding-self', family: 'fear', n: 1, face: 'down' },
        { op: 'self-flip-down' },
      ];
    const d = catalog.skills.find((s) => s.id === 'role-2-skill-1');
    ir.policies.push({
      id: d.id,
      kind: 'skill',
      definitionHash: hash(d),
      source: { sourceId: 'invented', locator: 'Policy!space' },
      effects: [{ op: 'guard', n: 1 }],
    });
  });
  f.p.version = 3;
  const spatial = {
    heroes: f.heroes.map((h, n) => ({ ...h, spaceId: ['a', 'b', 'c'][n] })),
    connections: [
      ['a', 'b'],
      ['b', 'c'],
    ],
  };
  const id = openPhysical(
    f.p,
    source,
    f.program([{ ...suffer(0, 1, 0), face: 'faceup' }]),
    f.context,
    spatial,
  );
  assert.equal(
    f.p.snapshot.active.heroId,
    'hero-2',
    'adjacent Guard cannot protect the original hero in another space',
  );
  answerPhysical(
    f.p,
    id,
    { kind: 'physical-choice', option: 'close' },
    evidence(0, f.heroes[1].playerId),
  );
  assert.equal(f.p.snapshot.active, null);
  assert.deepEqual(
    f.p.snapshot.areas.map((h) => h.fear.length),
    [0, 1, 0],
  );
  assert.equal(f.p.heroes[0].spaceId, 'invented-space');
  assert.deepEqual(f.p.runs[0].spatial, spatial);
  assert.doesNotThrow(() => validatePhysical(f.p));
});

test('source-granted negate test can suspend for a conversion Scout without recycling parent reveal', () => {
  const f = fresh(({ ir, catalog }) => {
    const d = catalog.skills.find((c) => c.id === 'role-1-skill-1');
    ir.policies.push({
      id: d.id,
      kind: 'skill',
      definitionHash: hash(d),
      source: { sourceId: 'invented', locator: 'Policy!2' },
      effects: [{ op: 'convert-all', noPrintedSuccess: false, scout: 2 }],
    });
  });
  const id = openPhysical(
    f.p,
    source,
    f.program([{ ...suffer(0, 2, 0), negate: 'spirit' }]),
    f.context,
  );
  assert.equal(f.p.snapshot.active.mode, 'choose');
  const parent = [...f.p.snapshot.resolution.revealed[0].cards];
  answerPhysical(
    f.p,
    id,
    { kind: 'physical-choice', option: 'role-1-skill-1:1' },
    evidence(0, f.heroes[0].playerId),
  );
  assert.equal(f.p.snapshot.active.mode, 'scout');
  const scout = f.p.snapshot.active.options.map((o) => o.id);
  assert.ok(scout.every((c) => !parent.includes(c)));
  assert.equal(f.p.snapshot.resolution.revealed.length, 2);
  answerPhysical(
    f.p,
    id,
    { kind: 'physical-scout', prepare: null, discard: null, top: scout, bottom: [] },
    evidence(1, f.heroes[0].playerId),
  );
  assert.equal(f.p.snapshot.active.mode, 'allocate');
  assert.equal(f.p.snapshot.active.maximum, 2);
  const before = structuredClone(f.p);
  assert.throws(() =>
    answerPhysical(
      f.p,
      id,
      { kind: 'physical-allocate', ability: null, damage: 2, fear: 1 },
      evidence(2, f.heroes[0].playerId),
    ),
  );
  assert.deepEqual(f.p, before);
  answerPhysical(
    f.p,
    id,
    { kind: 'physical-allocate', ability: null, damage: 1, fear: 0 },
    evidence(3, f.heroes[0].playerId),
  );
  assert.equal(f.p.snapshot.parents[0].status, 'completed');
  assert.equal(f.p.snapshot.areas[0].damage.length, 1);
  assert.deepEqual(f.p.snapshot.resolution.revealed, []);
  assert.deepEqual(f.p.snapshot.resolution.resources.preparation.heroes[0].discard, [
    'role-1-skill-1:1',
    ...parent,
  ]);
  assert.doesNotThrow(() => validatePhysical(JSON.parse(JSON.stringify(f.p))));
});

test('weakness supply is conserved and source events extinguish a faceup persistent modifier', () => {
  const f = fresh(({ ir }) => {
    for (const d of ir.definitions.filter((d) => d.cardId.includes('damage'))) {
      d.body = [
        { op: 'gain-weakness', hero: 'self', n: 1, destination: 'shuffle-into-current-skill-deck' },
        { op: 'keep-faceup' },
      ];
      d.persistent = [
        { op: 'stat-modifier', window: 'continuous', stats: 'all', n: -1 },
        { op: 'self-flip-down', window: 'end-own-turn' },
      ];
    }
  });
  openPhysical(
    f.p,
    source,
    f.program([
      { ...suffer(0, 1, 0), face: 'faceup' },
      { kind: 'event', hero: 0, event: 'end-own-turn', threat: false, sufferedFear: 0 },
    ]),
    f.context,
  );
  assert.equal(f.p.snapshot.parents[0].status, 'completed');
  assert.equal(f.p.snapshot.resolution.resources.preparation.weaknessDeck.length, 16);
  assert.equal(f.p.snapshot.resolution.resources.preparation.heroes[0].deck.length, 15);
  assert.deepEqual(f.p.snapshot.resolution.faceup, []);
  assert.doesNotThrow(() => validatePhysical(f.p));
});

test('mixed physical discard applies a live replacement once, then returns the now covered copy under its own deck', () => {
  const f = fresh(({ ir }) => {
    for (const d of ir.definitions.filter((d) => d.cardId.includes('damage'))) {
      d.body = [{ op: 'keep-faceup' }];
      d.persistent = [
        {
          op: 'replace-discard',
          window: 'would-discard',
          hero: 'self',
          family: 'damage',
          face: 'up',
          instead: 'flip-down',
        },
      ];
    }
  });
  openPhysical(
    f.p,
    source,
    f.program([
      { ...suffer(0, 1, 0), face: 'faceup' },
      { kind: 'discard', hero: 0, count: 1, mode: 'exact', families: ['damage'] },
      { kind: 'discard', hero: 0, count: 1, mode: 'exact', families: ['damage'] },
    ]),
    f.context,
  );
  assert.equal(f.p.snapshot.parents[0].results[1].returned.damage, 0);
  assert.equal(f.p.snapshot.parents[0].results[2].returned.damage, 1);
  assert.equal(f.p.snapshot.decks.damage.length, 28);
  assert.deepEqual(f.p.snapshot.resolution.faceup, []);
  assert.doesNotThrow(() => validatePhysical(f.p));
});

test('materialized flip targets changed by descendants are skipped without drawing replacement targets', () => {
  const f = fresh(({ ir }) => {
    for (const d of ir.definitions.filter((d) => d.cardId.includes('damage')))
      d.body = [
        { op: 'flip-random', hero: 'self', family: 'damage', n: 1 },
        { op: 'discard-self' },
      ];
  });
  openPhysical(
    f.p,
    source,
    f.program([suffer(0, 2, 0), { kind: 'flip', hero: 0, family: 'damage', count: 2 }]),
    f.context,
  );
  assert.equal(f.p.snapshot.parents[0].status, 'completed');
  assert.equal(f.p.snapshot.parents[0].results[1].returned.damage, 2);
  assert.equal(f.p.snapshot.areas[0].damage.length, 0);
  assert.equal(f.p.snapshot.decks.damage.length, 28);
  assert.equal(
    f.p.snapshot.random.filter((r) => r.id.endsWith('/select') && r.population.length === 2).length,
    1,
  );
  assert.doesNotThrow(() => validatePhysical(JSON.parse(JSON.stringify(f.p))));
});

test('one conversion icon pays for one success and a Scout child, with parent fate still available afterward', () => {
  const f = fresh(({ ir, catalog }) => {
    const d = catalog.skills.find((c) => c.id === 'role-1-skill-1');
    ir.policies.push({
      id: d.id,
      kind: 'skill',
      definitionHash: hash(d),
      source: { sourceId: 'invented', locator: 'Policy!3' },
      effects: [{ op: 'convert-one-scout', scout: 1 }],
    });
  });
  const id = openPhysical(
    f.p,
    source,
    f.program([{ ...suffer(0, 1, 0), negate: 'spirit' }]),
    f.context,
  );
  const parent = [...f.p.snapshot.resolution.revealed[0].cards];
  answerPhysical(
    f.p,
    id,
    { kind: 'physical-choice', option: 'role-1-skill-1:1' },
    evidence(0, f.heroes[0].playerId),
  );
  assert.equal(f.p.snapshot.active.mode, 'scout');
  assert.equal(f.p.snapshot.active.options.length, 1);
  const child = f.p.snapshot.active.options[0].id;
  assert.ok(!parent.includes(child));
  answerPhysical(
    f.p,
    id,
    { kind: 'physical-scout', prepare: null, discard: null, top: [], bottom: [child] },
    evidence(1, f.heroes[0].playerId),
  );
  assert.equal(f.p.snapshot.active.mode, 'choose');
  assert.match(f.p.snapshot.active.options[0].label, /1 successi, 1 fati/);
  answerPhysical(
    f.p,
    id,
    { kind: 'physical-choice', option: 'resolve' },
    evidence(2, f.heroes[0].playerId),
  );
  assert.equal(f.p.snapshot.active.maximum, 1);
});

test('a single player may own several heroes in a P1 source without losing the solo roster contract', () => {
  const f = fresh();
  for (const h of f.p.heroes) h.playerId = f.p.heroes[0].playerId;
  for (const h of f.context.preparation.heroes) h.playerId = f.p.heroes[0].playerId;
  openPhysical(f.p, source, f.program([suffer(0, 1, 0)]), f.context);
  assert.equal(f.p.snapshot.parents[0].status, 'completed');
});

test('P1 refuses synthetic limits and malformed source environments without changing an accepted freeze', () => {
  const f = fresh();
  for (const edit of [
    (p) => {
      p.limits[0] = { kind: 'synthetic-fixed', damage: 56, fear: 56 };
    },
    (p) => {
      p.darknessHeroes = [0, 0];
    },
    (p) => {
      p.darknessHeroes = [4];
    },
  ]) {
    const p = f.program([suffer(0, 1, 0)]);
    edit(p);
    const before = structuredClone(f.p);
    assert.throws(() => openPhysical(f.p, source, p, f.context));
    assert.deepEqual(f.p, before);
  }
});

test('an absolute prevention prohibition also constrains the owner contributing Guard to another hero', () => {
  const f = fresh(({ ir, catalog }) => {
    const d = catalog.skills.find((c) => c.id === 'role-1-skill-1');
    ir.policies.push({
      id: d.id,
      kind: 'skill',
      definitionHash: hash(d),
      source: { sourceId: 'invented', locator: 'Policy!4' },
      effects: [{ op: 'guard', n: 2 }],
    });
    for (const d of ir.definitions.filter((d) => d.cardId.includes('damage'))) {
      d.body = [{ op: 'keep-faceup' }];
      d.persistent = [
        { op: 'prohibit', window: 'continuous', operation: 'prevent-damage-including-negate' },
      ];
    }
  });
  const id = openPhysical(
    f.p,
    source,
    f.program([{ ...suffer(0, 1, 0), face: 'faceup' }, suffer(1, 1, 1)]),
    f.context,
  );
  answerPhysical(
    f.p,
    id,
    { kind: 'physical-choice', option: 'close' },
    evidence(0, f.heroes[0].playerId),
  );
  const guard = f.p.snapshot.active.options.find((o) => o.id !== 'close').id;
  answerPhysical(
    f.p,
    id,
    { kind: 'physical-choice', option: guard },
    evidence(1, f.heroes[1].playerId),
  );
  assert.equal(f.p.snapshot.active.actorHeroId, f.heroes[0].heroId);
  assert.equal(f.p.snapshot.active.heroId, f.heroes[1].heroId);
  assert.deepEqual(f.p.snapshot.active.remaining, { damage: 0, fear: 1 });
});

test('legacy version2 Guard rewards survive replay and pending continuation unchanged', () => {
  for (const pending of [false, true]) {
    const f = fresh(({ ir, catalog }) => {
      const d = catalog.skills.find((c) => c.id === 'role-1-skill-1');
      ir.policies.push({
        id: d.id,
        kind: 'skill',
        definitionHash: hash(d),
        source: { sourceId: 'invented', locator: 'Migration!1' },
        effects: [{ op: 'guard', n: 1 }, { op: 'after-guard-inspiration' }],
      });
    });
    const children = [suffer(0, 1, 0)];
    if (pending) children.push({ kind: 'scout', hero: 0, count: 1 });
    const id = openPhysical(f.p, source, f.program(children), f.context);
    // Published P1a runs have no executionRules field. Their paid copy's
    // reaction was not retained; keep that historical result during migration.
    delete f.p.runs[0].executionRules;
    const offer = f.p.snapshot.active.options.find((o) => o.id.includes('role-1-skill-1')).id;
    answerPhysical(
      f.p,
      id,
      { kind: 'physical-choice', option: offer },
      evidence(0, f.heroes[0].playerId),
    );
    answerPhysical(
      f.p,
      id,
      { kind: 'physical-allocate', ability: offer, damage: 1, fear: 0 },
      evidence(1, f.heroes[0].playerId),
    );
    assert.equal(f.p.version, 2);
    assert.equal(f.p.snapshot.resolution.resources.preparation.heroes[0].inspiration, 2);
    const restored = JSON.parse(JSON.stringify(f.p));
    assert.doesNotThrow(() => validatePhysical(restored));
    if (pending) {
      const options = restored.snapshot.active.options;
      answerPhysical(
        restored,
        id,
        {
          kind: 'physical-scout',
          prepare: null,
          discard: null,
          top: [],
          bottom: options.map((o) => o.id),
        },
        evidence(2, f.heroes[0].playerId),
      );
      assert.equal(restored.snapshot.resolution.resources.preparation.heroes[0].inspiration, 2);
    }
    assert.equal(restored.snapshot.parents[0].returnCount, 1);
    assert.doesNotThrow(() => validatePhysical(restored));
  }
});

for (const family of ['damage', 'fear']) {
  test(`real draw boundary for ${family} keeps every dealt card and stops only on the next missing copy`, () => {
    const f = fresh();
    const deck = [...f.p.snapshot.decks[family]];
    assert.equal(deck.length, 28);
    const child = suffer(0, family === 'damage' ? 29 : 0, family === 'fear' ? 29 : 0);
    openPhysical(f.p, source, f.program([child]), f.context);
    const snapshot = f.p.snapshot;
    assert.deepEqual(snapshot.areas[0][family], deck);
    assert.deepEqual(snapshot.decks[family], []);
    assert.equal(snapshot.active.kind, 'gate');
    assert.equal(snapshot.active.reason, 'required-deck-empty');
    assert.equal(snapshot.active.family, family);
    assert.equal(snapshot.active.remaining[family], 1);
    assert.equal(snapshot.parents[0].status, 'suspended');
    assert.equal(snapshot.parents[0].returnCount, 0);
    const saved = JSON.parse(JSON.stringify(f.p));
    validatePhysical(saved);
    assert.deepEqual(saved.snapshot, snapshot);
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { mainAuthority } from './journey-main-helper.mjs';
import { attachFourthOpening } from './fixtures/fourth-opening.mjs';
import { battleGeometry, validateCampDepartureSource } from '../dist/scenario-library.mjs';

test('both fourth layouts link to the third camp with four walls and fifteen open edges', async () => {
  const source = await mainAuthority();
  for (const variant of ['amber', 'violet']) {
    const s = attachFourthOpening(source, variant);
    const { definition, layout } = battleGeometry(validateCampDepartureSource(s).s);
    assert.equal(layout.id, variant);
    assert.equal(definition.spaces.length, 10);
    assert.equal(definition.connections.length, 15);
    assert.equal(definition.walls.length, 4);
    assert.equal(validateCampDepartureSource(source).s.target.id, 2);
  }
});
test('a fourth departure rejects missing, duplicate and foreign placements before play', async () => {
  const source = await mainAuthority();
  const s = attachFourthOpening(source);
  for (const edit of [
    (x) => x.instructions.splice(11, 1),
    (x) => (x.instructions[11].anchor = x.instructions[12].anchor),
    (x) => (x.instructions[12].handler = x.instructions[11].handler),
    (x) => (x.instructions[4].anchors[0] = 'clue'),
    (x) => (x.instructions[0].route = x.instructions[0].informant),
    (x) => (x.instructions[0].warning = x.instructions[0].brawl),
    (x) => (x.story.fires[0].node = x.story.fires[1].node),
    (x) => (x.story.fires[1].handler = x.story.guests[0].handler),
    (x) => (x.story.fires[1].anchor = x.story.fires[2].anchor),
    (x) => (x.target.id = 2),
    (x) => (x.continuation = source.continuation),
    (x) => x.board.compiled.layouts[1].walls.pop(),
  ]) {
    const bad = structuredClone(s);
    edit(bad);
    assert.throws(() => validateCampDepartureSource(bad));
  }
});

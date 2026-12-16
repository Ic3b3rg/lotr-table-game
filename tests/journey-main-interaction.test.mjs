import test from 'node:test';
import { lookInput } from './interaction-look-helper.mjs';
import { firstMainTurn } from './journey-main-helper.mjs';
import { exerciseMainInteraction } from './journey-main-interaction-helper.mjs';

test('new main A3 activates verified before-interaction look once, keeps it private and resumes its source parent', async (t) => {
  const r = await firstMainTurn(t, {
    frontEdit(ir, catalog, raw) {
      const look = lookInput(raw, catalog);
      ir.interactionLook = look.interactionLook;
      ir.policies.push(...look.policies);
    },
  });
  await exerciseMainInteraction(r);
});

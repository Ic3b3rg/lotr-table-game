import { addEncounter } from './map-encounters.mjs';
import { hash } from './camp-departure.mjs';
import { compileSourceDeployment } from '../../dist/combat-library.mjs';
import { attachFourthOpening } from './fourth-opening.mjs';

export function attachFifthOpening(dep) {
  const c = dep.continuation,
    pack = c.startup.pack;
  const inn = attachFourthOpening(dep),
    source = (inn.story.next.source = 'fixture.assets:5900');
  const generator = structuredClone(c.generator);
  const t = generator.template,
    s = t.selection;
  generator.algorithm = 'session-A5-generator-pack-v1';
  generator.identity = { ...generator.identity, adventureId: 5, adventureSource: source };
  s.algorithm = 'source-selection-A5-v1';
  for (const a of [s, t.geometry, t.placement])
    a.provenance.files.push({ file: 'fixture.assets', sha256: hash('example') });
  for (const [index, n] of [0, 2].entries()) {
    const tile = s.standard[n];
    const code = ['200A', '307A'][index];
    s.products[0].tileCodes[s.products[0].tileCodes.indexOf(tile.code)] = code;
    tile.code = code;
    s.sections[index].start = { modelSource: tile.modelSource, isStandard: true };
  }
  for (const section of s.sections) section.fixedEncounterSources = [];
  for (const section of t.placement.sections) section.sectionEncounterSources = [];
  const sites = [1, 2, 3, 4, 6, 2, 5].map((section, n) => {
    const encounterId = 100800 + n;
    const model = addEncounter(
      { assembly: { selection: s }, placement: t.placement },
      { id: encounterId, type: 0 },
    );
    if (n === 0) t.placement.models.at(-1).specificTileModelSource = s.standard[2].modelSource;
    s.sections[section].fixedEncounterSources.push(model);
    t.placement.sections[section].sectionEncounterSources.push(model);
    return {
      source: t.placement.models.at(-1).prefab.source,
      encounterId,
      nodeSource: 'invented.assets:' + (60000 + n),
      fsmSource: 'invented.assets:' + (61000 + n),
      initializationHash: hash(n),
      closureHash: hash([n]),
    };
  });
  const deployment = structuredClone(pack.manifest.followup.deployment.source);
  const adventure = deployment.assets.find((a) => a.source === deployment.adventure);
  adventure.source = deployment.adventure = source;
  Object.assign(adventure.data, {
    ThreatLimit: 90,
    NumberReservedEliteBanners: 0,
    StartingEnemyReserveList: [{ Enemy: { m_FileID: 0, m_PathID: 11 }, Quantity: 1 }],
  });
  adventure.dataHash = hash(adventure.data);
  const combat = structuredClone(pack.manifest.combat.source);
  combat.format = 'combat-closure-A5-v1';
  combat.deploymentFingerprint = compileSourceDeployment(deployment).fingerprint;
  const bonus = structuredClone(combat.assets.find((a) => a.cls === 'EnemyBonusModel'));
  const base = bonus.source;
  bonus.source = 'fixture.assets:32';
  Object.assign(bonus.data, { _id: 32, Health: 3, Physical: 2, Fear: 1, BlocksModifiers: 16 });
  bonus.dataHash = hash(bonus.data);
  bonus.objectHash = hash(['invented', bonus.data]);
  combat.assets.push(bonus);
  const model = combat.assets.find((a) => a.cls === 'EnemyModel');
  const { Health: health, Armor: armor, Sorcery: sorcery } = model.data;
  combat.scriptedGroups = [
    {
      key: 'captain',
      model: model.source,
      bonuses: [base, bonus.source],
      logic: 'fixture.assets:824',
      sourceGroup: null,
      objectHash: hash('example group'),
      baseStats: [{ health, armor, sorcery }],
    },
  ];
  const trial = { test: 'Prova', pass: 'Riuscita', fail: 'Fallita' };
  const site = {
    ...trial,
    intro: 'Indaga',
    again: 'Riprova',
    retry: 'Nuova prova',
    outro: 'Torna ancora',
  };
  inn.fifth = {
    generator,
    combat,
    deployment,
    sites,
    principal: 'fixture.assets:7100',
    evidenceHash: hash('fifth'),
    secondEvent: 'fixture.assets:7203',
    firstEvent: {
      gameObject: 'fixture.assets:7200',
      definition: 'fixture.assets:7201',
      source: 'fixture.assets:7202',
      initializationHash: hash('init'),
      lifecycleHash: hash('events'),
    },
    story: {
      intro: 'Il quinto viaggio',
      won: 'won5',
      victory: ['Successo', 'Premi'],
      sites: [site, site],
      owner: 'Chi lo prende?',
      first: 'Il primo',
      objective3: 'Trova gli altri',
      objective4: 'Raggiungi il lago',
      searchLabel: 'Cerca',
      cancel: 'Esci',
      entrance: {
        intro: 'Passaggio',
        label: 'Scopri',
        reveal: 'Aperto',
        end: 'Entra',
        trials: [trial, trial, trial],
      },
      pool: { intro: 'Lago', label: 'Prova', wrong: 'Scarta', empty: 'Serve lo scettro' },
      reinforce: ['Sentinelle', 'Guardiani', 'Vedette', 'Pattuglia'],
      fear: '{0} e gli eroi vicini subiscono Paura.',
      defeat: ['Tempo scaduto', 'Ritirata', 'Ritorno al campo'],
      next: {
        source: 'fixture.assets:810',
        modelHash: hash('sei'),
        name: 'Sesto viaggio',
        location: 'Passo',
        story: 'La nuova missione',
      },
      enemies: 'Tessera {0}',
      captain: 'Capitano',
      reinforcements: 'Pattuglia',
      start: 'Partenza {0}',
      heroes: 'Scoprite tre carte',
      objective: 'Sconfiggete il capitano',
      capture: 'Interrogate il capitano',
      prisoner: {
        prompt: 'Domanda',
        ask: 'Interroga',
        test: 'Agilità 2',
        success: 'Informazione e ricompensa',
        failure: 'Informazione',
        discovery: 'Rovine',
        objective: 'Trova la reliquia',
      },
      search: 'Cercate',
    },
  };
  c.startup.campDepartureCertificate = { instructionHash: hash(inn) };
  c.startupHash = hash(c.startup);
  return inn;
}

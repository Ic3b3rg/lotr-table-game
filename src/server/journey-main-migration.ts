const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const rows = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function departure(value: unknown): boolean {
  const d = object(value);
  const next = d.version === 'source-camp-departure-v1' ? object(d.continuation) : d;
  return next.version === 'source-camp-departure-A3-v2' || mainPack(object(next.startup).pack);
}
function mainPack(value: unknown): boolean {
  const manifest = object(object(value).manifest);
  return (
    manifest.journeyMain !== undefined ||
    object(object(manifest.combat).source).format === 'combat-closure-A3-main-v1' ||
    object(manifest.combat).version === 'combat-closure-A3-main-v1'
  );
}
function scenario(value: unknown): boolean {
  const s = object(value),
    manifest = object(object(s.pack).manifest);
  return (
    s.journeyMain !== undefined ||
    object(s.conclusion).version === 'source-journey-main-A3-v1' ||
    rows(s.tasks).some((value) => {
      const task = object(value),
        adjacent = rows(task.adjacent);
      return (
        task.kind === 'exploration' &&
        (adjacent.length > 4 ||
          adjacent.some((section) => typeof section === 'number' && section > 3) ||
          (typeof task.adjacentIndex === 'number' && task.adjacentIndex > 4))
      );
    }) ||
    mainPack(s.pack) ||
    departure(manifest.campDeparture) ||
    departure(manifest.battleStartup)
  );
}

export function hasHistoricalJourneyMainCycle(value: unknown): boolean {
  const state = object(value);
  return [state, ...rows(state.episodes)].some((value) => {
    const domain = object(value),
      cycle = object(object(domain.physical).cycle);
    return (
      typeof cycle.version === 'number' &&
      cycle.version <= 4 &&
      (scenario(domain.scenario) || scenario(object(cycle.seed).scenario))
    );
  });
}

/** Known authority/origin/archive paths only. Dictionary words and prose are inert. */
export function hasJourneyMainForms(value: unknown): boolean {
  const state = object(value);
  return [state, ...rows(state.episodes)].some((value) => {
    const domain = object(value),
      cycle = object(object(domain.physical).cycle);
    return (
      cycle.version === 5 || scenario(domain.scenario) || scenario(object(cycle.seed).scenario)
    );
  });
}

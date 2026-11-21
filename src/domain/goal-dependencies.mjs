export function hasGoalDependencyCycle(goalDependencies) {
  const dependenciesByGoalId = new Map(goalDependencies.map(({ goalId, dependsOnGoalIds }) => [goalId, new Set(dependsOnGoalIds)]));
  const unresolvedDependencyCount = new Map();
  const dependentsByGoalId = new Map();

  for (const [goalId, dependencies] of dependenciesByGoalId) {
    const knownDependencies = [...dependencies].filter((dependencyId) => dependenciesByGoalId.has(dependencyId));
    unresolvedDependencyCount.set(goalId, knownDependencies.length);
    for (const dependencyId of knownDependencies) {
      const dependents = dependentsByGoalId.get(dependencyId) ?? [];
      dependents.push(goalId);
      dependentsByGoalId.set(dependencyId, dependents);
    }
  }

  const ready = [...unresolvedDependencyCount]
    .filter(([, dependencyCount]) => dependencyCount === 0)
    .map(([goalId]) => goalId);
  let visitedCount = 0;
  for (let index = 0; index < ready.length; index += 1) {
    const goalId = ready[index];
    visitedCount += 1;
    for (const dependentId of dependentsByGoalId.get(goalId) ?? []) {
      const remaining = unresolvedDependencyCount.get(dependentId) - 1;
      unresolvedDependencyCount.set(dependentId, remaining);
      if (remaining === 0) ready.push(dependentId);
    }
  }
  return visitedCount !== dependenciesByGoalId.size;
}

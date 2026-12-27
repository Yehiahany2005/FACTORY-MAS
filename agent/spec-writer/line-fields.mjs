/* The fields of a station's document that its line decides. Used by the line writer and by agent/sim/changes.mjs. */

/**
 * Sets the fields of a station spec that the line decides (D43), so they can never disagree with
 * it: the station's id and code, its place in the line, its neighbours and the stages the product
 * crosses there, the belt height at its interface, and the line's product's arrive and leave stages.
 * The ports stay the writer's (they are geometry); the checks hold them to the belt height.
 */
export function lineFields(spec, line, index) {
  const entry = line?.stations?.[index];
  if (!spec?.meta || !entry) return spec;
  spec.meta.id = entry.id;
  spec.meta.code = entry.code;
  spec.meta.line = { id: line.meta.id, name: line.meta.name, order: index + 1 };
  const stage = (name) => ({ stage: name, description: line.product.stages.find((item) => item.stage === name)?.description ?? name });
  const product = (spec.products ?? []).find((candidate) => candidate?.id === line.product.id);
  if (product) {
    product.arrives = stage(entry.takes);
    product.leaves = stage(entry.gives);
    product.madeHere = false;
  }
  if (spec.connections && typeof spec.connections === 'object') {
    const neighbour = (other, name) => (other ? { station: other.id, name: `${other.code} · ${other.name}`.slice(0, 120), stage: name } : null);
    spec.connections.upstream = neighbour(line.stations[index - 1], entry.takes);
    spec.connections.downstream = neighbour(line.stations[index + 1], entry.gives);
    if (spec.connections.interface && typeof spec.connections.interface === 'object') spec.connections.interface.height = line.belt.height;
  }
  return spec;
}

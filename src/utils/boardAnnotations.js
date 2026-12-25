export function isEngineBoardShape(shape) {
  return String(shape?.brush || "").startsWith("enginePv");
}

function removeUndefinedValues(value) {
  if (Array.isArray(value)) return value.filter((entry) => entry !== undefined).map(removeUndefinedValues);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([, entry]) => entry !== undefined)
    .map(([key, entry]) => [key, removeUndefinedValues(entry)]));
}

function normalizeShape(shape) {
  if (!shape || typeof shape !== "object") return shape;
  const next = { ...shape };
  // Chessground may emit `modifiers` (plural object) instead of `modifier` (singular string).
  if (next.modifiers !== undefined) {
    if (next.modifier === undefined) {
      next.modifier = JSON.stringify(next.modifiers);
    }
    delete next.modifiers;
  }
  // Drop keys outside the bounded server schema.
  delete next.customSvg;
  delete next.label;
  return next;
}

export function onlyUserBoardShapes(shapes) {
  return (Array.isArray(shapes) ? shapes : [])
    .filter((shape) => !isEngineBoardShape(shape))
    .map(normalizeShape)
    .map(removeUndefinedValues);
}

export function mergeBoardAnnotationsWithEngineShapes(currentShapes, annotationShapes) {
  const engineShapes = (Array.isArray(currentShapes) ? currentShapes : []).filter(isEngineBoardShape);
  return [...engineShapes, ...(Array.isArray(annotationShapes) ? annotationShapes : [])];
}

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

export function onlyUserBoardShapes(shapes) {
  return (Array.isArray(shapes) ? shapes : [])
    .filter((shape) => !isEngineBoardShape(shape))
    .map(removeUndefinedValues);
}

export function mergeBoardAnnotationsWithEngineShapes(currentShapes, annotationShapes) {
  const engineShapes = (Array.isArray(currentShapes) ? currentShapes : []).filter(isEngineBoardShape);
  return [...engineShapes, ...(Array.isArray(annotationShapes) ? annotationShapes : [])];
}

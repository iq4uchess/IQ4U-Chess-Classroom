import { useEffect, useRef } from "react";
import { listenBoardAnnotations } from "../../services/firebase.js";
import { mergeBoardAnnotationsWithEngineShapes } from "../../utils/boardAnnotations.js";

function getSuppressed(suppressRef, suppressIndex) {
  if (!suppressRef?.current) return false;
  return Array.isArray(suppressRef.current)
    ? !!suppressRef.current[suppressIndex]
    : !!suppressRef.current;
}

function setSuppressed(suppressRef, suppressIndex, value) {
  if (!suppressRef) return;
  if (Array.isArray(suppressRef.current)) suppressRef.current[suppressIndex] = value;
  else suppressRef.current = value;
}

export default function BoardAnnotationSync({
  scope,
  id,
  groundRef,
  boardIndex = 0,
  drawingsRef,
  setDrawings,
  suppressRef,
  suppressIndex = boardIndex,
}) {
  const pendingShapesRef = useRef(null);

  useEffect(() => {
    if (!scope || !id) return undefined;
    let active = true;
    let frame = 0;
    const applyShapes = (shapes, attempts = 0) => {
      if (!active) return;
      const ground = Array.isArray(groundRef?.current)
        ? groundRef.current[boardIndex]
        : groundRef?.current;
      if (!ground) {
        if (attempts < 20) frame = requestAnimationFrame(() => applyShapes(shapes, attempts + 1));
        else pendingShapesRef.current = shapes;
        return;
      }
      const mergedShapes = mergeBoardAnnotationsWithEngineShapes(
        ground.state?.drawable?.shapes || [],
        shapes,
      );
      const previousSuppressed = getSuppressed(suppressRef, suppressIndex);
      setSuppressed(suppressRef, suppressIndex, true);
      try {
        ground.set({ drawable: { shapes: mergedShapes } });
        if (drawingsRef) drawingsRef.current = mergedShapes;
        if (typeof setDrawings === "function") setDrawings(mergedShapes);
        pendingShapesRef.current = null;
      } finally {
        setSuppressed(suppressRef, suppressIndex, previousSuppressed);
      }
    };

    const unsubscribe = listenBoardAnnotations({ scope, id, callback: (record) => {
      if (!record || !Array.isArray(record.shapes)) return;
      pendingShapesRef.current = record.shapes;
      applyShapes(record.shapes);
    } });
    const retryPending = () => {
      if (active && pendingShapesRef.current) applyShapes(pendingShapesRef.current);
    };
    const retryFrame = requestAnimationFrame(retryPending);

    return () => {
      active = false;
      unsubscribe?.();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(retryFrame);
    };
  }, [scope, id, groundRef, boardIndex, drawingsRef, setDrawings, suppressRef, suppressIndex]);

  return null;
}

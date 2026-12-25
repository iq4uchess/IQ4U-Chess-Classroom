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
    let lastUpdatedAt = 0;
    let applyFrame = 0;

    const getGround = () => Array.isArray(groundRef?.current)
      ? groundRef.current[boardIndex]
      : groundRef?.current;

    const applyShapes = (shapes, updatedAt = 0) => {
      if (!active) return;
      if (updatedAt && updatedAt < lastUpdatedAt) return;
      const ground = getGround();
      if (!ground) {
        pendingShapesRef.current = { shapes, updatedAt };
        return;
      }
      const mergedShapes = mergeBoardAnnotationsWithEngineShapes(
        ground.state?.drawable?.shapes || [],
        shapes,
      );
      lastUpdatedAt = updatedAt || lastUpdatedAt;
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

    // Drain pending shapes as soon as the ground becomes available.
    // Runs only while pendingShapesRef is non-null; stops on apply or unmount.
    const drainPending = () => {
      if (!active) { applyFrame = 0; return; }
      const pending = pendingShapesRef.current;
      if (!pending) { applyFrame = 0; return; }
      const ground = getGround();
      if (ground) {
        applyShapes(pending.shapes, pending.updatedAt);
      }
      if (pendingShapesRef.current) {
        applyFrame = requestAnimationFrame(drainPending);
      } else {
        applyFrame = 0;
      }
    };

    const unsubscribe = listenBoardAnnotations({ scope, id, callback: (record) => {
      if (!record || (record.shapes !== undefined && !Array.isArray(record.shapes))) return;
      const updatedAt = record?.updatedAt || 0;
      pendingShapesRef.current = { shapes: record.shapes, updatedAt };
      applyShapes(record.shapes, updatedAt);
      if (pendingShapesRef.current && !applyFrame) {
        applyFrame = requestAnimationFrame(drainPending);
      }
    } });

    return () => {
      active = false;
      if (applyFrame) cancelAnimationFrame(applyFrame);
      unsubscribe?.();
      pendingShapesRef.current = null;
    };
  }, [scope, id, groundRef, boardIndex, drawingsRef, setDrawings, suppressRef, suppressIndex]);

  return null;
}

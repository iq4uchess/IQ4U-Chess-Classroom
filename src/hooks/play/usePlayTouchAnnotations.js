import { useEffect } from "react";
import { mergeBoardAnnotationsWithEngineShapes, onlyUserBoardShapes } from "../../utils/boardAnnotations.js";

const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_DISTANCE = 12;

function pointOf(touch) { return touch ? { x: touch.clientX, y: touch.clientY } : null; }
function distanceSquared(a, b) {
  if (!a || !b) return Infinity;
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

export function usePlayTouchAnnotations({ boardRef, groundRef, drawingsRef }) {
  useEffect(() => {
    const board = boardRef?.current;
    if (!board) return undefined;
    let previousTap = null;
    let gesture = null;
    let pendingSingle = null;
    let blocked = false;

    const ground = () => groundRef?.current || null;
    const stop = (event) => {
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();
    };
    const squareAt = (point) => {
      try { return ground()?.getKeyAtDomPos?.([point.x, point.y]) || null; } catch { return null; }
    };
    const getUserCircles = () => onlyUserBoardShapes(ground()?.state?.drawable?.shapes || [])
      .filter((shape) => shape?.brush === "green" && shape.orig && !shape.dest);
    const saveUserShapes = (shapes) => {
      const g = ground();
      if (!g) return;
      const merged = mergeBoardAnnotationsWithEngineShapes(g.state?.drawable?.shapes || [], shapes);
      g.setShapes?.(merged);
      if (!g.setShapes) g.set?.({ drawable: { shapes: merged } });
      if (drawingsRef) drawingsRef.current = merged;
      if (typeof g.state?.drawable?.onChange === "function") g.state.drawable.onChange(merged);
    };
    const toggleCircle = (square) => {
      if (!square) return;
      const circles = getUserCircles();
      const index = circles.findIndex((shape) => shape.orig === square);
      if (index >= 0) circles.splice(index, 1);
      else circles.push({ orig: square, brush: "green" });
      saveUserShapes(circles);
    };
    const clearCircles = () => saveUserShapes(getUserCircles().filter((shape) => false));
    const hasCircle = (square) => getUserCircles().some((shape) => shape.orig === square);
    const squareIsEmpty = (square) => !ground()?.state?.pieces?.get?.(square);
    const isSelectedDestination = (square) => {
      const state = ground()?.state;
      const selected = state?.selected;
      if (!selected) return false;
      const destinations = state?.movable?.dests?.get?.(selected) || [];
      return destinations.includes(square);
    };
    const runPendingSingle = () => {
      const pending = pendingSingle;
      pendingSingle = null;
      if (!pending) return;
      if (pending.kind === "remove") {
        const circles = getUserCircles().filter((shape) => shape.orig !== pending.square);
        saveUserShapes(circles);
      } else if (pending.kind === "clear") clearCircles();
    };
    const queueSingle = (kind, square) => {
      if (pendingSingle?.timer) clearTimeout(pendingSingle.timer);
      const pending = { kind, square, timer: null };
      pending.timer = setTimeout(() => {
        if (pendingSingle !== pending) return;
        runPendingSingle();
        previousTap = null;
      }, DOUBLE_TAP_MS + 30);
      pendingSingle = pending;
    };

    const onStart = (event) => {
      if (event.touches?.length !== 1) {
        if (pendingSingle?.timer) clearTimeout(pendingSingle.timer);
        pendingSingle = null;
        previousTap = null;
        gesture = null;
        blocked = true;
        return;
      }
      blocked = false;
      const touch = event.changedTouches?.[0] || event.touches[0];
      const point = pointOf(touch);
      const square = point && squareAt(point);
      if (!square) { gesture = null; previousTap = null; return; }
      const now = Date.now();
      const isDouble = previousTap?.square === square
        && now - previousTap.at <= DOUBLE_TAP_MS
        && distanceSquared(previousTap.point, point) <= DOUBLE_TAP_DISTANCE ** 2;
      gesture = { square, point, last: point, double: isDouble, moved: false };
      if (isDouble) {
        if (pendingSingle?.timer) clearTimeout(pendingSingle.timer);
        pendingSingle = null;
        previousTap = null;
        stop(event);
      } else {
        previousTap = { square, point, at: now };
        if (hasCircle(square)) queueSingle("remove", square);
        else if (squareIsEmpty(square) && getUserCircles().length && !isSelectedDestination(square)) queueSingle("clear", square);
      }
    };
    const onMove = (event) => {
      if (!gesture || blocked) return;
      const touch = Array.from(event.touches || []).find((item) => item.identifier === event.changedTouches?.[0]?.identifier) || event.touches?.[0];
      const point = pointOf(touch);
      gesture.last = point;
      if (distanceSquared(gesture.point, point) > 12 ** 2) {
        gesture.moved = true;
        if (gesture.double) { gesture.double = false; previousTap = null; }
      }
    };
    const onEnd = (event) => {
      if (blocked || !gesture) return;
      const active = gesture;
      gesture = null;
      if (active.double && !active.moved) {
        stop(event);
        toggleCircle(active.square);
        previousTap = null;
      } else if (active.moved) {
        previousTap = null;
        // Leave all drags to Chessground: mobile annotations are circles only.
      }
    };
    const onCancel = () => { gesture = null; previousTap = null; blocked = false; };

    board.addEventListener("touchstart", onStart, { capture: true, passive: false });
    document.addEventListener("touchmove", onMove, { capture: true, passive: false });
    document.addEventListener("touchend", onEnd, { capture: true, passive: false });
    document.addEventListener("touchcancel", onCancel, { capture: true, passive: false });
    return () => {
      if (pendingSingle?.timer) clearTimeout(pendingSingle.timer);
      board.removeEventListener("touchstart", onStart, true);
      document.removeEventListener("touchmove", onMove, true);
      document.removeEventListener("touchend", onEnd, true);
      document.removeEventListener("touchcancel", onCancel, true);
    };
  }, [boardRef, groundRef, drawingsRef]);

  return {};
}

export default usePlayTouchAnnotations;

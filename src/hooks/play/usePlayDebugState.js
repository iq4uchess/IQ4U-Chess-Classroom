// Play debug / churn state (extracted from src/pages/play.jsx in refactor phase H3).
//
// These four are write-only re-render churn / vestigial debug instrumentation: each is
// declared `const [, setX] = useState(...)` and the value is never read (noLegalMoves,
// which IS read, is unrelated and stays in play.jsx). They are preserved verbatim per
// blueprint §24 defect D3 — do not rely on them and do not remove them.
//
// The four original declarations were at src/pages/play.jsx:168,169,171,172. They are
// relocated byte-for-byte into this hook; play.jsx destructures the four setters and the
// rest of the component keeps using those names unchanged.
import { useState } from "react";

export function usePlayDebugState() {
  const [, setLastWrite] = useState(null);
  const [, setLastRead] = useState(null);
  const [, setRoomFenError] = useState(false);
  const [, setPresenceStatus] = useState(null);
  return { setLastWrite, setLastRead, setRoomFenError, setPresenceStatus };
}

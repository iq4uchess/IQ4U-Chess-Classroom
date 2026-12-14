import { useEffect, useState } from "react";
import winVideo from "../../assets/icons/checkmate.gif";
import lossGif from "../../assets/icons/Checkmate Loss Reactions.gif";
import { getDrawReasonLabel } from "../../utils/gameOutcome.js";

export default function GameResultOverlay({ result, playerColor }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!result) { setVisible(false); return undefined; }
    setVisible(true);
    const timer = setTimeout(() => setVisible(false), 10000);
    return () => clearTimeout(timer);
  }, [result?.type, result?.ts, result?.winnerColor]);
  if (!visible || !result) return null;
  const drawn = !result.winnerColor || ["draw", "stalemate", "insufficient-material", "threefold-repetition", "fifty-move", "seventy-five-move"].includes(result.type);
  const won = !drawn && result.winnerColor === playerColor;
  return <div role="status" aria-live="assertive" style={{ position: "absolute", inset: 0, zIndex: 20, display: "grid", placeItems: "center", overflow: "hidden", pointerEvents: "none", background: "rgba(8,16,30,.42)" }}>
    {drawn ? <div style={{ textAlign: "center", padding: 18, borderRadius: 14, color: "white", background: "rgba(17,35,57,.9)", fontSize: 22, fontWeight: 700 }}>🎉 Draw<br /><small style={{ fontSize: 14 }}>{getDrawReasonLabel(result.type)}</small></div>
      : <div style={{ textAlign: "center", color: "white", textShadow: "0 2px 8px #000", fontSize: 22, fontWeight: 700 }}>{won ? <><img src={winVideo} alt="" style={{ display: "block", maxWidth: "80vw", maxHeight: "55vh", objectFit: "contain" }} />You won</> : <><img src={lossGif} alt="" style={{ display: "block", maxWidth: "80vw", maxHeight: "55vh", objectFit: "contain" }} />You lost</>}</div>}
  </div>;
}

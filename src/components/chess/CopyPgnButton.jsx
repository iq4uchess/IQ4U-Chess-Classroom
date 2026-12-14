import { useState } from "react";
import "./MoveNotation.css";
import { buildGamePgn } from "../../utils/gamePgn.js";

async function copyText(text) {
  try {
    if (globalThis.navigator?.clipboard?.writeText) {
      await globalThis.navigator.clipboard.writeText(text);
      return;
    }
  } catch {}

  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.appendChild(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  if (!copied) throw new Error("Clipboard copy failed.");
}

export default function CopyPgnButton({ moves = [], scoresByPly = {}, startingFen = null, result = null, compact = false }) {
  const [status, setStatus] = useState("");

  const handleCopy = async () => {
    try {
      const pgn = buildGamePgn({ moves, scoresByPly, startingFen, result });
      await copyText(pgn);
      setStatus("copied");
    } catch {
      setStatus("error");
    }
  };

  return (
    <span className="copy-pgn-control">
      <button
        type="button"
        className={`copy-pgn-button${compact ? " is-compact" : ""}`}
        onClick={handleCopy}
        disabled={!moves.length}
        aria-label="Copy PGN"
        aria-live="polite"
        title="Copy full game as PGN"
      >
        {status === "copied" ? "Copied" : status === "error" ? "Copy failed" : "Copy PGN"}
      </button>
    </span>
  );
}

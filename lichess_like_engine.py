#!/usr/bin/env python3
"""
Lichess-like weakened Stockfish move selector.

This script mimics "Play with Computer" levels by:
1) Limiting search depth per level.
2) Asking for a MultiPV move pool.
3) Randomly selecting among moves whose evaluation is within an allowed
   centipawn loss from the best move.

Usage examples:
  python lichess_like_engine.py --fen "startpos" --level 3
  python lichess_like_engine.py --fen "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" --level 5
  python lichess_like_engine.py --fen "<FEN>" --level 2 --stockfish "stockfish"

Output:
  Prints exactly one selected move in UCI format (e.g., e2e4).
"""

from __future__ import annotations

import argparse
import random
import re
import subprocess
import sys
from dataclasses import dataclass
from typing import Dict, List, Optional


LEVELS = {
    1: {"depth": 2, "cp_tolerance": 600, "multipv": 5},
    2: {"depth": 3, "cp_tolerance": 400, "multipv": 4},
    3: {"depth": 4, "cp_tolerance": 300, "multipv": 4},
    4: {"depth": 5, "cp_tolerance": 200, "multipv": 3},
    5: {"depth": 7, "cp_tolerance": 100, "multipv": 3},
    6: {"depth": 10, "cp_tolerance": 50, "multipv": 2},
    7: {"depth": 13, "cp_tolerance": 20, "multipv": 2},
    8: {"depth": 20, "cp_tolerance": 0, "multipv": 1},  # 18+ approximated as 20
}


MULTIPV_RE = re.compile(r"\bmultipv\s+(\d+)\b")
SCORE_CP_RE = re.compile(r"\bscore\s+cp\s+(-?\d+)\b")
SCORE_MATE_RE = re.compile(r"\bscore\s+mate\s+(-?\d+)\b")
PV_RE = re.compile(r"\bpv\s+([a-h][1-8][a-h][1-8][qrbn]?)")


@dataclass
class Candidate:
    multipv: int
    move: str
    score_cp: int


def mate_to_cp(mate_in: int) -> int:
    """
    Convert mate scores to large cp values so they can be compared with cp.
    Positive mate is winning for side to move; negative is losing.
    """
    sign = 1 if mate_in > 0 else -1
    distance = abs(mate_in)
    return sign * (100000 - distance * 100)


class UCIEngine:
    def __init__(self, binary: str = "stockfish") -> None:
        self.proc = subprocess.Popen(
            [binary],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
            bufsize=1,
        )
        if not self.proc.stdin or not self.proc.stdout:
            raise RuntimeError("Failed to start Stockfish process.")
        self._send("uci")
        self._read_until("uciok")
        self._send("isready")
        self._read_until("readyok")

    def close(self) -> None:
        if self.proc.poll() is None:
            try:
                self._send("quit")
            except Exception:
                pass
            self.proc.kill()

    def _send(self, command: str) -> None:
        assert self.proc.stdin is not None
        self.proc.stdin.write(command + "\n")
        self.proc.stdin.flush()

    def _read_until(self, token: str) -> List[str]:
        assert self.proc.stdout is not None
        lines: List[str] = []
        while True:
            line = self.proc.stdout.readline()
            if line == "":
                raise RuntimeError("Stockfish process terminated unexpectedly.")
            line = line.strip()
            lines.append(line)
            if token in line:
                return lines

    def bestmove_multipv(self, fen: str, depth: int, multipv: int) -> List[Candidate]:
        self._send(f"setoption name MultiPV value {multipv}")
        self._send("isready")
        self._read_until("readyok")

        if fen.strip().lower() == "startpos":
            self._send("position startpos")
        else:
            self._send(f"position fen {fen}")

        self._send(f"go depth {depth}")
        lines = self._read_until("bestmove")

        bestmove_line = lines[-1]
        bestmove = bestmove_line.split()[1] if len(bestmove_line.split()) > 1 else None

        by_pv: Dict[int, Candidate] = {}
        for line in lines:
            if not line.startswith("info "):
                continue
            mp = MULTIPV_RE.search(line)
            pv = PV_RE.search(line)
            if not mp or not pv:
                continue

            idx = int(mp.group(1))
            move = pv.group(1)

            cp_match = SCORE_CP_RE.search(line)
            mate_match = SCORE_MATE_RE.search(line)
            if cp_match:
                score = int(cp_match.group(1))
            elif mate_match:
                score = mate_to_cp(int(mate_match.group(1)))
            else:
                continue

            by_pv[idx] = Candidate(multipv=idx, move=move, score_cp=score)

        candidates = [by_pv[k] for k in sorted(by_pv.keys())]
        if not candidates and bestmove:
            candidates = [Candidate(multipv=1, move=bestmove, score_cp=0)]
        return candidates


def choose_weakened_move(candidates: List[Candidate], cp_tolerance: int) -> str:
    if not candidates:
        raise RuntimeError("No candidate moves received from engine.")

    best = max(candidates, key=lambda c: c.score_cp)
    threshold = best.score_cp - cp_tolerance
    pool = [c for c in candidates if c.score_cp >= threshold]
    if not pool:
        pool = [best]
    return random.choice(pool).move


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Lichess-like weakened Stockfish levels")
    parser.add_argument("--fen", required=True, help='FEN string or literal "startpos"')
    parser.add_argument("--level", type=int, required=True, choices=range(1, 9))
    parser.add_argument("--stockfish", default="stockfish", help="Path/name of Stockfish binary")
    parser.add_argument("--seed", type=int, default=None, help="Optional RNG seed for reproducibility")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if args.seed is not None:
        random.seed(args.seed)

    level_cfg = LEVELS[args.level]
    engine = UCIEngine(binary=args.stockfish)
    try:
        candidates = engine.bestmove_multipv(
            fen=args.fen,
            depth=level_cfg["depth"],
            multipv=level_cfg["multipv"],
        )
        move = choose_weakened_move(candidates, cp_tolerance=level_cfg["cp_tolerance"])
        print(move)
    finally:
        engine.close()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"error: {exc}", file=sys.stderr)
        sys.exit(1)

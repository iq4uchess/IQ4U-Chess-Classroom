const { Chess } = require('chess.js');

function parseUci(uci) {
  if (typeof uci !== 'string') return null;
  const trimmed = uci.trim();
  if (!trimmed) return null;
  if (trimmed.length < 4) return null;
  const from = trimmed.slice(0, 2);
  const to = trimmed.slice(2, 4);
  const promotion = trimmed.length > 4 ? trimmed.slice(4) : undefined;
  return { from, to, promotion };
}

function toSan(fen, uci) {
  const chess = new Chess(fen);
  const parsed = parseUci(uci);
  if (!parsed) return null;
  const move = chess.move({
    from: parsed.from,
    to: parsed.to,
    promotion: parsed.promotion
  });
  return move?.san ?? null;
}

const cases = [
  ['lesson2', '8/8/8/5p2/6P1/8/8/8 w - - 0 1', ['g4f5']],
  ['lesson2', '8/8/8/p3p3/1P2P3/8/8/8 w - - 0 1', ['b4a5']],
  ['lesson2', '8/8/3p4/4P2p/8/p6P/P7/8 w - - 0 1', ['e5d6']],
  ['lesson2', '8/8/2pp4/2P5/3P1p2/8/5P2/8 w - - 0 1', ['c5d6']],
  ['lesson2', '8/8/8/2p1p1p1/p2P2P1/P7/8/8 w - - 0 1', ['d4c5', 'd4e5']],
  ['lesson2', '8/8/2pp4/2P5/p3p1p1/P6P/4P3/8 w - - 0 1', ['c5d6', 'h4g3']],
  ['lesson14', '5K2/3k4/8/1N3B2/8/8/8/8 b - - 0 1', ['d7d8', 'd7c6']],
  ['lesson14', '6q1/3k4/6KP/2r5/8/8/8/8 w - - 0 1', ['g6f6']],
  ['lesson14', '8/8/8/K5b1/8/8/6r1/2R4k b - - 0 1', ['h1h2', 'g5c1', 'g2g1']],
  ['lesson14', '4k3/8/8/8/1b6/8/8/3RR2K b - - 0 1', ['b4e7', 'b4e1', 'e8f7']],
  ['lesson14', '6k1/8/8/4r3/8/1R6/1B3Pb1/3RK3 w - - 0 1', ['e1e3', 'b2e5', 'e1d2']],
  ['lesson14', '2r2rk1/2q2p1p/6pQ/4P1N1/8/8/PPP5/2KR4 w - - 0 1', ['h6h7']],
  ['lesson14', '3q1rk1/5pbp/5Qp1/8/8/2B5/5PPP/6K1 w - - 0 1', ['f6g7']],
  ['lesson14', 'r2q1rk1/pp1p1p1p/5PpQ/8/4N3/8/PP3PPP/R5K1 w - - 0 1', ['h6g7']],
  ['lesson14', '6r1/7k/2p1pPp1/3p4/8/1R6/5PPP/5K2 w - - 0 1', ['b3h3']],
  ['lesson14', '1r4k1/1q3p2/5Bp1/8/8/8/PP6/1K5R w - - 0 1', ['h1h8']],
  ['lesson14', 'k7/2Q5/8/1p6/pK6/P7/8/8 w - - 0 1', ['b4a5', 'b4c5', 'c7e5', 'c7d7']],
  ['lesson22', 'r1bqkb1r/pppppppp/2n2n2/1B6/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', ['b1c3']],
  ['lesson22', 'rnbqkbnr/p3pp1p/2pp2p1/1p6/2BPP3/5N2/PPP2PPP/RNBQK2R w KQkq - 0 5', ['c4b3']],
  ['lesson22', 'r1bqk2r/pppp1ppp/2n2n2/2b1p1N1/2B1P3/2N5/PPPP1PPP/R1BQK2R b KQkq - 7 5', ['e8g8']],
  ['lesson22', 'r1bqkbnr/pppppppp/2n5/8/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 2', ['d2d4']],
  ['lesson28', 'r1bq1rk1/p2nppbp/1p3np1/1P1p4/P2PP3/2N2PP1/4N1BP/R1BQ1RK1 w - - 0 1', ['e4e5']],
  ['lesson28', 'r4rk1/1p5p/p3p1p1/3n1p2/8/1P2P1P1/P4PBP/2R1R1K1 w - - 0 1', ['g2d5']],
  ['lesson28', '2r2rk1/1pp2ppp/p1n5/3N4/8/1P2P2P/P4PP1/2R1R1K1 w - - 0 1', ['c1c6']],
  ['lesson28', '5rk1/p1p2ppp/2p2n2/8/8/1P2PN1P/P4PP1/R5K1 w - - 0 1', ['a1c1']],
  ['lesson45', '8/7k/7n/5P2/8/8/8/2K5 b - - 0 1', ['h6f5']],
  ['lesson45', '3k4/8/3K4/8/8/8/8/6Q1 w - - 0 1', ['g1g8']],
  ['lesson45', '6k1/prp2ppp/1r4q1/5b2/8/2N5/PP2QPPP/R4RK1 w - - 0 1', ['e2e8']],
  ['lesson45', '4k3/8/3K4/8/8/8/8/3R4/8 w - - 0 1', ['d2f2']],
  ['lesson45', '4r1k1/pp3p1p/1n1pb1pQ/2p3B1/1q2P3/3P3P/1PP2PP1/3R2K1 w - - 0 1', ['g5f6']],
  ['lesson45', 'r4rk1/4qp1p/p3b1pQ/1p4N1/8/8/PPP2PPP/1K1R3R w - - 0 1', ['h6h7']],
  ['lesson45', 'r4r2/pbp1k2p/4P1p1/1p1p4/3P3N/8/PP3PPP/2R2RK1 w - - 0 1', ['c1c7']],
  ['lesson45', '2r1k2r/p4ppp/2p1p1q1/6B1/4Q3/2P5/PP3b1P/2KR2R1 w k - 0 1', ['e4c6']],
  ['lesson45', '3qr1k1/pbr1bp1p/1pn1p1pB/8/2BP1QN1/2P3P1/P4P1P/2R1R1K1 w - - 0 1', ['f4f7']],
  ['lesson45', '4r1k1/1p3ppp/2bR4/8/6q1/3Q3P/P4PP1/R3rBK1 b - - 0 1', ['g4g2']],
  ['lesson45', '8/8/7k/4b2p/5p1K/7P/p2B4/8 w - - 0 1', ['d2f4']],
  ['lesson45', '8/8/4k3/8/5K2/4P3/8/8 w - - 0 1', ['f4e4']],
  ['lesson45', '8/8/8/8/5k1p/3K4/8/8 w - - 0 1', ['d3e2']],
  ['lesson45', '8/8/8/5n2/8/8/p2K4/k7 w - - 0 1', ['d2c2']],
  ['lesson45', '8/k1P1q3/8/8/6K1/4P3/8/8 w - - 0 1', ['c7c8n']],
  ['lesson45', 'rnbqkb1r/pp1ppppp/5n2/8/4P3/2N5/PP3PPP/R1BQKBNR w KQkq - 0 1', ['e4e5']],
  ['lesson51', 'r1bq1rk1/pp2nppp/2p5/3pPP2/1P1N4/2P1BQ2/P5PP/R4RK1 w - - 0 1', ['f5f6']],
  ['lesson51', 'r4rk1/2q2ppp/p4n2/1pb5/8/P2B4/1PPBQ1PP/R4R1K w - - 0 1', ['f1f6']],
  ['lesson51', 'r1r2bk1/2q2ppp/p1npp2P/1p6/4P1P1/1N2BP2/PPP4Q/2KR3R b - - 0 1', ['g7g6']],
  ['lesson51', 'r4rk1/pp4pp/2p5/3p4/8/2NP1qPb/PPP2P2/R2Q1RK1 w - - 0 1', ['d1f3']],
];

for (const [lesson, fen, moves] of cases) {
  const sanMoves = moves.map((uci) => toSan(fen, uci));
  console.log(lesson, JSON.stringify(sanMoves));
}

const makeSquareSelectionQuestion = (id, content, fen, correctSquares) => ({
  id,
  type: "square-selection",
  question: `${content} (square selection)`,
  fen,
  correctSquares
});

const makeMoveQuestion = (id, content, fen, correctMove) => ({
  id,
  type: "pgn",
  question: `${content} (move based)`,
  fen,
  correctMoves: [correctMove]
});

const makeMcqQuestion = (id, content, fen, options, correctAnswer) => ({
  id,
  type: "mcq",
  question: `${content} (mcq)`,
  fen,
  options,
  correctAnswer
});

const lesson5_thequeen = {
  meta: {
    id: "lesson-5",
    title: "THE QUEEN",
    level: "Beginner",
    order: 5
  },
  teaching: [
    {
      id: 1,
      title: "Queen Practice",
      content: "Work through these queen puzzles and answer each one with the best move or square.",
      fen: "8/8/8/8/4Q3/8/8/8 w - - 0 1"
    }
  ],
  assessment: [
    makeSquareSelectionQuestion("q1", "Threaten two pawns", "6Q1/8/1p6/8/8/8/4p3/8 w - - 0 1", ["e6"]),
    makeSquareSelectionQuestion("q2", "Threaten two pawns", "3Q4/8/7p/8/2p5/8/8/8 w - - 0 1", ["h4"]),
    makeSquareSelectionQuestion("q3", "Threaten three pawns", "8/8/p6p/4p3/6Q1/8/8/8 w - - 0 1", ["e6"]),
    makeSquareSelectionQuestion("q4", "Threaten three pawns", "1Q6/6p1/8/5p2/8/2p5/8/8 w - - 0 1", ["e5"]),
    makeSquareSelectionQuestion("q5", "Threaten two pawns. Give two answers", "8/2p5/6p1/8/8/8/8/7Q w - - 0 1", ["c6", "h7"]),
    makeSquareSelectionQuestion("q6", "Threaten two pawns. Give three answers", "8/8/6p1/8/1p6/8/8/3Q4 w - - 0 1", ["b1", "d6", "g4"]),
    makeSquareSelectionQuestion("q7", "Threaten two pieces safely", "8/4Q3/8/1r6/8/8/6b1/8 w - - 0 1", ["e2"]),
    makeSquareSelectionQuestion("q8", "Threaten two pieces safely", "3Q4/6r1/8/8/1b6/8/8/8 w - - 0 1", ["d4"]),
    makeSquareSelectionQuestion("q9", "Threaten two pieces safely", "5b2/8/8/Q7/8/7r/8/8 w - - 0 1", ["f5"]),
    makeSquareSelectionQuestion("q10", "Threaten two pieces safely", "5r2/8/8/8/8/8/6b1/Q7 w - - 0 1", ["g7"]),
    makeSquareSelectionQuestion("q11", "Threaten two pieces safely. Give two answers", "8/4b3/r7/8/8/8/6Q1/8 w - - 0 1", ["b7", "e2"]),
    makeSquareSelectionQuestion("q12", "Threaten two pieces safely. Give two answers", "3b4/7Q/8/1r6/8/8/8/8 w - - 0 1", ["d3", "d7"]),
    makeMoveQuestion("q13", "Capture a pawn safely", "5r2/3p4/8/5p2/8/3Q4/8/8 w - - 0 1", "Qxd7"),
    makeMoveQuestion("q14", "Capture a pawn safely", "8/2p5/8/2Q2p2/8/8/7b/8 w - - 0 1", "Qxf5"),
    makeMoveQuestion("q15", "Capture a pawn safely", "8/3p4/4b1p1/1p6/8/3Q4/8/6r1 w - - 0 1", "Qxb5"),
    makeMoveQuestion("q16", "Capture a pawn safely", "6r1/2Q4p/8/8/2p5/6p1/8/1b6 w - - 0 1", "Qxc4"),
    makeSquareSelectionQuestion("q17", "Capture a pawn safely. Give two answers", "5b2/6r1/p2p2p1/8/8/3Q3p/8/8 w - - 0 1", ["a6", "h3"]),
    makeSquareSelectionQuestion("q18", "Capture a pawn safely. Give two answers", "8/2p3p1/8/1p2Q3/5p2/8/8/5br1 w - - 0 1", ["c7", "f4"]),
    makeMoveQuestion("q19", "Defend the queen by blocking", "8/8/8/1b6/2r2Q2/8/3P4/8 w - - 0 1", "d4"),
    makeMoveQuestion("q20", "Defend the queen by blocking", "2r5/2b5/8/8/4PQ2/8/8/8 w - - 0 1", "e5"),
    makeMoveQuestion("q21", "Defend the queen by blocking", "2r2r2/8/8/8/8/5QP1/3B4/8 w - - 0 1", "Bf4"),
    makeMoveQuestion("q22", "Defend the queen by blocking", "r6r/8/8/5R2/Q7/8/8/8 w - - 0 1", "Ra5"),
    makeMoveQuestion("q23", "Defend the queen safely by blocking", "8/1br5/8/8/R7/4PQ2/8/8 w - - 0 1", "e4"),
    makeMoveQuestion("q24", "Defend the queen safely by blocking", "2r3r1/8/8/8/7P/3B4/3B2Q1/8 w - - 0 1", "Bg5"),
    makeMcqQuestion("q25", "Is this capture a) good b) equal c) bad?", "8/8/P3p3/3q4/7P/3R4/8/8 w - - 0 1", ["Good", "Equal", "Bad"], "Good"),
    makeMcqQuestion("q26", "Is this capture a) good b) equal c) bad?", "8/8/4q3/5b2/8/PB6/R7/8 w - - 0 1", ["Good", "Equal", "Bad"], "Good"),
    makeMcqQuestion("q27", "Is this capture a) good b) equal c) bad?", "8/8/8/3q4/8/8/Q7/1B5b w - - 0 1", ["Good", "Equal", "Bad"], "Equal"),
    makeMcqQuestion("q28", "Is this capture a) good b) equal c) bad?", "8/p2r4/8/3r4/8/5Q2/P5B1/8 w - - 0 1", ["Good", "Equal", "Bad"], "Good"),
    makeMcqQuestion("q29", "Is this capture a) good b) equal c) bad?", "6b1/p7/1b6/3r4/8/5Q2/P5B1/8 w - - 0 1", ["Good", "Equal", "Bad"], "Bad"),
    makeMcqQuestion("q30", "Is this capture a) good b) equal c) bad?", "3r4/p7/1b6/3b4/8/5Q2/P5B1/8 w - - 0 1", ["Good", "Equal", "Bad"], "Bad"),
    makeMcqQuestion("q31", "Is this move safe? Yes/No.", "b1r5/4R3/8/8/8/8/1Q6/6r1 w - - 0 1", ["Yes", "No"], "No"),
    makeMcqQuestion("q32", "Is this move safe? Yes/No.", "8/6q1/2P5/8/8/3Q4/8/8 w - - 0 1", ["Yes", "No"], "Yes"),
    makeMcqQuestion("q33", "Is this move safe? Yes/No.", "8/8/5q2/2P5/8/3R4/8/8 w - - 0 1", ["Yes", "No"], "Yes"),
    makeMcqQuestion("q34", "Is this move safe? Yes/No.", "8/6b1/6r1/2P5/8/3Q4/8/8 w - - 0 1", ["Yes", "No"], "No"),
    makeMcqQuestion("q35", "Is this move safe? Yes/No.", "8/5b2/5r2/8/8/6B1/7Q/8 w - - 0 1", ["Yes", "No"], "Yes"),
    makeMoveQuestion("q36", "Move the queen to a safe square", "8/8/8/3b4/P7/8/3PP3/3Q3r w - - 0 1", "Qc2"),
    makeMoveQuestion("q37", "Move the queen to a safe square", "8/p3p3/1b1p1p2/6p1/2PQ4/2PP4/6b1/8 w - - 0 1", "Qg4"),
    makeMoveQuestion("q38", "Move the queen to a safe square", "8/p5p1/1p3p2/1p1P4/r2QP3/7r/3P1P2/8 w - - 0 1", "Qb2"),
    makeMoveQuestion("q39", "Move the queen to a safe square", "8/6p1/5p1p/1p6/r6Q/6PP/8/8 w - - 0 1", "Qh5"),
    makeMoveQuestion("q41", "Move the queen to a safe square", "4Q2r/4p3/4bb2/1P5P/8/8/8/6r1 w - - 0 1", "Qc6"),
    makeMoveQuestion("q42", "Pin the black bishop to the queen", "8/4q3/4b3/8/8/8/2R5/8 w - - 0 1", "Re2"),
    makeMoveQuestion("q43", "Pin the black rook to the queen", "8/1q6/2r5/8/8/8/4B3/8 w - - 0 1", "Bf3"),
    makeMoveQuestion("q44", "Skewer the black queen and rook", "8/6r1/5q2/8/8/2P1B3/2Q5/8 w - - 0 1", "Bd4"),
    makeMoveQuestion("q45", "Capture a pawn safely", "8/2q5/8/2b5/3p4/8/2Q2B1P/8 w - - 0 1", "Bxd4"),
    makeMoveQuestion("q46", "Threaten a pinned piece", "8/4q3/4b3/8/5P2/8/4R3/4Q3 w - - 0 1", "f5"),
    makeMoveQuestion("q47", "Threaten a pinned piece", "8/3p1q2/8/3r4/8/1Q2P3/4R3/8 w - - 0 1", "e4")
  ]
};

export default lesson5_thequeen;

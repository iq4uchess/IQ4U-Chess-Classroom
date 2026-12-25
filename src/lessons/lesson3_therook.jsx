const arrows = (...pairs) =>
  pairs.map(([orig, dest, brush = "blue"]) => ({
    orig,
    dest,
    brush
  }));

const emptyBoard = "8/8/8/8/8/8/8/8 w - - 0 1";

const page47 = [
  {
    id: 7,
    title: "Page 47 - Q1",
    content: "Q1. Threaten a pawn.",
    answerType: "square_selection",
    fen: "8/2p5/8/8/5P2/5R2/8/8 w - - 0 1"
  },
  {
    id: 8,
    title: "Page 47 - Q2",
    content: "Q2. Threaten a pawn.",
    answerType: "square_selection",
    fen: "8/4p3/8/8/8/8/1R2P3/8 w - - 0 1"
  },
  {
    id: 9,
    title: "Page 47 - Q3",
    content: "Q3. Threaten a pawn.",
    answerType: "square_selection",
    fen: "8/6R1/8/8/6P1/1p6/8/8 w - - 0 1"
  },
  {
    id: 10,
    title: "Page 47 - Q4",
    content: "Q4. Threaten a pawn.",
    answerType: "square_selection",
    fen: "8/R7/P6p/8/8/8/8/8 w - - 0 1"
  },
  {
    id: 11,
    title: "Page 47 - Q5",
    content: "Q5. Threaten a pawn. Give two answers.",
    answerType: "square_selection",
    fen: "8/8/4p3/8/8/8/5R2/8 w - - 0 1"
  },
  {
    id: 12,
    title: "Page 47 - Q6",
    content: "Q6. Threaten a pawn. Give two answers.",
    answerType: "square_selection",
    fen: "8/8/8/8/7R/p7/8/8 w - - 0 1"
  }
];

const page48 = [
  {
    id: 13,
    title: "Page 48 - Q1",
    content: "Q1. Threaten two pawns.",
    answerType: "square_selection",
    fen: "8/8/1p4p1/8/8/8/8/2R5 w - - 0 1"
  },
  {
    id: 14,
    title: "Page 48 - Q2",
    content: "Q2. Threaten two pawns.",
    answerType: "square_selection",
    fen: "8/7p/8/2R5/7p/8/8/8 w - - 0 1"
  },
  {
    id: 15,
    title: "Page 48 - Q3",
    content: "Q3. Threaten two pawns.",
    answerType: "square_selection",
    fen: "8/p1p5/8/8/8/4R3/8/8 w - - 0 1"
  },
  {
    id: 16,
    title: "Page 48 - Q4",
    content: "Q4. Threaten two rooks.",
    answerType: "square_selection",
    fen: "8/8/8/4r1r1/8/8/5P2/8 w - - 0 1"
  },
  {
    id: 17,
    title: "Page 48 - Q5",
    content: "Q5. Threaten two rooks.",
    answerType: "square_selection",
    fen: "8/r1r5/8/1P6/8/8/8/8 w - - 0 1"
  },
  {
    id: 18,
    title: "Page 48 - Q6",
    content: "Q6. Threaten three pawns.",
    answerType: "square_selection",
    fen: "8/8/8/1pp4p/8/8/8/6R1 w - - 0 1"
  }
];

const page49 = [
  {
    id: 19,
    title: "Page 49 - Q1",
    content: "Q1. Use a rook to defend a pawn.",
    answerType: "square_selection",
    fen: "8/4r3/8/8/8/4P3/P7/R7 w - - 0 1"
  },
  {
    id: 20,
    title: "Page 49 - Q2",
    content: "Q2. Use a rook to defend a pawn.",
    answerType: "square_selection",
    fen: "8/1r6/8/8/1P6/8/4P1R1/8 w - - 0 1"
  },
  {
    id: 21,
    title: "Page 49 - Q3",
    content: "Q3. Use a rook to defend a pawn.",
    answerType: "square_selection",
    fen: "1R6/8/8/8/1P1P2r1/8/8/8 w - - 0 1"
  },
  {
    id: 22,
    title: "Page 49 - Q4",
    content: "Q4. Use a rook to defend a pawn.",
    answerType: "square_selection",
    fen: "8/R7/8/8/3P4/3P4/8/3r4 w - - 0 1"
  },
  {
    id: 23,
    title: "Page 49 - Q5",
    content: "Q5. Use a rook to defend a pawn. Give two answers.",
    answerType: "square_selection",
    fen: "5r2/8/8/5P2/8/8/2R5/8 w - - 0 1"
  },
  {
    id: 24,
    title: "Page 49 - Q6",
    content: "Q6. Use a rook to defend a pawn. Give two answers.",
    answerType: "square_selection",
    fen: "8/R7/8/8/8/8/1P5r/8 w - - 0 1"
  }
];

const page50 = [
  {
    id: 25,
    title: "Page 50 - Q1",
    content: "Q1. Use a pawn to defend a pawn.",
    answerType: "move_based",
    fen: "8/4r3/8/8/4P3/8/3P4/8 w - - 0 1"
  },
  {
    id: 26,
    title: "Page 50 - Q2",
    content: "Q2. Use a pawn to defend a pawn.",
    answerType: "move_based",
    fen: "8/8/8/1P1r4/8/P7/8/8 w - - 0 1"
  },
  {
    id: 27,
    title: "Page 50 - Q3",
    content: "Q3. Use a pawn to defend a pawn.",
    answerType: "move_based",
    fen: "8/8/2r5/2P5/8/8/1P6/8 w - - 0 1"
  },
  {
    id: 28,
    title: "Page 50 - Q4",
    content: "Q4. Use a pawn to defend a pawn.",
    answerType: "move_based",
    fen: "8/8/8/5r1P/8/8/6P1/8 w - - 0 1"
  },
  {
    id: 29,
    title: "Page 50 - Q5",
    content: "Q5. Use a pawn to defend a pawn. Give two answers.",
    answerType: "move_based",
    fen: "8/8/8/8/1P5r/8/P1P5/8 w - - 0 1"
  },
  {
    id: 30,
    title: "Page 50 - Q6",
    content: "Q6. Use a pawn to defend a pawn. Give two answers.",
    answerType: "move_based",
    fen: "4r3/8/8/4P3/8/5P2/3P4/8 w - - 0 1"
  }
];

const page53 = [
  {
    id: 33,
    title: "Page 53 - Q1",
    content: "Q1. Capture a pawn safely.",
    answerType: "square_selection",
    fen: "8/5p2/4p3/8/8/1p2R3/8/8 w - - 0 1"
  },
  {
    id: 34,
    title: "Page 53 - Q2",
    content: "Q2. Capture a pawn safely.",
    answerType: "square_selection",
    fen: "8/p7/1p3R2/5p2/8/8/8/8 w - - 0 1"
  },
  {
    id: 35,
    title: "Page 53 - Q3",
    content: "Q3. Capture a pawn safely.",
    answerType: "square_selection",
    fen: "5r2/2p5/8/8/2R2p2/8/8/8 w - - 0 1"
  },
  {
    id: 36,
    title: "Page 53 - Q4",
    content: "Q4. Capture a pawn safely.",
    answerType: "square_selection",
    fen: "8/8/2pR2p1/8/8/8/8/2r5 w - - 0 1"
  },
  {
    id: 37,
    title: "Page 53 - Q5",
    content: "Q5. Capture a pawn safely. Give two answers.",
    answerType: "square_selection",
    fen: "8/8/1p3R1p/8/8/5p2/1r6/8 w - - 0 1"
  },
  {
    id: 38,
    title: "Page 53 - Q6",
    content: "Q6. Capture a pawn safely. Give two answers.",
    answerType: "square_selection",
    fen: "8/3p3r/7p/2pR2p1/8/3p4/8/8 w - - 0 1"
  }
];

const page54 = [
  {
    id: 40,
    title: "Page 54 - Q1",
    content: "Q1. Is this capture good, equal or bad?",
    answerType: "mcq",
    fen: "8/8/4p3/3r4/8/8/6P1/3R4 w - - 0 1",
    shapes: arrows(["d1", "d5"])
  },
  {
    id: 41,
    title: "Page 54 - Q2",
    content: "Q2. Is this capture good, equal or bad?",
    answerType: "mcq",
    fen: "3r4/8/8/3p4/8/8/6P1/3R4 w - - 0 1",
    shapes: arrows(["d1", "d5"])
  },
  {
    id: 42,
    title: "Page 54 - Q3",
    content: "Q3. Is this capture good, equal or bad?",
    answerType: "mcq",
    fen: "8/8/4p3/3r4/2P5/8/8/7R w - - 0 1",
    shapes: arrows(["c4", "d5"])
  },
  {
    id: 43,
    title: "Page 54 - Q4",
    content: "Q4. Is this capture good, equal or bad?",
    answerType: "mcq",
    fen: "3r4/8/8/3p4/4P3/8/8/7R w - - 0 1",
    shapes: arrows(["e4", "d5"])
  },
  {
    id: 44,
    title: "Page 54 - Q5",
    content: "Q5. Is this capture good, equal or bad?",
    answerType: "mcq",
    fen: "r7/8/2p5/3p4/4P3/8/8/3R4 w - - 0 1",
    shapes: arrows(["e4", "d5"])
  },
  {
    id: 45,
    title: "Page 54 - Q6",
    content: "Q6. Is this capture good, equal or bad?",
    answerType: "mcq",
    fen: "r7/8/2p5/3p4/4P3/8/8/3R4 w - - 0 1",
    shapes: arrows(["d1", "d5"])
  }
];

const page55 = [
  {
    id: 47,
    title: "Page 55 - Q1",
    content: "Q1. Is this move safe?",
    answerType: "yes_no",
    fen: "1R6/8/8/8/7r/8/2P5/8 w - - 0 1",
    shapes: arrows(["c2", "c4"])
  },
  {
    id: 48,
    title: "Page 55 - Q2",
    content: "Q2. Is this move safe?",
    answerType: "yes_no",
    fen: "2R5/8/8/8/7r/8/2P5/8 w - - 0 1",
    shapes: arrows(["c2", "c4"])
  },
  {
    id: 49,
    title: "Page 55 - Q3",
    content: "Q3. Is this move safe?",
    answerType: "yes_no",
    fen: "8/6p1/1R6/8/8/8/8/4r3 w - - 0 1",
    shapes: arrows(["b6", "e6"])
  },
  {
    id: 50,
    title: "Page 55 - Q4",
    content: "Q4. Is this move safe?",
    answerType: "yes_no",
    fen: "8/6p1/1R6/6P1/8/8/8/4r3 w - - 0 1",
    shapes: arrows(["b6", "f6"])
  },
  {
    id: 51,
    title: "Page 55 - Q5",
    content: "Q5. Is this move safe?",
    answerType: "yes_no",
    fen: "4R3/8/8/r4p2/8/8/4P3/8 w - - 0 1",
    shapes: arrows(["e2", "e4"])
  },
  {
    id: 52,
    title: "Page 55 - Q6",
    content: "Q6. Is this move safe?",
    answerType: "yes_no",
    fen: "4R3/8/8/5p2/r7/8/4P3/8 w - - 0 1",
    shapes: arrows(["e2", "e4"])
  }
];

const page56 = [
  {
    id: 54,
    title: "Page 56 - Q1",
    content: "Q1. Capture the Flag: choose a move",
    answerType: "mcq",
    fen: "4R3/2p5/8/8/8/8/2p5/8 w - - 0 1",
    shapes: arrows(["e8", "e2"], ["e8", "e1"])
  },
  {
    id: 55,
    title: "Page 56 - Q2",
    content: "Q2. Capture the Flag: choose a move",
    answerType: "mcq",
    fen: "1R6/8/8/8/8/8/6p1/8 w - - 0 1",
    shapes: arrows(["b8", "b2"], ["b8", "g8"])
  },
  {
    id: 56,
    title: "Page 56 - Q3",
    content: "Q3. Capture the Flag: choose a move",
    answerType: "mcq",
    fen: "8/3P4/2P5/8/8/3r4/8/8 w - - 0 1",
    shapes: arrows(["c6", "c7"], ["d7", "d8"])
  },
  {
    id: 57,
    title: "Page 56 - Q4",
    content: "Q4. Capture the Flag: choose a move",
    answerType: "mcq",
    fen: "8/P6P/8/8/8/8/8/7r w - - 0 1",
    shapes: arrows(["a7", "a8"], ["h7", "h8"])
  },
  {
    id: 58,
    title: "Page 56 - Q5",
    content: "Q5. Capture the Flag: choose a move",
    answerType: "mcq",
    fen: "8/4Rp2/8/8/8/8/6p1/8 w - - 0 1",
    shapes: arrows(["e7", "e1"], ["e7", "f7"])
  },
  {
    id: 59,
    title: "Page 56 - Q6",
    content: "Q6. Capture the Flag: choose a move",
    answerType: "mcq",
    fen: "8/4P3/8/3P4/8/8/8/4r3 w - - 0 1",
    shapes: arrows(["d5", "d6"], ["e7", "e8"])
  }
];

const rookAssessmentAnswers = [
  [
    { answer: "c3" },
    { answer: "b7" },
    { answer: "b7" },
    { answer: "h7" },
    { answer: ["e2", "f6"] },
    { answer: ["a4", "h3"] }
  ],
  [
    { answer: "c6" },
    { answer: "h5" },
    { answer: "e7" },
    { answer: "f4" },
    { answer: "b6" },
    { answer: "g5" }
  ],
  [
    { answer: "e1" },
    { answer: "g4" },
    { answer: "d8" },
    { answer: "a3" },
    { answer: ["c5", "f2"] },
    { answer: ["a2", "b7"] }
  ],
  [
    { answer: "d2d3" },
    { answer: "a3a4" },
    { answer: "b2b4" },
    { answer: "g2g4" },
    { answer: ["a2a3", "c2c3"] },
    { answer: ["d2d4", "f3f4"] }
  ],
  [
    { answer: "b3" },
    { answer: "f5" },
    { answer: "c7" },
    { answer: "g6" },
    { answer: ["f3", "h6"] },
    { answer: ["c5", "d3"] }
  ],
  [
    { answer: "equal", options: ["Good", "Equal", "Bad"] },
    { answer: "bad", options: ["Good", "Equal", "Bad"] },
    { answer: "good", options: ["Good", "Equal", "Bad"] },
    { answer: "equal", options: ["Good", "Equal", "Bad"] },
    { answer: "good", options: ["Good", "Equal", "Bad"] },
    { answer: "bad", options: ["Good", "Equal", "Bad"] }
  ],
  [
    { answer: "No", options: ["Yes", "No"] },
    { answer: "Yes", options: ["Yes", "No"] },
    { answer: "No", options: ["Yes", "No"] },
    { answer: "No", options: ["Yes", "No"] },
    { answer: "Yes", options: ["Yes", "No"] },
    { answer: "No", options: ["Yes", "No"] }
  ],
  [
    { answer: "Re8-e1", options: ["Re8-e2", "Re8-e1"] },
    { answer: "Rb8-g8", options: ["Rb8-b2", "Rb8-g8"] },
    { answer: "c6-c7", options: ["c6-c7", "d7-d8Q"] },
    { answer: "a7-a8Q", options: ["a7-a8Q", "h7-h8Q"] },
    { answer: "Re7-e1", options: ["Re7-e1", "Re7xf7"] },
    { answer: "d5-d6", options: ["d5-d6", "e7-e8Q"] }
  ]
];

const rookAssessmentGroups = [page47, page48, page49, page50, page53, page54, page55, page56];

const getRookAssessmentOptions = (answer) => {
  const normalized = String(answer).trim().toLowerCase();
  if (["good", "equal", "bad"].includes(normalized)) {
    return ["Good", "Equal", "Bad"];
  }
  if (["yes", "no"].includes(normalized)) {
    return ["Yes", "No"];
  }

  return [answer, "Try another route", "Not enough information", "Ignore the position"];
};

const toArray = (value) => {
  if (Array.isArray(value)) return value;
  if (value == null || value === "") return [];
  return [value];
};

const matchOptionCase = (answer, options) => {
  const target = String(answer).trim().toLowerCase();
  const hit = (options || []).find(
    (opt) => String(opt).trim().toLowerCase() === target
  );
  return hit || answer;
};

const buildRookAssessmentQuestion = (page, entry, index) => {
  const base = {
    id: `q${index + 1}`,
    answerType: page.answerType,
    question: page.content,
    fen: page.fen
  };

  if (page.answerType === "square_selection") {
    return {
      ...base,
      type: "square-selection",
      correctSquares: toArray(entry.answer)
    };
  }

  if (page.answerType === "move_based") {
    return {
      ...base,
      type: "pgn",
      correctMoves: toArray(entry.answer)
    };
  }

  const options = entry.options || getRookAssessmentOptions(entry.answer);

  return {
    ...base,
    type: "mcq",
    options,
    correctAnswer: matchOptionCase(entry.answer, options)
  };
};

const lesson3 = {
  meta: {
    id: "lesson-3",
    title: "THE ROOK",
    level: "Beginner",
    order: 3
  },
  teaching: [
    {
      id: 1,
      title: "How the Rook Moves",
      content: "The rook moves in straight lines: horizontally or vertically any number of squares.",
      fen: "8/8/8/8/8/8/8/4R3 w - - 0 1",
      shapes: arrows(["e4", "e8"], ["e4", "h4"], ["e4", "e1"], ["e4", "a4"])
    },
    {
      id: 2,
      title: "Rook Safety",
      content: "A rook is powerful, but it must stay safe. Always check whether the opponent can capture it before you place it in danger.",
      fen: emptyBoard
    }
  ],
  assessment: rookAssessmentGroups.flatMap((pages, groupIndex) =>
    pages.map((page, pageIndex) =>
      buildRookAssessmentQuestion(page, rookAssessmentAnswers[groupIndex][pageIndex], groupIndex * 6 + pageIndex)
    )
  )
};

export default lesson3;
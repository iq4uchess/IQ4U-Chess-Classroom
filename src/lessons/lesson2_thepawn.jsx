const arrows = (...pairs) =>
  pairs.map(([orig, dest, brush = "blue"]) => ({
    orig,
    dest,
    brush
  }));

const emptyBoard = "8/8/8/8/8/8/8/8 w - - 0 1";

const page9 = [
  {
    id: 4,
    title: "Page 9 - Q1",
    content: "Q1. Move a pawn one square.",
    fen: "8/8/8/8/8/4P3/8/8 w - - 0 1"
  },
  {
    id: 5,
    title: "Page 9 - Q2",
    content: "Q2. Move a pawn one square.",
    fen: "8/8/5p2/5P2/8/1P6/8/8 w - - 0 1"
  },
  {
    id: 6,
    title: "Page 9 - Q3",
    content: "Q3. Move a pawn one square.",
    fen: "8/8/1P6/4p3/4Pp2/5P2/8/8 w - - 0 1"
  },
  {
    id: 7,
    title: "Page 9 - Q4",
    content: "Q4. Move a pawn one square.",
    fen: "8/8/2p5/2P5/p6P/P3p3/4P3/8 w - - 0 1"
  },
  {
    id: 8,
    title: "Page 9 - Q5",
    content: "Q5. Move a pawn one square. Give two answers.",
    fen: "8/8/5p2/p4P2/P1P5/6P1/8/8 w - - 0 1"
  },
  {
    id: 9,
    title: "Page 9 - Q6",
    content: "Q6. Move a pawn one square. Give two answers.",
    fen: "8/8/8/1p2p2P/pP1pP3/3P4/P7/8 w - - 0 1"
  }
];

const page10 = [
  {
    id: 10,
    title: "Page 10 - Q1",
    content: "Q1. Move a pawn two squares.",
    fen: "8/8/8/8/8/8/2P5/8 w - - 0 1"
  },
  {
    id: 11,
    title: "Page 10 - Q2",
    content: "Q2. Move a pawn two squares.",
    fen: "8/8/8/8/8/3P4/7P/8 w - - 0 1"
  },
  {
    id: 12,
    title: "Page 10 - Q3",
    content: "Q3. Move a pawn two squares.",
    fen: "8/8/8/2P5/4p3/7P/1P2P3/8 w - - 0 1"
  },
  {
    id: 13,
    title: "Page 10 - Q4",
    content: "Q4. Move a pawn two squares.",
    fen: "8/8/pp6/8/8/1P2P1pP/P5P1/8 w - - 0 1"
  },
  {
    id: 14,
    title: "Page 10 - Q5",
    content: "Q5. Move a pawn two squares. Give two answers.",
    fen: "8/8/8/8/1p6/7p/1P1PP2P/8 w - - 0 1"
  },
  {
    id: 15,
    title: "Page 10 - Q6",
    content: "Q6. Move a pawn two squares. Give two answers.",
    fen: "8/8/8/8/1P3p2/3P4/P4P1P/8 w - - 0 1"
  }
];

const page11 = [
  {
    id: 16,
    title: "Page 11 - Q1",
    content: "Q1. Capture a pawn.",
    fen: "8/8/8/5p2/6P1/8/8/8 w - - 0 1"
  },
  {
    id: 17,
    title: "Page 11 - Q2",
    content: "Q2. Capture a pawn.",
    fen: "8/8/8/p3p3/1P2P3/8/8/8 w - - 0 1"
  },
  {
    id: 18,
    title: "Page 11 - Q3",
    content: "Q3. Capture a pawn.",
    fen: "8/8/3p4/4P2p/8/p6P/P7/8 w - - 0 1"
  },
  {
    id: 19,
    title: "Page 11 - Q4",
    content: "Q4. Capture a pawn.",
    fen: "8/8/2pp4/2P5/3P1p2/8/5P2/8 w - - 0 1"
  },
  {
    id: 20,
    title: "Page 11 - Q5",
    content: "Q5. Capture a pawn. Give two answers.",
    fen: "8/8/8/2p1p1p1/p2P2P1/P7/8/8 w - - 0 1"
  },
  {
    id: 21,
    title: "Page 11 - Q6",
    content: "Q6. Capture a pawn. Give two answers.",
    fen: "8/8/2pp4/2P5/p3p1p1/P6P/4P3/8 w - - 0 1"
  }
];

const page15 = [
  {
    id: 26,
    title: "Page 15 - Q1",
    content: "Q1. Offer a pawn exchange.",
    fen: "8/8/8/4p3/8/3PP3/8/8 w - - 0 1"
  },
  {
    id: 27,
    title: "Page 15 - Q2",
    content: "Q2. Offer a pawn exchange.",
    fen: "8/8/1p2p3/8/PP2P3/8/8/8 w - - 0 1"
  },
  {
    id: 28,
    title: "Page 15 - Q3",
    content: "Q3. Offer a pawn exchange.",
    fen: "8/1p6/4p3/P2p4/3P4/4PP2/8/8 w - - 0 1"
  },
  {
    id: 29,
    title: "Page 15 - Q4",
    content: "Q4. Offer a pawn exchange.",
    fen: "8/p7/3p3p/P7/2p1PP2/8/2P5/8 w - - 0 1"
  },
  {
    id: 30,
    title: "Page 15 - Q5",
    content: "Q5. Offer a pawn exchange. Give two answers.",
    fen: "8/8/6p1/6P1/3p4/8/2PPP3/8 w - - 0 1"
  },
  {
    id: 31,
    title: "Page 15 - Q6",
    content: "Q6. Offer a pawn exchange. Give two answers.",
    fen: "8/8/2p1p3/4P1p1/1PP5/5PP1/8/8 w - - 0 1"
  }
];

const page16 = [
  {
    id: 33,
    title: "Page 16 - Q1",
    content: "Q1. Is the move c3-c4 safe? Yes/No.",
    fen: "8/7p/8/3p4/3P4/2P5/6P1/8 w - - 0 1",
    shapes: arrows(["c3", "c4"])
  },
  {
    id: 34,
    title: "Page 16 - Q2",
    content: "Q2. Is the move c3-c4 safe? Yes/No.",
    fen: "8/7p/8/3p4/3P4/1PP5/6P1/8 w - - 0 1",
    shapes: arrows(["c3", "c4"])
  },
  {
    id: 35,
    title: "Page 16 - Q3",
    content: "Q3. Is the move b2-b4 safe? Yes/No.",
    fen: "8/8/8/2p3p1/5pP1/5P2/1P6/8 w - - 0 1",
    shapes: arrows(["b2", "b4"])
  },
  {
    id: 36,
    title: "Page 16 - Q4",
    content: "Q4. Is the move d4-d5 safe? Yes/No.",
    fen: "8/8/1p2p3/6p1/3P2Pp/P6P/8/8 w - - 0 1",
    shapes: arrows(["d4", "d5"])
  },
  {
    id: 37,
    title: "Page 16 - Q5",
    content: "Q5. Is the move c4-c5 safe? Yes/No.",
    fen: "8/1p6/3p4/8/1PP2p2/8/6P1/8 w - - 0 1",
    shapes: arrows(["c4", "c5"])
  },
  {
    id: 38,
    title: "Page 16 - Q6",
    content: "Q6. Is the move g5-g6 safe? Yes/No.",
    fen: "8/5ppp/8/5PPP/8/8/8/8 w - - 0 1",
    shapes: arrows(["g5", "g6"])
  }
];

const page17 = [
  {
    id: 40,
    title: "Page 17 - Q1",
    content: "Q1. Write the move e3-e4 in notation.",
    fen: "8/8/8/8/8/4P3/8/8 w - - 0 1",
    shapes: arrows(["e3", "e4"])
  },
  {
    id: 41,
    title: "Page 17 - Q2",
    content: "Q2. Write the move b2-b4 in notation.",
    fen: "8/8/8/8/8/8/1P6/8 w - - 0 1",
    shapes: arrows(["b2", "b4"])
  },
  {
    id: 42,
    title: "Page 17 - Q3",
    content: "Q3. Write the move c3-c4 in notation.",
    fen: "8/8/2p2p2/8/5P2/2P5/8/8 w - - 0 1",
    shapes: arrows(["c3", "c4"])
  },
  {
    id: 43,
    title: "Page 17 - Q4",
    content: "Q4. Write the move h4xg5 in notation.",
    fen: "8/8/8/6p1/7P/8/8/8 w - - 0 1",
    shapes: arrows(["h4", "g5"])
  },
  {
    id: 44,
    title: "Page 17 - Q5",
    content: "Q5. Write the move c5xd6 in notation.",
    fen: "8/8/3p4/2PP4/8/8/8/8 w - - 0 1",
    shapes: arrows(["c5", "d6"])
  },
  {
    id: 45,
    title: "Page 17 - Q6",
    content: "Q6. Write the move d7-d8 (promotion) in notation.",
    fen: "8/3P4/8/8/8/8/6p1/8 w - - 0 1",
    shapes: arrows(["d7", "d8"])
  }
];

const page18 = [
  {
    id: 47,
    title: "Page 18 - Q1",
    content: "Q1. Capture the Flag: choose a move. a) e2-e3 b) e2-e4",
    fen: "8/8/8/4p3/8/8/4P3/8 w - - 0 1",
    shapes: arrows(["e2", "e3"], ["e2", "e4"])
  },
  {
    id: 48,
    title: "Page 18 - Q2",
    content: "Q2. Capture the Flag: choose a move. a) e2-e3 b) e2-e4",
    fen: "8/8/8/3p4/8/8/4P3/8 w - - 0 1",
    shapes: arrows(["e2", "e3"], ["e2", "e4"])
  },
  {
    id: 49,
    title: "Page 18 - Q3",
    content: "Q3. Capture the Flag: choose a move. a) d4-d5 b) d4xe5",
    fen: "8/8/3p4/4p3/3PP3/8/8/8 w - - 0 1",
    shapes: arrows(["d4", "d5"], ["d4", "e5"])
  },
  {
    id: 50,
    title: "Page 18 - Q4",
    content: "Q4. Capture the Flag: choose a move. a) d4-d5 b) d4xe5",
    fen: "8/8/p2p4/4p3/P2PP3/8/8/8 w - - 0 1",
    shapes: arrows(["d4", "d5"], ["d4", "e5"])
  },
  {
    id: 51,
    title: "Page 18 - Q5",
    content: "Q5. Capture the Flag: choose a move. a) f5xe6 b) f5xg6",
    fen: "8/7p/4ppp1/5P2/8/8/8/8 w - - 0 1",
    shapes: arrows(["f5", "e6"], ["f5", "g6"])
  },
  {
    id: 52,
    title: "Page 18 - Q6",
    content: "Q6. Capture the Flag: choose a move. a) b4-b5 b) d5-d6",
    fen: "8/2p5/2P5/3P4/1P5p/8/8/8 w - - 0 1",
    shapes: arrows(["b4", "b5"], ["d5", "d6"])
  }
];

const lesson2_thepawn = {
  meta: {
    id: "lesson-2",
    title: "THE PAWN",
    level: "Beginner",
    order: 2
  },

  teaching: [
    {
      id: 1,
      title: "1. The Pawn Moves Forward",
      content:
        "1. A pawn moves one square forward. 2. On its first move from its starting square, it may move one or two squares forward. 3. A pawn cannot move backward.",
      fen: "8/8/8/8/8/8/4P3/8 w - - 0 1"
    },
    {
      id: 2,
      title: "2. The Pawn Captures Differently",
      content:
        "1. A pawn does not capture the same way it moves. 2. It captures one square diagonally forward. 3. It does not jump over pieces like in draughts.",
      fen: "8/8/8/4p3/3P4/8/8/8 w - - 0 1"
    },
    {
      id: 3,
      title: "3. Example Pawn Positions",
      content:
        "1. In this position, the white pawn on e2 can move to e3 or e4. 2. The black pawn on d6 can only move to d5. 3. The pawns on g4 and g5 are stuck and cannot move.",
      fen: "8/8/3p4/p5p1/1P4P1/4P3/4P3/8 w - - 0 1",
      shapes: arrows(["e2", "e3"], ["e2", "e4"], ["d6", "d5"])
    },
    {
      id: 4,
      title: "4. Practice the Pawn",
      content:
        "1. Learn to move pawns with purpose. 2. Check whether a pawn is safe before moving it. 3. A pawn can become a strong passed pawn when it reaches the far side of the board.",
      fen: "8/8/8/3p4/3P4/8/8/8 w - - 0 1"
    }
  ],

  assessment: [
    {
      id: "q1",
      type: "square-selection",
      question: "1. Move a pawn one square. Select the correct square.",
      fen: "8/8/8/8/8/4P3/8/8 w - - 0 1",
      correctSquares: ["e5"]
    },
    {
      id: "q2",
      type: "square-selection",
      question: "2. Move a pawn one square. Select the correct square.",
      fen: "8/8/5p2/5P2/8/1P6/8/8 w - - 0 1",
      correctSquares: ["b4"]
    },
    {
      id: "q3",
      type: "square-selection",
      question: "3. Move a pawn one square. Select the correct square.",
      fen: "8/8/1P6/4p3/4Pp2/5P2/8/8 w - - 0 1",
      correctSquares: ["b7"]
    },
    {
      id: "q4",
      type: "square-selection",
      question: "4. Move a pawn one square. Select the correct square.",
      fen: "8/8/2p5/2P5/p6P/P3p3/4P3/8 w - - 0 1",
      correctSquares: ["h5"]
    },
    {
      id: "q5",
      type: "square-selection",
      question: "5. Move a pawn one square. Select both correct squares.",
      fen: "8/8/2p5/2P5/p6P/P3p3/4P3/8 w - - 0 1",
      correctSquares: ["c5", "g4"]
    },
    {
      id: "q6",
      type: "square-selection",
      question: "6. Move a pawn one square. Select both correct squares.",
      fen: "8/8/8/1p2p2P/pP1pP3/3P4/P7/8 w - - 0 1",
      correctSquares: ["a3", "h6"]
    },
    {
      id: "q7",
      type: "square-selection",
      question: "7. Move a pawn two squares. Select the correct square.",
      fen: "8/8/8/8/8/8/2P5/8 w - - 0 1",
      correctSquares: ["c4"]
    },
    {
      id: "q8",
      type: "square-selection",
      question: "8. Move a pawn two squares. Select the correct square.",
      fen: "8/8/8/8/8/3P4/7P/8 w - - 0 1",
      correctSquares: ["h4"]
    },
    {
      id: "q9",
      type: "square-selection",
      question: "9. Move a pawn two squares. Select the correct square.",
      fen: "8/8/8/2P5/4p3/7P/1P2P3/8 w - - 0 1",
      correctSquares: ["b4"]
    },
    {
      id: "q10",
      type: "square-selection",
      question: "10. Move a pawn two squares. Select the correct square.",
      fen: "8/8/pp6/8/8/1P2P1pP/P5P1/8 w - - 0 1",
      correctSquares: ["a4"]
    },
    {
      id: "q11",
      type: "square-selection",
      question: "11. Move a pawn two squares. Select both correct squares.",
      fen: "8/8/8/8/1p6/7p/1P1PP2P/8 w - - 0 1",
      correctSquares: ["d4", "e4"]
    },
    {
      id: "q12",
      type: "square-selection",
      question: "12. Move a pawn two squares. Select both correct squares.",
      fen: "8/8/8/8/1P3p2/3P4/P4P1P/8 w - - 0 1",
      correctSquares: ["a4", "h4"]
    },
    {
      id: "q13",
      type: "pgn",
      question: "13. Capture a pawn. Play the correct move.",
      fen: "8/8/8/5p2/6P1/8/8/8 w - - 0 1",
      correctMoves: ["gxf5"]
    },
    {
      id: "q14",
      type: "pgn",
      question: "14. Capture a pawn. Play the correct move.",
      fen: "8/8/8/p3p3/1P2P3/8/8/8 w - - 0 1",
      correctMoves: ["bxa5"]
    },
    {
      id: "q15",
      type: "pgn",
      question: "15. Capture a pawn. Play the correct move.",
      fen: "8/8/3p4/4P2p/8/p6P/P7/8 w - - 0 1",
      correctMoves: ["exd6"]
    },
    {
      id: "q16",
      type: "pgn",
      question: "16. Capture a pawn. Play the correct move.",
      fen: "8/8/2pp4/2P5/3P1p2/8/5P2/8 w - - 0 1",
      correctMoves: ["cxd6"]
    },
    {
      id: "q17",
      type: "pgn",
      question: "17. Capture a pawn. Play one correct capture move.",
      fen: "8/8/8/2p1p1p1/p2P2P1/P7/8/8 w - - 0 1",
      correctMoves: ["dxc5", "dxe5"]
    },
    {
      id: "q18",
      type: "pgn",
      question: "18. Capture a pawn. Play one correct capture move.",
      fen: "8/8/2pp4/2P5/p3p1p1/P6P/4P3/8 w - - 0 1",
      correctMoves: ["cxd6", "hxg3"]
    },
    {
      id: "q19",
      type: "square-selection",
      question: "19. Offer a pawn exchange. Select the correct square.",
      fen: "8/8/8/4p3/8/3PP3/8/8 w - - 0 1",
      correctSquares: ["d4"]
    },
    {
      id: "q20",
      type: "square-selection",
      question: "20. Offer a pawn exchange. Select the correct square.",
      fen: "8/8/1p2p3/8/PP2P3/8/8/8 w - - 0 1",
      correctSquares: ["a5"]
    },
    {
      id: "q21",
      type: "square-selection",
      question: "21. Offer a pawn exchange. Select the correct square.",
      fen: "8/1p6/4p3/P2p4/3P4/4PP2/8/8 w - - 0 1",
      correctSquares: ["e4"]
    },
    {
      id: "q22",
      type: "square-selection",
      question: "22. Offer a pawn exchange. Select the correct square.",
      fen: "8/1p6/4p3/P2p4/3P4/4PP2/8/8 w - - 0 1",
      correctSquares: ["e5"]
    },
    {
      id: "q23",
      type: "square-selection",
      question: "23. Offer a pawn exchange. Select both correct squares.",
      fen: "8/8/6p1/6P1/3p4/8/2PPP3/8 w - - 0 1",
      correctSquares: ["c3", "e3"]
    },
    {
      id: "q24",
      type: "square-selection",
      question: "24. Offer a pawn exchange. Select both correct squares.",
      fen: "8/8/2p1p3/4P1p1/1PP5/5PP1/8/8 w - - 0 1",
      correctSquares: ["b5", "f4"]
    },
    {
      id: "q25",
      type: "mcq",
      question: "25. Is this move safe?",
      fen: "8/7p/8/3p4/3P4/2P5/6P1/8 w - - 0 1",
      options: ["Yes", "No"],
      correctAnswer: "No"
    },
    {
      id: "q26",
      type: "mcq",
      question: "26. Is this move safe?",
      fen: "8/7p/8/3p4/3P4/1PP5/6P1/8 w - - 0 1",
      options: ["Yes", "No"],
      correctAnswer: "Yes"
    },
    {
      id: "q27",
      type: "mcq",
      question: "27. Is this move safe?",
      fen: "8/8/8/2p3p1/5pP1/5P2/1P6/8 w - - 0 1",
      options: ["Yes", "No"],
      correctAnswer: "No"
    },
    {
      id: "q28",
      type: "mcq",
      question: "28. Is this move safe?",
      fen: "8/8/1p2p3/6p1/3P2Pp/P6P/8/8 w - - 0 1",
      options: ["Yes", "No"],
      correctAnswer: "No"
    },
    {
      id: "q29",
      type: "mcq",
      question: "29. Is this move safe?",
      fen: "8/1p6/3p4/8/1PP2p2/8/6P1/8 w - - 0 1",
      options: ["Yes", "No"],
      correctAnswer: "Yes"
    },
    {
      id: "q30",
      type: "mcq",
      question: "30. Is this move safe?",
      fen: "8/5ppp/8/5PPP/8/8/8/8 w - - 0 1",
      options: ["Yes", "No"],
      correctAnswer: "Yes"
    },
    {
      id: "q31",
      type: "mcq",
      question: "31. Choose the best move.",
      fen: "8/8/8/4p3/8/8/4P3/8 w - - 0 1",
      options: ["e3", "e4"],
      correctAnswer: "e4"
    },
    {
      id: "q32",
      type: "mcq",
      question: "32. Choose the best move.",
      fen: "8/8/8/3p4/8/8/4P3/8 w - - 0 1",
      options: ["e3", "e4"],
      correctAnswer: "e3"
    },
    {
      id: "q33",
      type: "mcq",
      question: "33. Choose the best move.",
      fen: "8/8/3p4/4p3/3PP3/8/8/8 w - - 0 1",
      options: ["dxe5", "d5"],
      correctAnswer: "d5"
    },
    {
      id: "q34",
      type: "mcq",
      question: "34. Choose the best move.",
      fen: "8/8/p2p4/4p3/P2PP3/8/8/8 w - - 0 1",
      options: ["dxe5", "d5"],
      correctAnswer: "dxe5"
    },
    {
      id: "q35",
      type: "mcq",
      question: "35. Choose the best move.",
      fen: "8/7p/4ppp1/5P2/8/8/8/8 w - - 0 1",
      options: ["fxe6", "fxg6"],
      correctAnswer: "fxe6"
    },
    {
      id: "q36",
      type: "mcq",
      question: "36. Choose the best move.",
      fen: "8/2p5/2P5/3P4/1P5p/8/8/8 w - - 0 1",
      options: ["b5", "d6"],
      correctAnswer: "d6"
    }
  ]
};

export default lesson2_thepawn;

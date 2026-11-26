const arrows = (...pairs) =>
  pairs.map(([orig, dest, brush = "blue"]) => ({
    orig,
    dest,
    brush
  }));

const emptyBoard = "8/8/8/8/8/8/8/8 w - - 0 1";
const startingBoard = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const lesson45_beginner_test = {
  meta: {
    id: "lesson-45",
    title: "Beginner Level 2 Achievement Test",
    level: "Beginner",
    order: 45
  },
  teaching: [],
  assessment: [
    {
      id: "q1",
      type: "mcq",
      question: "What can you see on the chessboard?",
      options: ["A file", "A diagonal", "A rank"],
      fen: emptyBoard,
      shapes: arrows(["h1", "a8"]),
      correctAnswer: "A diagonal"
    },
    {
      id: "q2",
      type: "square-selection",
      question:
        "Click on all the squares on the 6th rank where the black rook can make a legal move to.",
      fen: "8/7k/7r/7p/8/8/8/2K5 w - - 0 1",
      correctSquares: ["a6", "b6", "c6", "d6", "e6", "f6"]
    },
    {
      id: "q3",
      type: "pgn",
      question: "Black to move. Make a legal capture.",
      fen: "8/7k/7n/5P2/8/8/8/2K5 b - - 0 1",
      correctMoves: ["Nxf5"]
    },
    {
      id: "q4",
      type: "pgn",
      question: "Mate the black king in one move.",
      fen: "3k4/8/3K4/8/8/8/8/6Q1 w - - 0 1",
      correctMoves: ["Qg8+"]
    },
    {
      id: "q5",
      type: "square-selection",
      question: "Click on the square where you can give mate in one move with White.",
      fen: "6k1/prp2ppp/1r4q1/5b2/8/2N5/PP2QPPP/R4RK1 w - - 0 1",
      correctSquares: ["e8"]
    },
    {
      id: "q6",
      type: "pgn",
      question: "White to move: play the first move of a mating attack.",
      fen: "6k1/prp2ppp/1r4q1/5b2/8/2N5/PP2QPPP/R4RK1 w - - 0 1",
      correctMoves: ["Qe8+"]
    },
    {
      id: "q7",
      type: "pgn",
      question: "Make the best move.",
      fen: "4k3/8/3K4/8/8/8/3R4/8 w - - 0 1",
      correctMoves: ["Rf2"]
    },
    {
      id: "q8",
      type: "square-selection",
      question:
        "Click on the square from where you can drive the king most forcefully with the light-squared bishop.",
      fen: "8/4k3/8/4B3/8/8/B7/1K6 w - - 0 1",
      correctSquares: ["d5"]
    },
    {
      id: "q9",
      type: "pgn",
      question:
        "Black is a knight up but the black king is very vulnerable. Exploit this and threaten checkmate.",
      fen: "4r1k1/pp3p1p/1n1pb1pQ/2p3B1/1q2P3/3P3P/1PP2PP1/3R2K1 w - - 0 1",
      correctMoves: ["Bxf6"]
    },
    {
      id: "q10",
      type: "mcq",
      question: "What should we try to do in the opening?",
      options: [
        "Make many moves with our knights",
        "Occupy the centre with our pawns",
        "Give check sooner than our opponent"
      ],
      fen: startingBoard,
      correctAnswer: "Occupy the centre with our pawns"
    },
    {
      id: "q11",
      type: "pgn",
      question: "White to move: play the move that threatens mate.",
      fen: "r4rk1/4qp1p/p3b1pQ/1p4N1/8/8/PPP2PPP/1K1R3R w - - 0 1",
      correctMoves: ["Qh7+"]
    },
    {
      id: "q12",
      type: "square-selection",
      question: "Find the best target square for White's queen.",
      fen: "1k3r2/1pp5/8/7p/7P/p2q4/P7/K6Q w - - 0 1",
      correctSquares: ["h7"]
    },
    {
      id: "q13",
      type: "pgn",
      question: "How would you continue with White?",
      fen: "r4r2/pbp1k2p/4P1p1/1p1p4/3P3N/8/PP3PPP/2R2RK1 w - - 0 1",
      correctMoves: ["Rc7"]
    },
    {
      id: "q14",
      type: "mcq",
      question: "What is the goal of a sacrifice?",
      options: [
        "Giving back the material advantage",
        "Castling",
        "Giving mate or winning a more valuable piece"
      ],
      fen: emptyBoard,
      correctAnswer: "Giving mate or winning a more valuable piece"
    },
    {
      id: "q15",
      type: "pgn",
      question:
        "White to move. The rook on c8 prevents Rd1-d8 mate. Find the queen sacrifice that deflects the c8-rook.",
      fen: "2r1k2r/p4ppp/2p1p1q1/6B1/4Q3/2P5/PP3b1P/2KR2R1 w k - 0 1",
      correctMoves: ["Qxc6"]
    },
    {
      id: "q16",
      type: "square-selection",
      question: "Click on the square where White can gain material advantage with a rook sacrifice.",
      fen: "7k/1p6/p1p1Pr1p/3p3q/2P1N3/6R1/PP5P/7K w - - 0 1",
      correctSquares: ["g8"]
    },
    {
      id: "q17",
      type: "pgn",
      question: "Black to move and can give mate in one move.",
      fen: "4r1k1/1p3ppp/2bR4/8/6q1/3Q3P/P4PP1/R3rBK1 b - - 0 1",
      correctMoves: ["Qxg2+"]
    },
    {
      id: "q18",
      type: "pgn",
      question: "This is a challenging question. White to move and mate in two moves.",
      fen: "3qr1k1/pbr1bp1p/1pn1p1pB/8/2BP1QN1/2P3P1/P4P1P/2R1R1K1 w - - 0 1",
      correctMoves: ["Qf7+"]
    },
    {
      id: "q19",
      type: "square-selection",
      question:
        "Click on the white piece that Black can immediately win because the piece protecting it is pinned.",
      fen: "4rrk1/p1p3pp/1p6/3PR3/8/5N1P/PP4P1/3R1K2 w - - 0 1",
      correctSquares: ["e5"]
    },
    {
      id: "q20",
      type: "mcq",
      question:
        "Is it sensible to make several moves with our developed pieces without a good reason in the opening?",
      options: [
        "Yes, because they can get to know several squares that way",
        "No, because we will fall behind in development"
      ],
      fen: startingBoard,
      correctAnswer: "No, because we will fall behind in development"
    },
    {
      id: "q21",
      type: "pgn",
      question:
        "Make the queen sacrifice with which Black can create a decisive mate threat on the h-file.",
      fen: "5k1r/p1rq4/2n2pB1/2b3p1/6p1/2N3Q1/PPP2PP1/3R1RK1 b - - 0 1",
      correctMoves: ["d7h7"]
    },
    {
      id: "q22",
      type: "square-selection",
      question: "Click on the black piece that hinders the development of the other black pieces.",
      fen: "r1bqk1nr/pppp1ppp/2nb4/4p3/4P3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 2 4",
      correctSquares: ["d6"]
    },
    {
      id: "q23",
      type: "pgn",
      question: "Move Black's c8-bishop to the most active place.",
      fen: "r1bq1rk1/ppp1nppp/3p1n2/2bPp3/4P3/1BN2N2/PPP2PPP/R1BQ1RK1 b - - 0 1",
      correctMoves: ["c8g4"]
    },
    {
      id: "q24",
      type: "square-selection",
      question: "Click on Black's isolated pawn.",
      fen: "4rbk1/pp2n1p1/2b4p/3pB3/8/1P3N1P/P4PP1/3R1BK1 b - - 0 1",
      correctSquares: ["d5"]
    },
    {
      id: "q25",
      type: "pgn",
      question:
        "White seems to be lost because Black's a-pawn cannot be stopped. Can you save half the point for White?",
      fen: "8/8/7k/4b2p/5p1K/7P/p2B4/8 w - - 0 1",
      correctMoves: ["Bf4"]
    },
    {
      id: "q26",
      type: "pgn",
      question: "What is White's best move in this position?",
      fen: "8/8/4k3/8/5K2/4P3/8/8 w - - 0 1",
      correctMoves: ["Ke4"]
    },
    {
      id: "q27",
      type: "pgn",
      question: "How should White continue here?",
      fen: "8/8/8/8/5k1p/3K4/8/8 w - - 0 1",
      correctMoves: ["Ke2"]
    },
    {
      id: "q28",
      type: "mcq",
      question: "How can we defend successfully against a single pawn in a rook endgame?",
      options: [
        "Only if we exchange rooks",
        "If our king controls the promotion square",
        "If our rook controls the promotion square"
      ],
      fen: emptyBoard,
      correctAnswer: "If our king controls the promotion square"
    },
    {
      id: "q29",
      type: "pgn",
      question: "Where should White move the king to hold the draw?",
      fen: "8/8/8/5n2/8/8/p2K4/k7 w - - 0 1",
      correctMoves: ["Kc2"]
    },
    {
      id: "q30",
      type: "square-selection",
      question:
        "Which black piece should White capture in this position to have real winning chances?",
      fen: "6k1/5ppp/8/8/1BPn4/1P1bK3/P7/8 w - - 0 1",
      correctSquares: ["d3"]
    },
    {
      id: "q31",
      type: "pgn",
      question: "How should White continue here?",
      fen: "8/k1P1q3/8/8/6K1/4P3/8/8 w - - 0 1",
      correctMoves: ["c8=N"]
    },
    {
      id: "q32",
      type: "square-selection",
      question:
        "Click on the square where you can move the bishop to control all the squares where the knight could move to.",
      fen: "r2n1rk1/p4pp1/1p3q1p/2p5/2B5/1Q3P2/PPP3PP/1K1R3R w - - 0 1",
      correctSquares: ["d5"]
    },
    {
      id: "q33",
      type: "mcq",
      question: "Where does the battle take place with a closed centre?",
      options: ["In the centre", "On the wings", "Only on the kingside"],
      fen: emptyBoard,
      correctAnswer: "On the wings"
    },
    {
      id: "q34",
      type: "square-selection",
      question: "This is a fixed centre. Click on the square White can use as an outpost.",
      fen: "r3k2r/pp2bppp/2n3n1/2p1p3/2P1P3/2N1NP2/PP1B1P1P/R3K2R w KQkq - 0 1",
      correctSquares: ["d5"]
    },
    {
      id: "q35",
      type: "pgn",
      question: "How can you make Black fall further behind in development?",
      fen: "rnbqkb1r/pp1ppppp/5n2/8/4P3/2N5/PP3PPP/R1BQKBNR w KQkq - 0 1",
      correctMoves: ["e5"]
    }
  ]
};

export default lesson45_beginner_test;

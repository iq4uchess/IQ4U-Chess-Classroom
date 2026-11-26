const lesson28_pawnstructure = {
  meta: {
    id: "lesson-28",
    title: "Pawn Structure",
    level: "Beginner",
    order: 28
  },
  teaching: [
    {
      id: 1,
      title: "Pawn Structures",
      content:
        "Pawns are very important. They help us control the center. You also know about pawn promotion: when a pawn reaches the last rank, it can become a queen, rook, bishop, or knight.",
      teachingQuestion: {
        type: "mcq",
        question:
          "Do you remember what we learned about pawns?",
        options: [
          "Pawns can help in checkmate.",
          "Pawns defend the king in his castle.",
          "Pawns play an important role in discovered attacks."
        ],
        correctAnswer: "Pawns defend the king in his castle."
      },
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: 2,
      title: "Pawn Structures",
      content:
        "Pawns create space. When your pawns move forward in a good way, your pieces get more room to move. This is called space advantage.",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: 3,
      title: "Pawn Structures",
      content:
        "Black has very little space here. Many black pieces do not have good squares. White has more space, so White can develop pieces more easily.",
      fen: "rnbqkbnr/p2p1ppp/2pPp3/1pP1P3/1P3P2/P7/6PP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: 4,
      title: "Pawn Structures",
      content:
        "When pawns protect each other in a line, it is called a pawn chain. Pawn chains can be strong and can help you control important squares.",
      fen: "rnbqkbnr/p2p1ppp/2pPp3/1pP1P3/1P3P2/P7/6PP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: 5,
      title: "Pawn Structures",
      content:
        "In the opening, do not push many pawns without a plan. First, develop your pieces to good squares.",
      fen: "rnbqkbnr/ppp2ppp/8/3PP3/8/8/PP4PP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: 6,
      title: "Pawn Structures",
      content:
        "White made a mistake here. White pushed pawns too fast and forgot to develop other pieces.\n\nNow Black can attack quickly:\n1. ...Qh4+ (check)\n2. Kd2\n3. ...Qxe5\n\nBlack wins the e5 pawn and gets an easy game. So in the opening, develop your pieces first.",
      fen: "rnbqkbnr/ppp2ppp/8/3PP3/8/8/PP4PP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: 7,
      title: "Pawn Structures",
      content:
        "Now White played g2-g3. Black can play a strong line:\n1. ...Qe4+ (check)\n2. Kd2\n3. ...Qxh1\n\nBlack wins White's rook. This happens because White pushed pawns but did not develop pieces.",
      fen: "rnb1kbnr/ppp2ppp/8/3PP3/7q/6P1/PP5P/RNBQKBNR b KQkq - 0 1"
    },
    {
      id: 8,
      title: "Pawn Structures",
      content:
        "Remember this: space advantage is useful in every stage of chess. If your pieces have more space, they can move more freely. That is why controlling the center in the opening is very important.",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: 9,
      title: "Pawn Structures",
      content:
        "Here Black has a pawn chain, but White's pawns are separated. A pawn with no friendly pawn next to it is called an isolated pawn. In this position, all White pawns are isolated pawns.\n\nA useful rook plan is:\n1. ...Rb8\n2. Rb1\n...Rb4\n\nBlack's rook becomes active and attacks from the side.",
      fen: "5rk1/5p2/4p1p1/3p4/3P3P/8/1P3P2/5RK1 w - - 0 1"
    },
    {
      id: 10,
      title: "Pawn Structures",
      content:
        "Instead of only defending his own pawns, White could attack Black's f7 pawn. That pawn is no longer protected by another pawn.\n\nTry not to separate your pawns without a good reason.",
      fen: "6k1/5p2/4p1p1/3p4/1r1P3P/8/1P3P2/1R4K1 w - - 0 1"
    },
    {
      id: 11,
      title: "Pawn Structures",
      content:
        "Pay attention to isolated pawns in every part of the game, not only in the endgame.",
      teachingQuestion: {
        type: "square-selection",
        question: "Click on the isolated pawn in this position.",
        correctSquares: ["d4"]
      },
      fen: "3r2k1/p2q1pp1/1pnp3p/3r4/3P4/1P1R1N1P/PQ3PP1/3R2K1 w - - 0 1"
    },
    {
      id: 12,
      title: "Pawn Structures",
      content:
        "Yes, the d4-pawn is isolated, and Black can win it soon.\n\nBlack can bring more force to attack it. White should usually accept losing that pawn, because taking on e5 can lose even more material.",
      teachingQuestion: {
        type: "mcq",
        question:
          "Which tactic stops White from taking the e5-knight with the d4-pawn?",
        options: ["Double attack", "Absolute pin", "Relative pin"],
        correctAnswer: "Relative pin"
      },
      fen: "3r2k1/p2q1pp1/1p1p3p/3rn3/3P4/1P1R1N1P/PQ3PP1/3R2K1 w - - 0 1"
    },
    {
      id: 13,
      title: "Pawn Structures",
      content:
        "Correct. The e5-knight is hard to capture because of a relative pin on the d-file. White can lose a piece instead of just losing a pawn.",
      fen: "3r2k1/p2q1pp1/1p1p3p/3rn3/3P4/1P1R1N1P/PQ3PP1/3R2K1 w - - 0 1"
    },
    {
      id: 14,
      title: "Pawn Structures",
      content:
        "Let's look at another example. There are two isolated pawns here.",
      teachingQuestion: {
        type: "square-selection",
        question: "Click both isolated pawns.",
        correctSquares: ["b4", "c6"]
      },
      fen: "2r3k1/5pp1/1np4p/8/1P6/7P/4BPP1/2R3K1 w - - 0 1"
    },
    {
      id: 15,
      title: "Pawn Structures",
      content:
        "Yes. The b4-pawn and c6-pawn are isolated pawns.",
      teachingQuestion: {
        type: "mcq",
        question:
          "White to move: are both isolated pawns equally easy to attack?",
        options: [
          "White's b4-pawn is in danger.",
          "Black's c6-pawn is in danger."
        ],
        correctAnswer: "Black's c6-pawn is in danger."
      },
      fen: "2r3k1/5pp1/1np4p/8/1P6/7P/4BPP1/2R3K1 w - - 0 1"
    },
    {
      id: 16,
      title: "Pawn Structures",
      content:
        "Correct. Black's c6-pawn is really in danger. White's b4-pawn is harder to attack.\n\nA weakness is only a weakness if your opponent can attack it.",
      fen: "2r3k1/5pp1/1np4p/8/1P6/7P/4BPP1/2R3K1 w - - 0 1"
    },
    {
      id: 17,
      title: "Pawn Structures",
      content:
        "Black cannot defend the c6-pawn well. If the knight moves to help, White can use a relative pin on the c-file and win material.",
      teachingQuestion: {
        type: "mcq",
        question: "Find the winning move for White.",
        options: ["Bxd5", "Rc5", "b5"],
        correctAnswer: "Bxd5"
      },
      fen: "2r3k1/5pp1/2p4p/3n4/1P6/5B1P/5PP1/2R3K1 w - - 0 1"
    },
    {
      id: 18,
      title: "Pawn Structures",
      content:
        "Great. Bxd5 is strong. Black cannot take back with the c-pawn, because then Black loses the rook on c8.\n\nSo White gets a winning position.",
      fen: "2r3k1/5pp1/2p4p/3n4/1P6/5B1P/5PP1/2R3K1 w - - 0 1"
    },
    {
      id: 19,
      title: "Pawn Structures",
      content:
        "Let's see what happens after b4-b5.",
      teachingQuestion: {
        type: "mcq",
        question:
          "Which two moves would allow Black to keep material balance?",
        options: [
          "c6-c5 and Rc8-e8.",
          "c6xb5 and c6-c5.",
          "Only c6-c5.",
          "Black loses a pawn whatever he plays."
        ],
        correctAnswer: "c6xb5 and c6-c5."
      },
      fen: "2r3k1/5pp1/1np4p/1P6/8/7P/4BPP1/2R3K1 b - - 0 1"
    },
    {
      id: 20,
      title: "Pawn Structures",
      content:
        "Correct. In this position, Black can keep the balance with c6xb5 and then c6-c5.\n\nIf the c6-pawn stays under attack, that line is not good for White.",
      fen: "2r3k1/5pp1/1np4p/1P6/8/7P/4BPP1/2R3K1 b - - 0 1"
    },
    {
      id: 21,
      title: "Pawn Structures",
      content:
        "White has two isolated pawns in this position. Remember what you learned about weaknesses.",
      teachingQuestion: {
        type: "square-selection",
        question: "Click White's isolated pawns.",
        correctSquares: ["a2", "c4"]
      },
      fen: "5rk1/p3qpp1/bpp1p2p/8/2P5/4PN1P/P3QPP1/5RK1 w - - 0 1"
    },
    {
      id: 22,
      title: "Pawn Structures",
      content:
        "Which isolated white pawn is in danger here?",
      teachingQuestion: {
        type: "mcq",
        question: "Choose one answer.",
        options: ["The a2-pawn.", "The c4-pawn."],
        correctAnswer: "The c4-pawn."
      },
      fen: "5rk1/p3qpp1/bpp1p2p/8/2P5/4PN1P/P3QPP1/5RK1 w - - 0 1"
    },
    {
      id: 23,
      title: "Pawn Structures",
      content:
        "Correct. Black can target the isolated c4-pawn and win it in a few moves.",
      teachingQuestion: {
        type: "pgn-sequence",
        question:
          "Use Left/Right arrow keys to replay the line: ...Rc8, Rc1, ...b5, Ne5, ...bxc4, Nxc4, ...Qc5.",
        moves: ["f8c8", "f1c1", "b6b5", "f3e5", "b5c4", "e5c4", "e7c5"]
      },
      fen: "5rk1/p3qpp1/bpp1p2p/8/2P5/4PN1P/P3QPP1/5RK1 b - - 0 1"
    },
    {
      id: 24,
      title: "Pawn Structures",
      content:
        "This line shows why the c4-pawn is the real weakness. Black can attack it with pieces and pawns and force gains.",
      fen: "5rk1/p4pp1/b1p1p2p/2q5/2N5/7P/P4PP1/2R3K1 w - - 0 1"
    },
    {
      id: 25,
      title: "Pawn Structures",
      content:
        "Another weak pawn structure is called doubled pawns. This can happen after a capture.\n\nThese are normal developing moves.",
      teachingQuestion: {
        type: "pgn-sequence",
        question:
          "Replay the line: 1...e5 2.Nf3 Nc6 3.Bb5 a6 4.Bxc6 dxc6",
        moves: ["e7e5", "g1f3", "b8c6", "f1b5", "a7a6", "b5c6", "d7c6"]
      },
      fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
    },
    {
      id: 26,
      title: "Pawn Structures",
      content:
        "Doubled pawns can be very weak, especially if they are also isolated.\n\nIn this position, Black has isolated doubled pawns on b6 and b7.",
      fen: "3r1rk1/1p3ppp/1p2b3/8/3P4/4PN1P/5PP1/3R1RK1 w - - 0 1"
    },
    {
      id: 27,
      title: "Pawn Structures",
      content:
        "1. Rb1, Rd6\n2. Rb4, Ra8\n3. Rb1, Ra6\n\nWhite's rooks are active and Black's rooks have less freedom. White can bring the knight closer to the weak pawns and gets a better endgame.",
      teachingQuestion: {
        type: "pgn-sequence",
        question:
          "Replay the line with Left/Right arrows or the move buttons.",
        moves: ["d1b1", "d8d6", "b1b4", "f8a8", "b4b1", "a8a6"]
      },
      fen: "3r1rk1/1p3ppp/1p2b3/8/3P4/4PN1P/5PP1/3R1RK1 w - - 0 1"
    },
    {
      id: 28,
      title: "Pawn Structures",
      content:
        "Look at this position. Black can create isolated doubled pawns in White's position.",
      teachingQuestion: {
        type: "mcq",
        question: "What should Black play?",
        options: ["...Bxc3, bxc3", "...Qh4", "...Rc8"],
        correctAnswer: "...Bxc3, bxc3"
      },
      fen: "r4rk1/p4ppp/1p2p3/3pP3/1b6/2N5/PPP2PPP/R4RK1 b - - 0 1"
    },
    {
      id: 29,
      title: "Pawn Structures",
      content:
        "Black creates isolated doubled pawns with ...Bxc3 and bxc3. These pawns can become easy targets.",
      teachingQuestion: {
        type: "pgn-sequence",
        question:
          "Replay: 1...Rc8 2.Rc1 Rxc3 3.a4 Rc8 4.Ra2",
        moves: ["f8c8", "f1c1", "c8c3", "a2a4", "c3c8", "a1a2"]
      },
      fen: "r4rk1/p4ppp/1p2p3/3pP3/8/2P5/P1P2PPP/R4RK1 b - - 0 1"
    },
    {
      id: 30,
      title: "Pawn Structures",
      content:
        "Which rooks are active in this position?",
      teachingQuestion: {
        type: "mcq",
        question: "Choose the best answer.",
        options: [
          "The white rooks are very active.",
          "The black rooks are very passive.",
          "The black rooks are active, while the white rooks are passive."
        ],
        correctAnswer:
          "The black rooks are active, while the white rooks are passive."
      },
      fen: "r1r3k1/p4ppp/1p2p3/3pP3/P7/2r5/R1P2PPP/2R3K1 w - - 0 1"
    },
    {
      id: 31,
      title: "Pawn Structures",
      content:
        "Correct. Black is a pawn up, and Black's rooks are much more active than White's rooks. Black stands much better.",
      fen: "r1r3k1/p4ppp/1p2p3/3pP3/P7/2r5/R1P2PPP/2R3K1 w - - 0 1"
    },
    {
      id: 32,
      title: "Pawn Structures",
      content:
        "From these examples, we learned one thing: if our pawns are separated, the opponent may win them easily.\n\nBut remember, the main goal in chess is checkmate.\n\nIn the earlier positions, both kings were safe, so winning pawns and pieces was important.\n\nSometimes the position is different. If there is a strong attack on the king, pawn weaknesses may not matter much.\n\nNow let's look at a special example.",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: 33,
      title: "Pawn Structures",
      content:
        "Black to move. Black looks better because of active pieces, and White has weak pawns.\n\nBut tactics can change everything.",
      teachingQuestion: {
        type: "mcq",
        question:
          "What if Black had continued with Qxa4?",
        options: [
          "White would only lose a pawn.",
          "White has missed this chance.",
          "White could start a decisive attack with Ng5."
        ],
        correctAnswer: "White could start a decisive attack with Ng5."
      },
      fen: "4rrk1/1b1R1p2/1pq1pQp1/p3P2p/P1PR3P/5N2/2P2PPK/8 b - - 0 1"
    },
    {
      id: 34,
      title: "Pawn Structures",
      content:
        "Black underestimated king danger and played ...Qa4. Then White started a strong attack.",
      teachingQuestion: {
        type: "pgn-sequence",
        question:
          "Replay: 1...Qa4 2.Ng5 Qc2 3.Rxf7 Rxf7 4.Qxf7 Kh8",
        moves: ["c6a4", "f3g5", "a4c2", "d7f7", "e8f7", "f6f7", "g8h8"]
      },
      fen: "4rrk1/1b1R1p2/1pq1pQp1/p3P2p/P1PR3P/5N2/2P2PPK/8 b - - 0 1"
    },
    {
      id: 35,
      title: "Pawn Structures",
      content:
        "Checkmate the Black king in one move.",
      teachingQuestion: {
        type: "mcq",
        question: "Find the best move for White.",
        options: ["Qg7+", "Qh7#", "Qf8+"],
        correctAnswer: "Qh7#"
      },
      fen: "5r1k/1b3Q2/1p2p1p1/p3P1Np/3R3P/8/2q2PPK/8 w - - 0 1"
    },
    {
      id: 36,
      title: "Pawn Structures",
      content:
        "Correct. Qh7# is checkmate.\n\nWhite won even after losing two weak pawns. King safety was more important than pawn structure here.",
      fen: "5r1k/1b3Q2/1p2p1p1/p3P1Np/3R3P/8/2q2PPK/8 w - - 0 1"
    },
    {
      id: 37,
      title: "Pawn Structures",
      content:
        "Choose the best answer.",
      teachingQuestion: {
        type: "mcq",
        question: "Why is space advantage so important?",
        options: [
          "Because our pieces can move more freely.",
          "Because we only have a few moves to choose from.",
          "Because I read about it in the lesson!"
        ],
        correctAnswer: "Because our pieces can move more freely."
      },
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: 38,
      title: "Pawn Structures",
      content:
        "If Black takes the rook on c6, White can win material back with a check and then capture on c8.\n\nWhite stands better because Black's doubled pawns on the c-file are weak targets.",
      fen: "2r2rk1/1pp2ppp/p1R5/3N4/8/1P2P2P/P4PP1/4R1K1 b - - 0 1"
    }
  ],
  assessment: [
    {
      id: "q1",
      type: "mcq",
      question: "How can pawns help the chess army?",
      options: [
        "They mostly help with giving checkmate.",
        "They can provide space advantage.",
        "They can open files."
      ],
      correctAnswer: "They can provide space advantage.",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: "q2",
      type: "mcq",
      question: "Why is space advantage so important?",
      options: [
        "Because our pieces can move more freely.",
        "Because we only have a few moves to choose from.",
        "Because I read about it in the lesson!"
      ],
      correctAnswer: "Because our pieces can move more freely.",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: "q3",
      type: "pgn",
      question: "Which move gives White a huge space advantage in this position?",
      fen: "r1bq1rk1/p2nppbp/1p3np1/1P1p4/P2PP3/2N2PP1/4N1BP/R1BQ1RK1 w - - 0 1",
      correctMoves: ["e5"]
    },
    {
      id: "q4",
      type: "mcq",
      question: "What is a pawn chain in chess?",
      options: [
        "When pawns stand far away from each other.",
        "When pawns stand next to each other and defend each other."
      ],
      correctAnswer: "When pawns stand next to each other and defend each other.",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: "q5",
      type: "mcq",
      question: "Is space advantage more important than fast development in the opening?",
      options: [
        "Both are important.",
        "Yes, we can always win by having space advantage."
      ],
      correctAnswer: "Both are important.",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: "q6",
      type: "mcq",
      question: "What is an isolated pawn in chess?",
      options: [
        "A pawn with other pawns on its side.",
        "A pawn with no friendly pawns on either side."
      ],
      correctAnswer: "A pawn with no friendly pawns on either side.",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: "q7",
      type: "square-selection",
      question: "Click on a black isolated pawn.",
      correctSquares: ["d5"],
      fen: "4rbk1/pp2n1p1/2b4p/3pB3/8/1P3N1P/P4PP1/3R1BK1 w - - 0 1"
    },
    {
      id: "q8",
      type: "mcq",
      question: "Why is an isolated pawn weak?",
      options: [
        "Because it cannot be protected by another pawn.",
        "Because it does not defend our king.",
        "The more isolated pawns we have the better our position is."
      ],
      correctAnswer: "Because it cannot be protected by another pawn.",
      fen: "4rbk1/pp2n1p1/2b4p/3pB3/8/1P3N1P/P4PP1/3R1BK1 w - - 0 1"
    },
    {
      id: "q9",
      type: "pgn",
      question: "Create an isolated pawn in Black's position.",
      fen: "r4rk1/1p5p/p3p1p1/3n1p2/8/1P2P1P1/P4PBP/2R1R1K1 w - - 0 1",
      correctMoves: ["Bxd5"]
    },
    {
      id: "q10",
      type: "mcq",
      question: "What are doubled pawns in chess?",
      options: [
        "When two pawns stand on top of each other.",
        "When following a capture two pawns end up on the same file.",
        "When we capture two pawns at the same time."
      ],
      correctAnswer: "When following a capture two pawns end up on the same file.",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: "q11",
      type: "pgn",
      question:
        "Find the best move for White to start a line that creates doubled pawns in Black's position.",
      fen: "2r2rk1/1pp2ppp/p1n5/3N4/8/1P2P2P/P4PP1/2R1R1K1 w - - 0 1",
      correctMoves: ["Rc6"]
    },
    {
      id: "q12",
      type: "mcq",
      question:
        "Are pawn structure weaknesses the most important factors in a chess game?",
      options: [
        "Not always, this depends on the position.",
        "Yes, it decides the outcome of the game."
      ],
      correctAnswer: "Not always, this depends on the position.",
      fen: "2r2rk1/1pp2ppp/p1R5/3N4/8/1P2P2P/P4PP1/4R1K1 w - - 0 1"
    },
    {
      id: "q13",
      type: "pgn",
      question: "What move would you play here with White?",
      fen: "5rk1/p1p2ppp/2p2n2/8/8/1P2PN1P/P4PP1/R5K1 w - - 0 1",
      correctMoves: ["Rac1"]
    }
  ]
};

export default lesson28_pawnstructure;

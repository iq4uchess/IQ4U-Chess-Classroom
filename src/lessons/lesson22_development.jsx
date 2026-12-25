const lesson22_development = {
  meta: {
    id: "lesson-22",
    title: "Development",
    level: "Beginner",
    order: 22
  },

  teaching: [
    {
      id: 1,
      title: "Opening Principles",
      content:
        "Do you remember the main opening ideas? First occupy the center with your pawns, then develop your knights and bishops, and finally make your king safe by castling.",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: 2,
      title: "What Is The Center?",
      content:
        "The center is the four squares in the middle of the board: d4, e4, d5 and e5. These squares are very important in the opening.",
      teachingQuestion: {
        type: "square-selection",
        question: "Click all four center squares.",
        correctSquares: ["d4", "e4", "d5", "e5"]
      },
      fen: "k7/8/8/8/8/8/8/7K w - - 0 1"
    },
    {
      id: 3,
      title: "Do Not Rush The Queen",
      content:
        "It is usually not a good idea to bring the queen out very early. Big pieces make big targets, and your opponent can often gain time by attacking the queen.",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPQPPP/RNB1KBNR b KQkq - 0 1"
    },
    {
      id: 4,
      title: "Sleeping Soldiers",
      content:
        "An undeveloped army is like a sleeping army. Sleeping pieces cannot help in the battle. In chess, undeveloped pieces cannot attack well and cannot defend well either.",
      fen: "rnbqkbnr/pppppppp/8/8/2BPP3/2N2N2/PPP2PPP/R1BQ1RK1 w kq - 9 7"
    },
    {
      id: 5,
      title: "Develop Quickly",
      content:
        "A sleeping army is not fit to fight. That is why developing your pieces quickly is one of the most important jobs in the opening.",
      fen: "rnbqkbnr/pppppppp/8/8/2BPP3/2N2N2/PPP2PPP/R1BQ1RK1 w kq - 9 7"
    },
    {
      id: 6,
      title: "Coltish The Wanderer",
      content:
        "In this story, White develops properly while Coltish, the black knight, keeps wandering around the board. Follow the whole sequence in one place.",
      teachingQuestion: {
        type: "pgn-sequence",
        question: "Use Left/Right to follow Coltish's journey.",
        moves: [
          "e2e4",
          "b8c6",
          "d2d4",
          "c6b4",
          "g1f3",
          "b4c6",
          "b1c3",
          "c6b4",
          "f1c4",
          "b4a6",
          "e1g1",
          "a6b8"
        ]
      },
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: 7,
      title: "Who Has The Better Position?",
      content:
        "White developed pieces, occupied the center, and castled. Black only moved the same knight again and again. White is clearly better developed.",
      teachingQuestion: {
        type: "mcq",
        question: "Who is better here?",
        options: [
          "Black, because the knight visited many squares",
          "White, because White developed pieces",
          "It is equal"
        ],
        correctAnswer: "White, because White developed pieces"
      },
      fen: "rnbqkbnr/pppppppp/8/8/2BPP3/2N2N2/PPP2PPP/R1BQ1RK1 w kq - 9 7"
    },
    {
      id: 8,
      title: "Lesson From Coltish",
      content:
        "Develop every piece with a single move if possible. If you keep moving the same piece over and over, you will usually fall behind in development.",
      fen: "rnbqkbnr/pppppppp/8/8/2BPP3/2N2N2/PPP2PPP/R1BQ1RK1 w kq - 9 7"
    },
    {
      id: 9,
      title: "If A Developed Piece Is Attacked",
      content:
        "This rule must be used sensibly. If one of your developed pieces is attacked, you may need to move it away to a safe square.",
      teachingQuestion: {
        type: "pgn-sequence",
        question: "Follow the bishop's retreat.",
        moves: ["c4b3"]
      },
      fen: "rnbqkbnr/p3pp1p/2pp2p1/1p6/2BPP3/5N2/PPP2PPP/RNBQK2R w KQkq - 0 5"
    },
    {
      id: 10,
      title: "Counter Threats By Developing",
      content:
        "In the opening, try to answer threats with developing moves whenever possible. That way you solve a problem and improve your position at the same time.",
      fen: "r1bqkb1r/pppppppp/2n2n2/1B6/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4"
    },
    {
      id: 11,
      title: "Protect The Pawn While Developing",
      content:
        "Here the e4-pawn is under attack. White can develop a new piece and protect the pawn at the same time.",
      teachingQuestion: {
        type: "pgn-sequence",
        question: "Follow the developing move that protects e4.",
        moves: ["b1c3"]
      },
      fen: "r1bqkb1r/pppppppp/2n2n2/1B6/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4"
    },
    {
      id: 12,
      title: "Do Not Move A Developed Bishop Without Reason",
      content:
        "In this position, the bishop on d3 has already developed. You should not move it again just to give a check if there is no real need.",
      teachingQuestion: {
        type: "mcq",
        question: "Would you play Bb5+ here?",
        options: [
          "Yes, because check is always best",
          "No, because the bishop on d3 is already developed"
        ],
        correctAnswer: "No, because the bishop on d3 is already developed"
      },
      fen: "rnbqkb1r/ppp1pp1p/5np1/3p4/3P4/3BP3/PPP2PPP/RNBQK1NR w KQkq - 0 4"
    },
    {
      id: 13,
      title: "But Move It If It Is Attacked",
      content:
        "This time the bishop on b5 is in capture. When a developed piece is attacked, moving it away is sensible.",
      teachingQuestion: {
        type: "mcq",
        question: "Would you make one more move with the bishop here?",
        options: [
          "Yes, because the bishop is attacked",
          "No, because it already developed once"
        ],
        correctAnswer: "Yes, because the bishop is attacked"
      },
      fen: "r1bqkbnr/1ppp1ppp/p1n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4"
    },
    {
      id: 14,
      title: "Choose The Right Piece",
      content:
        "The bishop on g5 is attacked by the h-pawn. White should move the attacked bishop, not waste time with some other move.",
      teachingQuestion: {
        type: "square-selection",
        question: "Click the white piece that should move.",
        correctSquares: ["g5"]
      },
      fen: "rnbqkb1r/ppp1ppp1/5n1p/3p2B1/3P4/5N2/PPP1PPPP/RN1QKB1R w KQkq - 0 4"
    },
    {
      id: 15,
      title: "Do Not Get In Each Other's Way",
      content:
        "There is another opening rule you need to know: develop your pieces so that they do not block each other.",
      fen: "rnbqkb1r/ppp1pppp/5n2/3p4/3P4/4BN2/PPP1PPPP/RN1QKB1R b KQkq - 3 3"
    },
    {
      id: 16,
      title: "Bad Teamwork",
      content:
        "Here the c1-bishop has gone to e3 and blocked the f1-bishop. One bishop has developed, but the other bishop is stuck.",
      fen: "rnbqkb1r/ppp1pppp/5n2/3p4/3P4/4BN2/PPP1PPPP/RN1QKB1R b KQkq - 3 3"
    },
    {
      id: 17,
      title: "Chess Is A Team Game",
      content:
        "If your pieces hinder each other, the whole army becomes slower. Pieces should help each other, not block each other.",
      fen: "rnbqkb1r/ppp1pppp/5n2/3p4/3P4/4BN2/PPP1PPPP/RN1QKB1R b KQkq - 3 3"
    },
    {
      id: 18,
      title: "Open The Way For The Light-Squared Bishop",
      content:
        "Moving the e-pawn can open the diagonal for the f1-bishop. That is good teamwork.",
      teachingQuestion: {
        type: "square-selection",
        question: "Click the piece that this move helps.",
        correctSquares: ["f1"]
      },
      fen: "rnbqkb1r/ppp1pppp/5n2/3p4/3P4/4PN2/PPP2PPP/RNBQKB1R b KQkq - 0 3"
    },
    {
      id: 19,
      title: "Open The Way For The Dark-Squared Bishop",
      content:
        "A pawn move can also help the c1-bishop. Good development is not only about moving a piece, but also about opening lines for other pieces.",
      teachingQuestion: {
        type: "square-selection",
        question: "Click the piece that the d-pawn move helps.",
        correctSquares: ["c1"]
      },
      fen: "r1bqk1nr/ppppbppp/2n5/4p3/2B1P3/3P1N2/PPP2PPP/RNBQK2R b KQkq - 0 4"
    },
    {
      id: 20,
      title: "The Queen Blocks A Bishop",
      content:
        "The queen moves to e2 early on in the opening. This may look active, but it makes the f1-bishop's development harder.",
      teachingQuestion: {
        type: "mcq",
        question: "Is Qe2 a good developing move here?",
        options: [
          "Yes, because the queen has developed",
          "No, because the queen blocks the f1-bishop"
        ],
        correctAnswer: "No, because the queen blocks the f1-bishop"
      },
      fen: "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPPQPPP/RNB1KB1R b KQkq - 1 3"
    },
    {
      id: 21,
      title: "Which Piece Is Blocked?",
      content:
        "When the queen stands on e2 so early, the f1-bishop cannot come out easily.",
      teachingQuestion: {
        type: "square-selection",
        question: "Click the white piece that is blocked.",
        correctSquares: ["f1"]
      },
      fen: "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPPQPPP/RNB1KB1R w KQkq - 1 3"
    },
    {
      id: 22,
      title: "A Bad Knight Square",
      content:
        "The knight move to e7 is weak here because that knight blocks both the f8-bishop and the queen.",
      teachingQuestion: {
        type: "mcq",
        question: "Is ...Ne7 a good developing move?",
        options: [
          "No, because it blocks the bishop and queen",
          "Yes, because the knight has developed"
        ],
        correctAnswer: "No, because it blocks the bishop and queen"
      },
      fen: "rnbqkb1r/ppppnppp/8/4p3/3P4/5N2/PPP1PPPP/RNBQKB1R w KQkq - 2 3"
    },
    {
      id: 23,
      title: "A Better Knight Square",
      content:
        "The g8-knight should usually go to f6 in this kind of position. It develops to a useful square and does not block its friends.",
      teachingQuestion: {
        type: "square-selection",
        question: "Click the best square for Black's g8-knight.",
        correctSquares: ["f6"]
      },
      fen: "rnbqkbnr/pppp1ppp/8/4p3/3P4/5N2/PPP1PPPP/RNBQKB1R b KQkq - 1 2"
    },
    {
      id: 24,
      title: "Attack Only When Ready",
      content:
        "Another important rule: launch an attack only when your pieces are developed. If only one or two pieces attack, they can easily be chased away.",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: 25,
      title: "Hugo The Brave Pawn",
      content:
        "Hugo tried to attack all by himself while the rest of the white army stayed at home. Follow his brave but unsuccessful adventure.",
      teachingQuestion: {
        type: "pgn-sequence",
        question: "Use Left/Right to follow Hugo's march.",
        moves: ["h2h4", "d7d5", "h4h5", "e7e5", "h5h6", "g8h6"]
      },
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: 26,
      title: "Lesson From Hugo",
      content:
        "No matter how brave one piece is, it can be beaten if it acts alone. Chess is a team game. Develop your pieces before you attack.",
      fen: "rnbqkb1r/ppp2ppp/7n/3pp3/8/8/PPPPPPP1/RNBQKBNR w KQkq - 0 4"
    },
    {
      id: 27,
      title: "Scout And Hustle",
      content:
        "Now look at a two-piece attack. Scout the knight and Hustle the bishop try to create an early threat before the rest of the army is ready.",
      teachingQuestion: {
        type: "pgn-sequence",
        question: "Follow the premature attack.",
        moves: ["b1c3", "g7g6", "c1f4", "f8g7", "c3b5", "c7c6", "b5c3"]
      },
      fen: "rnbqkb1r/pppppppp/5n2/8/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 1 2"
    },
    {
      id: 28,
      title: "Premature Attacks Fail",
      content:
        "This little commando created a threat, but Black answered it easily. White then had to waste time retreating and fell behind in development.",
      fen: "rnbqk2r/pp1pppbp/2p2np1/8/3P1B2/2N5/PPP1PPPP/R2QKBNR b KQkq - 1 5"
    },
    {
      id: 29,
      title: "Protect f7 And Develop",
      content:
        "White threatens f7 here. Black should not panic. There is a calm move that stops the threat and develops at the same time.",
      teachingQuestion: {
        type: "pgn-sequence",
        question: "Follow Black's best move.",
        moves: ["e8g8"]
      },
      fen: "r1bqk2r/pppp1ppp/2n2n2/2b1p1N1/2B1P3/2N5/PPPP1PPP/R1BQK2R b KQkq - 7 5"
    },
    {
      id: 30,
      title: "The Queen Comes Out Too Soon",
      content:
        "White now brings the queen to f3. This does not solve White's development problems. It only gives Black more chances to gain time.",
      fen: "r1bq1rk1/pppp1ppp/2n2n2/2b1p1N1/2B1P3/2N2Q2/PPPP1PPP/R1B1K2R b KQ - 9 6"
    },
    {
      id: 31,
      title: "Gain A Tempo",
      content:
        "Black can drive back the white knight and gain a tempo. Gaining tempo means making a useful move while also forcing the opponent to react.",
      teachingQuestion: {
        type: "pgn-sequence",
        question: "Follow the tempo-gaining idea.",
        moves: ["h7h6", "g5h3"]
      },
      fen: "r1bq1rk1/pppp1ppp/2n2n2/2b1p1N1/2B1P3/2N2Q2/PPPP1PPP/R1B1K2R b KQ - 9 6"
    },
    {
      id: 32,
      title: "A Typical Mistake",
      content:
        "White plays d2-d3. This is not a disaster, but it is not a very good move either, because it blocks the f1-bishop.",
      teachingQuestion: {
        type: "mcq",
        question: "Is d2-d3 a good move here?",
        options: [
          "Yes, because the c1-bishop can now develop",
          "Not really, because it blocks the f1-bishop",
          "Yes, because the queen should stay inside"
        ],
        correctAnswer: "Not really, because it blocks the f1-bishop"
      },
      fen: "r1bqkbnr/pppppppp/2n5/8/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 2"
    },
    {
      id: 33,
      title: "A Better d-pawn Move",
      content:
        "If d2-d3 is not the best choice, what should the d-pawn do? It should go to d4 and help White fight for the center.",
      teachingQuestion: {
        type: "pgn-sequence",
        question: "Follow the better move for the d-pawn.",
        moves: ["d2d4"]
      },
      fen: "r1bqkbnr/pppppppp/2n5/8/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 2"
    },
    {
      id: 34,
      title: "Summary",
      content:
        "Here are the key rules from this lesson: control the center, develop your pieces quickly, do not move the same piece again and again without a good reason, do not block your own pieces, do not bring the queen out too early, and do not attack before your army is ready.",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    }
  ],

  assessment: [
    {
      id: "q1",
      type: "mcq",
      question: "Why is development important in the opening?",
      options: [
        "To bring as many pieces as possible into play",
        "Only to move the queen quickly",
        "Because castling is the only thing that matters"
      ],
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
      correctAnswer: "To bring as many pieces as possible into play"
    },
    {
      id: "q2",
      type: "mcq",
      question: "Is it usually a good idea to develop the queen very early?",
      options: [
        "No, because the opponent can gain time by attacking her",
        "Yes, because the queen is the strongest piece",
        "Yes, because queens should move before bishops"
      ],
      fen: "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPPQPPP/RNB1KB1R b KQkq - 1 3",
      correctAnswer: "No, because the opponent can gain time by attacking her"
    },
    {
      id: "q3",
      type: "mcq",
      question: "Is it sensible to make several moves with the same piece in the opening?",
      options: [
        "No, because you fall behind in development",
        "Yes, because the piece learns many squares",
        "Yes, because opening time does not matter"
      ],
      fen: "rnbqkbnr/pppppppp/8/8/2BPP3/2N2N2/PPP2PPP/R1BQ1RK1 w kq - 9 7",
      correctAnswer: "No, because you fall behind in development"
    },
    {
      id: "q4",
      type: "mcq",
      question: "What should you do if one of your developed pieces is attacked?",
      options: [
        "Move it to a safe square",
        "Ignore it and move a random pawn",
        "Always sacrifice it"
      ],
      fen: "rnbqkbnr/p3pp1p/2pp2p1/1p6/2BPP3/5N2/PPP2PPP/RNBQK2R w KQkq - 0 5",
      correctAnswer: "Move it to a safe square"
    },
    {
      id: "q5",
      type: "mcq",
      question: "What should you play with White here?",
      options: ["Castle", "Move the bishop again", "Develop the queen"],
      fen: "r1bqk2r/pppp1ppp/2n2n2/4p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 4 4",
      correctAnswer: "Castle"
    },
    {
      id: "q6",
      type: "square-selection",
      question: "Click the white bishop that is blocked by the queen on e2.",
      fen: "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPPQPPP/RNB1KB1R w KQkq - 1 3",
      correctSquares: ["f1"]
    },
    {
      id: "q7",
      type: "square-selection",
      question: "Click the best square for Black's g8-knight.",
      fen: "rnbqkbnr/pppp1ppp/8/4p3/3P4/5N2/PPP1PPPP/RNBQKB1R b KQkq - 1 2",
      correctSquares: ["f6"]
    },
    {
      id: "q8",
      type: "pgn",
      question: "White to move: develop a knight and protect the e4-pawn.",
      fen: "r1bqkb1r/pppppppp/2n2n2/1B6/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4",
      correctMoves: ["Nc3"]
    },
    {
      id: "q9",
      type: "pgn",
      question: "White to move: move the attacked bishop to safety.",
      fen: "rnbqkbnr/p3pp1p/2pp2p1/1p6/2BPP3/5N2/PPP2PPP/RNBQK2R w KQkq - 0 5",
      correctMoves: ["Bb3"]
    },
    {
      id: "q10",
      type: "mcq",
      question: "Is it a good idea to launch an attack before finishing development?",
      options: [
        "No, because the army is not ready",
        "Yes, because quick attacks always win",
        "Yes, because only pawns matter"
      ],
      fen: "rnbqkb1r/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 0 1",
      correctAnswer: "No, because the army is not ready"
    },
    {
      id: "q11",
      type: "mcq",
      question: "What should you do if your opponent attacks early in the opening?",
      options: [
        "Defend and develop at the same time",
        "Get frightened and resign",
        "Ignore the attack completely"
      ],
      fen: "r1bqk2r/pppp1ppp/2n2n2/2b1p1N1/2B1P3/2N5/PPPP1PPP/R1BQK2R b KQkq - 7 5",
      correctAnswer: "Defend and develop at the same time"
    },
    {
      id: "q12",
      type: "pgn",
      question: "Black to move: stop the threat on f7 and develop at the same time.",
      fen: "r1bqk2r/pppp1ppp/2n2n2/2b1p1N1/2B1P3/2N5/PPPP1PPP/R1BQK2R b KQkq - 7 5",
      correctMoves: ["O-O"]
    },
    {
      id: "q13",
      type: "mcq",
      question: "White played d2-d3 here. What is wrong with that move?",
      options: [
        "It blocks the f1-bishop",
        "It loses the queen immediately",
        "It is perfect development"
      ],
      fen: "r1bqkbnr/pppppppp/2n5/8/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 2",
      correctAnswer: "It blocks the f1-bishop"
    },
    {
      id: "q14",
      type: "pgn",
      question: "White to move: what is the better move for the d-pawn?",
      fen: "r1bqkbnr/pppppppp/2n5/8/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 2",
      correctMoves: ["d4"]
    },
    {
      id: "q15",
      type: "mcq",
      question: "Who has the better position after Coltish's long journey?",
      options: [
        "White, because White developed properly",
        "Black, because the knight saw many squares",
        "It is completely equal"
      ],
      fen: "rnbqkbnr/pppppppp/8/8/2BPP3/2N2N2/PPP2PPP/R1BQ1RK1 w kq - 9 7",
      correctAnswer: "White, because White developed properly"
    }
  ]
};

export default lesson22_development;

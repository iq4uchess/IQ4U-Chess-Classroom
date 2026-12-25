const startingBoard =
  "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

const lesson51_attack1 = {
  meta: {
    id: "lesson-51",
    title: "Principles of Attacking 1",
    level: "Intermediate",
    order: 51
  },
  teaching: [
    {
      id: 1,
      title: "Attacking Introduction",
      content:
        "It is good to see you again! You can learn about attacking in this and the following lessons. You already learnt some of the rules in the Level 1 - Beginner Course, first let's go over these now.",
      fen: startingBoard
    },
    {
      id: 2,
      title: "Efficient Attacks",
      content:
        "We know already that we should not launch an attack before completing development. This rule is really important mainly in the opening. It is also very important to set up our attack very quickly.",
      teachingQuestion: {
        type: "mcq",
        question: "Can you remember how you can launch an attack really efficiently?",
        options: [
          "Making forcing moves",
          "Castling",
          "Making long knight manoeuvres"
        ],
        correctAnswer: "Making forcing moves"
      },
      fen: startingBoard
    },
    {
      id: 3,
      title: "Conditions For Attack",
      content:
        "Yes, forcing moves can help us to attack first of all. The occupation of the centre can also be useful to set up an attack, as you have already learnt this. The development advantage usually also makes an attack possible at the beginning of the game.\n\nIf you launch a mating attack it is important to prevent the enemy king from escaping. If you attack the king position the important aspects are from where and by what you can attack.",
      fen: startingBoard
    },
    {
      id: 4,
      title: "Space Advantage",
      content: "A space advantage is often built by the pieces that control territory.",
      teachingQuestion: {
        type: "mcq",
        question: "Which pieces generally ensure a space advantage?",
        options: [
          "The king and the queen.",
          "The rooks.",
          "The pawns.",
          "The bishops and the knights."
        ],
        correctAnswer: "The pawns."
      },
      fen: startingBoard
    },
    {
      id: 5,
      title: "Why Space Helps",
      content: "Space can make it easier to bring pieces into the attack.",
      teachingQuestion: {
        type: "mcq",
        question: "Why can a space advantage help an attack?",
        options: [
          "This is false, it does not help it.",
          "Because our pieces can move more freely.",
          "Because we have more developed pieces then."
        ],
        correctAnswer: "Because our pieces can move more freely."
      },
      fen: startingBoard
    },
    {
      id: 6,
      title: "Open Or Close",
      content:
        "Another important rule is that the attacking player should open the position while the defending player should close it.",
      fen: startingBoard
    },
    {
      id: 7,
      title: "Closed Centre",
      content:
        "Let's see some educational examples to all this. White has a great development advantage in this somewhat strange position, however, White can still not overrun his opponent easily, because the position is closed.",
      teachingQuestion: {
        type: "mcq",
        question: "What type of centre can you see on the board?",
        options: ["A closed centre.", "An open centre.", "A mobile centre."],
        correctAnswer: "A closed centre."
      },
      fen: "rnbqkbnr/ppp3pp/4p3/3pPp2/3P1P2/2NBBN2/PPP1Q1PP/4RRK1 w kq - 0 1"
    },
    {
      id: 8,
      title: "Magic Clicks",
      content:
        "As you can see it, White is much more developed than Black, just the pawns prevent White from achieving a quick victory. Make six magic clicks with the mouse and make the hindering pawns disappear.",
      teachingQuestion: {
        type: "square-selection",
        question: "Click the six pawns that close the position.",
        correctSquares: ["d4", "d5", "e5", "e6", "f4", "f5"]
      },
      fen: "rnbqkbnr/ppp3pp/4p3/3pPp2/3P1P2/2NBBN2/PPP1Q1PP/4RRK1 w kq - 0 1"
    },
    {
      id: 9,
      title: "Offensive Superiority",
      content:
        "I am sure you can already see that the difference is great. It is an open centre, no pawns hinder the white pieces any more, so White can quickly launch an attack.\n\nTake note of this: you need active pieces for a successful attack, what is more, the attacking pieces generally have to outnumber the defending pieces. That is what we call 'offensive superiority'.",
      fen: "rnbqkbnr/ppp3pp/8/8/8/2NBBN2/PPP1Q1PP/4RRK1 w kq - 0 1"
    },
    {
      id: 10,
      title: "Kingside Forces",
      content: "Have a look at this educational position and answer the following question.",
      teachingQuestion: {
        type: "mcq",
        question: "Does White have an offensive superiority on the kingside?",
        options: ["Yes, definitely.", "No, I do not think so.", "Does White have what?"],
        correctAnswer: "Yes, definitely."
      },
      fen: "rqb2bnk/nrp1p1p1/3pPpPp/p2P1P1P/PpP4B/1P3BRN/6QN/6RK w - - 0 1"
    },
    {
      id: 11,
      title: "Kingside Space",
      content: "Now compare the space available to both sides on the kingside.",
      teachingQuestion: {
        type: "mcq",
        question: "Does White have a space advantage on the kingside?",
        options: [
          "No, he has a space disadvantage.",
          "Yes, he has a great space advantage.",
          "Both players have equal space."
        ],
        correctAnswer: "Yes, he has a great space advantage."
      },
      fen: "rqb2bnk/nrp1p1p1/3pPpPp/p2P1P1P/PpP4B/1P3BRN/6QN/6RK w - - 0 1"
    },
    {
      id: 12,
      title: "Closed Position",
      content: "So, many things are given to the attack.",
      teachingQuestion: {
        type: "mcq",
        question: "Why can White not attack here quickly?",
        options: [
          "I say: he can.",
          "Because he has few pieces there.",
          "Because the position is closed."
        ],
        correctAnswer: "Because the position is closed."
      },
      fen: "rqb2bnk/nrp1p1p1/3pPpPp/p2P1P1P/PpP4B/1P3BRN/6QN/6RK w - - 0 1"
    },
    {
      id: 13,
      title: "Open The G-File",
      content:
        "White cannot attack the black king easily, because the most important condition is missing: White cannot open the position or approach the black king quickly.\n\nWhat can we do now? Wait a minute, you were a very talented student of magic a minute ago. Open the g-file with two magic clicks.",
      teachingQuestion: {
        type: "square-selection",
        question: "Click the two pawns that must disappear to open the g-file.",
        correctSquares: ["g5", "g7"]
      },
      fen: "rqb2bnk/nrp1p1p1/3pPpPp/p2P1P1P/PpP4B/1P3BRN/6QN/6RK w - - 0 1"
    },
    {
      id: 14,
      title: "Open File Attack",
      content:
        "So, you have slightly changed the position. Think it over whether or not this means a considerable difference.\n\nAs the g-file is open, White can give mate quickly. Let's say Black is to move. Black is in a totally hopeless position, because he has hardly any defending pieces, while White has a good number of attacking pieces.",
      teachingQuestion: {
        type: "pgn-sequence",
        question: "Follow the mating line.",
        moves: ["f8g7", "g3g7", "c8d7", "g7h7", "h8h7", "g2g7"]
      },
      fen: "rqb2bnk/nrp1p3/3pPp1p/p2P1P1P/PpP4B/1P3BRN/6QN/6RK b - - 0 1"
    },
    {
      id: 15,
      title: "Open By Exchange Or Sacrifice",
      content:
        "You could see how important it is for the attacking player to open the position somewhere, and also how vital it is for the defending player to close it. The position can generally be opened by exchanging pawns or a kind of sacrifice. Let's see some more examples to opening the position.",
      fen: "rq4n1/nrpbp1Qk/3pPp1p/p2P1P1P/PpP4B/1P3B1N/7N/6RK b - - 0 1"
    },
    {
      id: 16,
      title: "Open The H-File",
      content:
        "White can open a file on the kingside in this new position. Find the move which helps this.\n\nSo, after this White can soon open the h-file and bring his h1-rook into play as well.",
      teachingQuestion: {
        type: "pgn-sequence",
        question: "Follow White's file-opening move.",
        moves: ["h4h5"]
      },
      fen: "5rk1/ppqbppbp/3p1np1/8/2rNP1PP/2N1BP2/PPPQ4/2KR3R w - - 0 1"
    },
    {
      id: 17,
      title: "Keep It Closed",
      content:
        "Find Black's move by which you can keep the kingside closed.\n\nSo, after this it will be much more difficult for White to open the kingside, because the knight prevents h4-h5, so White's attack slows down.",
      teachingQuestion: {
        type: "pgn-sequence",
        question: "Follow Black's closing move.",
        moves: ["f6h5"]
      },
      fen: "5rk1/ppqbppbp/3p1np1/6P1/2rNP2P/2N1BP2/PPPQ4/2KR3R b - - 0 1"
    },
    {
      id: 18,
      title: "Open The Queenside",
      content: "Find White's move which opens the queenside in any case.",
      teachingQuestion: {
        type: "pgn-sequence",
        question: "Follow White's queenside break.",
        moves: ["b4b5"]
      },
      fen: "1k4rr/1b1q4/ppn1p2p/3pPpp1/PPpP4/2P2N1P/1Q2BPP1/RR4K1 w - - 0 1"
    },
    {
      id: 19,
      title: "Queenside Must Open",
      content: "Yes, after this Black cannot avoid opening the queenside.",
      fen: "1k4rr/1b1q4/ppn1p2p/1P1pPpp1/P1pP4/2P2N1P/1Q2BPP1/RR4K1 b - - 0 1"
    },
    {
      id: 20,
      title: "A Weaker Break",
      content:
        "Let's see what happens when White plays the weaker a4-a5. Find Black's move by which you can keep the queenside closed.",
      teachingQuestion: {
        type: "pgn-sequence",
        question: "Follow Black's closing move.",
        moves: ["b6b5"]
      },
      fen: "1k4rr/1b1q4/ppn1p2p/P2pPpp1/1PpP4/2P2N1P/1Q2BPP1/RR4K1 b - - 0 1"
    },
    {
      id: 21,
      title: "Attack Stopped",
      content: "Sure, after this White cannot open the queenside and his attack stops.",
      fen: "1k4rr/1b1q4/p1n1p2p/Pp1pPpp1/1PpP4/2P2N1P/1Q2BPP1/RR4K1 b - - 0 1"
    },
    {
      id: 22,
      title: "Black Opens The Kingside",
      content:
        "Find Black's move by which you can open the kingside.\n\nSo, after this the kingside opens and Black can launch an attack.",
      teachingQuestion: {
        type: "pgn-sequence",
        question: "Follow Black's kingside break.",
        moves: ["g5g4"]
      },
      fen: "1k4rr/1b1q4/ppn1p2p/3pPpp1/PPpP4/2P2N1P/1Q2BPP1/RR4K1 b - - 0 1"
    },
    {
      id: 23,
      title: "Development Comparison",
      content: "Compare the activity and development of both sides.",
      teachingQuestion: {
        type: "mcq",
        question: "Which player's pieces are better developed in this position?",
        options: [
          "White's pieces.",
          "Both players are equally developed.",
          "Black is much more developed."
        ],
        correctAnswer: "Black is much more developed."
      },
      fen: "r2qr1k1/ppp2ppp/5n2/2b1p3/6b1/2PP1N2/PP1B1PPP/R2QKB1R b KQ - 0 1"
    },
    {
      id: 24,
      title: "Who Opens First",
      content: "The better developed side is usually the side that wants to open the game.",
      teachingQuestion: {
        type: "mcq",
        question: "Which player should open the position first?",
        options: ["Black.", "White.", "Neither.", "Both."],
        correctAnswer: "Black."
      },
      fen: "r2qr1k1/ppp2ppp/5n2/2b1p3/6b1/2PP1N2/PP1B1PPP/R2QKB1R b KQ - 0 1"
    },
    {
      id: 25,
      title: "Open The Position",
      content:
        "Black is much more active here and his pieces are also better developed. Find the move by which you can quickly open the position.",
      teachingQuestion: {
        type: "pgn-sequence",
        question: "Follow Black's central break.",
        moves: ["e5e4"]
      },
      fen: "r2qr1k1/ppp2ppp/5n2/2b1p3/6b1/2PP1N2/PP1B1PPP/R2QKB1R b KQ - 0 1"
    },
    {
      id: 26,
      title: "Decisive Attack",
      content:
        "After this Black's attack becomes decisive very quickly. Let's see how the game could develop.\n\nIt was advisable to capture the pawn, because the f3-knight could not move away well.",
      teachingQuestion: {
        type: "pgn-sequence",
        question: "Follow the attacking line.",
        moves: [
          "d3e4",
          "f6e4",
          "d2e3",
          "d8f6",
          "f1e2",
          "g4f3",
          "e2f3",
          "e4f2",
          "e1f2",
          "e8e3",
          "f2f1",
          "a8e8",
          "d1d2",
          "e3f3",
          "g2f3",
          "f6f3"
        ]
      },
      fen: "r2qr1k1/ppp2ppp/5n2/2b5/4p1b1/2PP1N2/PP1B1PPP/R2QKB1R w KQ - 0 1"
    }
  ],
  assessment: [
    {
      id: "q1",
      type: "mcq",
      question: "Can you remember how you can launch an attack really efficiently?",
      options: ["Making forcing moves.", "Castling.", "Making long Knight manoeuvres."],
      fen: startingBoard
    },
    {
      id: "q2",
      type: "mcq",
      question: "Which pieces generally ensure a Space Advantage?",
      options: ["The King and the Queen.", "The Rooks.", "The Pawns.", "The Bishops and the Knights."],
      fen: startingBoard
    },
    {
      id: "q3",
      type: "mcq",
      question: "Why can a Space Advantage help an attack?",
      options: ["It does not help an attack.", "Because our pieces can move more freely.", "Because we have more developed pieces."],
      fen: startingBoard
    },
    {
      id: "q4",
      type: "mcq",
      question: "What type of centre can you see on the board?",
      options: ["A Closed Centre.", "An Open Centre.", "A Mobile Centre."],
      fen: startingBoard
    },
    {
      id: "q5",
      type: "mcq",
      question: "Does White have an Offensive Superiority on the Kingside?",
      options: ["Yes, definitely.", "No, I do not think so.", "Does White have what?"],
      fen: startingBoard
    },
    {
      id: "q6",
      type: "mcq",
      question: "Why can White not attack here quickly?",
      options: ["He can attack.", "Because he has few pieces there.", "Because the position is closed."],
      fen: startingBoard
    },
    {
      id: "q7",
      type: "mcq",
      question: "Which player's pieces are better developed in this position?",
      options: ["White's.", "Both players are equally developed.", "Black is much more developed."],
      fen: startingBoard
    },
    {
      id: "q8",
      type: "mcq",
      question: "Which player should open the position first?",
      options: ["Black.", "White.", "Neither.", "Both."],
      fen: startingBoard
    },
    {
      id: "q9",
      type: "mcq",
      question: "Why could the f3-Knight not move away well?",
      options: ["Because it would be too passive.", "Because it would be too active.", "Because it is pinned."],
      fen: startingBoard
    },
    {
      id: "q10",
      type: "mcq",
      question: "What tactical motive would Black use by leaping away with the Knight?",
      options: ["The Pin.", "The Double Check.", "The Discovered Check."],
      fen: startingBoard
    },
    {
      id: "q11",
      type: "mcq",
      question: "What tactical motive does Black threaten with?",
      options: ["By Discovered Check.", "Nothing at all.", "By Back Rank Mate."],
      fen: startingBoard
    },
    {
      id: "q12",
      type: "mcq",
      question: "What is the motive created by Re3xf3+ called?",
      options: ["Double Check.", "Smothered Mate.", "Relative Pin."],
      fen: startingBoard
    },
    {
      id: "q13",
      type: "mcq",
      question: "Why should we bring as many pieces into play as we can?",
      options: ["This is not good.", "Because we can exchange pieces more quickly.", "Because the Offensive Superiority will be greater."],
      fen: startingBoard
    },
    {
      id: "q14",
      type: "mcq",
      question: "Can you remember what this type of sacrifice is called?",
      options: ["Desultory Sacrifice.", "Double Sacrifice.", "Destructive Sacrifice."],
      fen: startingBoard
    },
    {
      id: "q15",
      type: "mcq",
      question: "Can you remember what the f2 and f3-pawns are called?",
      options: ["Centre Pawns.", "Passed Pawns.", "Isolated Doubled Pawns."],
      fen: startingBoard
    },
    {
      id: "q16",
      type: "text",
      question: "Why is it generally not good to have pawns like that?",
      fen: startingBoard
    },
    {
      id: "q17",
      type: "mcq",
      question: "Why else is the White King not in safety here?",
      options: ["It is false; the King is in safety.", "Because it can be attacked by several pieces quickly."],
      fen: startingBoard
    },
    {
      id: "q18",
      type: "mcq",
      question: "What is this move called?",
      options: ["Zwischenzug.", "Long Move.", "Weak Move."],
      fen: startingBoard
    },
    {
      id: "q19",
      type: "mcq",
      question: "Why can Black give mate quickly?",
      options: ["Because it has a great Offensive Superiority.", "That is false; there will not be mate.", "Because Black has a Pawn more."],
      fen: startingBoard
    },
    {
      id: "q20",
      type: "square-selection",
      question: "Open the g-file with two magic clicks.",
      fen: startingBoard
    },
    {
      id: "q21",
      type: "pgn",
      question: "Find White's best move.",
      fen: startingBoard
    },
    {
      id: "q22",
      type: "pgn",
      question: "White can give mate in two moves. Make a forcing move!",
      fen: startingBoard
    },
    {
      id: "q23",
      type: "pgn",
      question: "Finish off giving mate in one move.",
      fen: startingBoard
    },
    {
      id: "q24",
      type: "pgn",
      question: "White can open a file on the Kingside. Find the move.",
      fen: startingBoard
    },
    {
      id: "q25",
      type: "pgn",
      question: "Find Black's move to keep the Kingside closed.",
      fen: startingBoard
    },
    {
      id: "q26",
      type: "pgn",
      question: "Find White's move which opens the Queenside.",
      fen: startingBoard
    },
    {
      id: "q27",
      type: "pgn",
      question: "Find Black's move to keep the Queenside closed.",
      fen: startingBoard
    },
    {
      id: "q28",
      type: "pgn",
      question: "Find Black's move to open the Kingside.",
      fen: startingBoard
    },
    {
      id: "q29",
      type: "pgn",
      question: "Black is more active and better developed. Find the move to open the position quickly.",
      fen: startingBoard
    },
    {
      id: "q30",
      type: "pgn",
      question: "Find Black's best move.",
      fen: startingBoard
    },
    {
      id: "q31",
      type: "pgn",
      question: "How would you open the position here with White?",
      fen: startingBoard
    },
    {
      id: "q32",
      type: "square-selection",
      question: "Black takes back the Rook. Click the square where White can attack the Black King.",
      fen: startingBoard
    },
    {
      id: "q33",
      type: "pgn",
      question: "White is to move. How can White defend against the mate?",
      fen: startingBoard
    }
  ]
};

export default lesson51_attack1;

const arrows = (...pairs) =>
  pairs.map(([orig, dest]) => ({
    orig,
    dest,
    brush: "blue"
  }));

const emptyBoard = "8/8/8/8/8/8/8/8 w - - 0 1";

const lesson4 = {
  meta: {
    id: "lesson-4",
    title: "THE BISHOP",
    level: "Beginner",
    order: 4
  },
  teaching: [
    {
      id: 1,
      title: "Set Up the Bishops",
      content:
        "Find the bishops in your chess set and set them up for the start of the game as in the diagram below. The shape of the piece represents the bishop's headdress (mitre). The bishops were originally the elephants in the Indian army. Ensure that your children can identify the bishops and place them on their correct starting squares.",
      fen: "2b2b2/8/8/8/8/8/8/2B2B2 w - - 0 1"
    },
    {
      id: 0,
      title: "Bishop Guidelines",
      content:
        "Bishop guidelines: 1. Bishops love open diagonals. 2. A bishop on a long diagonal can attack from far away. 3. Try not to lock your bishop behind your own pawns. 4. Bishop pairs are often strong. 5. Before trading a bishop, check if you are giving up an important color.",
      fen: "8/8/8/8/4B3/8/8/8 w - - 0 1"
    },
    {
      id: 2,
      title: "Bishop Movement",
      content:
        "The bishop can move diagonally as many squares as it likes, as in the diagram on the left.",
      fen: "8/8/8/8/4B3/8/8/8 w - - 0 1",
      shapes: arrows(["e4", "a8"], ["e4", "g7"], ["e4", "b1"], ["e4", "h1"])
    },
    {
      id: 3,
      title: "Bishop Captures",
      content:
        "Like the rook, it captures the same way that it moves. It can capture an enemy piece in its path and is blocked by a friendly piece in its path. It cannot jump over other pieces or capture more than one piece at a time. In the diagram on the right the bishop can capture either black pawn. Ask your children to play some bishop moves on the board. Many young children find it difficult to follow diagonals, so give them more opportunity to practise this before continuing.",
      fen: "8/1p6/6p1/8/4B3/3P4/6P1/8 w - - 0 1",
      shapes: arrows(["e4", "b7"], ["e4", "g6"], ["e4", "f3"])
    },
    {
      id: 4,
      title: "Bishop Vs Rook",
      content:
        "We now know about three pieces: the pawn, the rook and the bishop. Ask your children which piece they think is stronger: the rook or the bishop. It should be clear that a rook is more powerful than a bishop. A good answer would be that in some positions it can go to more squares. The best answer would be that a bishop can only visit half the squares on the board. Demonstrate that a bishop starting on a white square can never reach a black square. Demonstrate also that a rook in the corner of an empty board has 14 possible moves while a bishop in the same corner has only 7 moves. In the centre, a rook still has 14 moves and a bishop 13 moves.",
      fen: emptyBoard
    },
    {
      id: 5,
      title: "Bishop Values And Threats",
      content:
        "So we have a hierarchy of pieces. It is helpful for beginners to assign values to each piece. Pawn: 1 point. Bishop: 3 points. Rook: 5 points. Emphasize that it is important to look for moves that win points, and to avoid, unless we have a very good reason, playing moves that lose points. We would be very happy to trade off our bishop for an enemy rook but would not want to trade off our rook for an enemy bishop. Likewise, we would like to win a bishop for a pawn but would rather not take a pawn in exchange for a bishop. Young children often find this concept difficult. They do not want to lose one of their pieces even if they get a stronger enemy piece in return. If a bishop attacks a rook it is automatically a threat. If a rook attacks a bishop it is only a threat if the bishop is not defended. The next set of worksheets reinforces the bishop move and the concepts of threats and safety as they apply to bishops.",
      fen: emptyBoard
    },
    {
      id: 6,
      title: "Page 35 - Q1",
      content: "Q1. Threaten a pawn.",
      fen: "8/1p6/8/1P6/8/8/4B3/8 w - - 0 1"
    },
    {
      id: 7,
      title: "Page 35 - Q2",
      content: "Q2. Threaten a pawn.",
      fen: "8/8/8/3P3p/2B5/8/8/8 w - - 0 1"
    },
    {
      id: 8,
      title: "Page 35 - Q3",
      content: "Q3. Threaten a rook.",
      fen: "8/1r6/2p5/5B2/8/8/8/8 w - - 0 1"
    },
    {
      id: 9,
      title: "Page 35 - Q4",
      content: "Q4. Threaten a rook.",
      fen: "8/8/8/8/6r1/8/B7/8 w - - 0 1"
    },
    {
      id: 10,
      title: "Page 35 - Q5",
      content: "Q5. Threaten a pawn. Give two answers.",
      fen: "8/3p4/8/8/8/8/4B3/8 w - - 0 1"
    },
    {
      id: 11,
      title: "Page 35 - Q6",
      content: "Q6. Threaten a rook. Give two answers.",
      fen: "8/4B3/8/8/8/2r5/8/8 w - - 0 1"
    },
    {
      id: 12,
      title: "Page 36 - Q1",
      content: "Q1. Threaten a pawn safely.",
      fen: "4r3/8/8/2p5/8/8/8/2B5 w - - 0 1"
    },
    {
      id: 13,
      title: "Page 36 - Q2",
      content: "Q2. Threaten a pawn safely.",
      fen: "8/3p4/8/8/8/8/4B3/1r6 w - - 0 1"
    },
    {
      id: 14,
      title: "Page 36 - Q3",
      content: "Q3. Threaten an undefended pawn.",
      fen: "8/4p3/5p2/8/8/4B3/8/8 w - - 0 1"
    },
    {
      id: 15,
      title: "Page 36 - Q4",
      content: "Q4. Threaten an undefended pawn.",
      fen: "8/2p4p/5p2/8/1P6/8/8/4B3 w - - 0 1"
    },
    {
      id: 16,
      title: "Page 36 - Q5",
      content: "Q5. Threaten two pawns.",
      fen: "8/2p5/8/8/5p2/8/1B6/8 w - - 0 1"
    },
    {
      id: 17,
      title: "Page 36 - Q6",
      content: "Q6. Threaten two rooks.",
      fen: "8/3B4/6r1/8/8/8/2r5/8 w - - 0 1"
    },
    {
      id: 18,
      title: "Page 37 - Q1",
      content: "Q1. Use a bishop to defend a pawn.",
      fen: "8/1b6/8/1P6/B3P3/8/8/8 w - - 0 1"
    },
    {
      id: 19,
      title: "Page 37 - Q2",
      content: "Q2. Use a bishop to defend a pawn.",
      fen: "8/8/8/8/b7/8/2P3B1/8 w - - 0 1"
    },
    {
      id: 20,
      title: "Page 37 - Q3",
      content: "Q3. Use a bishop to defend a pawn safely.",
      fen: "8/b4B2/8/8/8/4P3/8/8 w - - 0 1"
    },
    {
      id: 21,
      title: "Page 37 - Q4",
      content: "Q4. Use a bishop to defend a pawn safely.",
      fen: "6r1/8/8/6B1/3P4/8/1b6/8 w - - 0 1"
    },
    {
      id: 22,
      title: "Page 37 - Q5",
      content: "Q5. Use a bishop to defend a pawn. Give two answers.",
      fen: "8/3B4/8/8/8/1P6/2b5/8 w - - 0 1"
    },
    {
      id: 23,
      title: "Page 37 - Q6",
      content: "Q6. Use a bishop to defend a pawn. Give two answers.",
      fen: "1r6/8/5B2/8/1P6/8/8/8 w - - 0 1"
    },
    {
      id: 24,
      title: "Page 38 - Q1",
      content: "Q1. Use a pawn to defend a pawn.",
      fen: "8/6b1/8/8/3P4/8/2P5/8 w - - 0 1"
    },
    {
      id: 25,
      title: "Page 38 - Q2",
      content: "Q2. Use a pawn to defend a pawn.",
      fen: "8/8/8/5P2/8/8/7P/1b6 w - - 0 1"
    },
    {
      id: 26,
      title: "Page 38 - Q3",
      content: "Q3. Use a pawn to defend a pawn safely.",
      fen: "8/1b6/8/8/4P1p1/8/3P1P2/8 w - - 0 1"
    },
    {
      id: 27,
      title: "Page 38 - Q4",
      content: "Q4. Use a pawn to defend a pawn safely.",
      fen: "5b2/8/8/2P5/8/1P1P4/4P3/3r4 w - - 0 1"
    },
    {
      id: 28,
      title: "Page 38 - Q5",
      content: "Q5. Defend a pawn by blocking.",
      fen: "1b6/8/8/8/4PP2/8/8/8 w - - 0 1"
    },
    {
      id: 29,
      title: "Page 38 - Q6",
      content: "Q6. Defend a pawn by blocking.",
      fen: "8/6b1/8/8/4PP2/2P5/8/8 w - - 0 1"
    },
    {
      id: 30,
      title: "Bishop Vs Pawns",
      content:
        "We're now going to play some games in which a bishop battles against an army of pawns. With young children, you might start by getting them to use a bishop to stop one pawn. What you have to do is to control the square in front of the pawn so that you can capture it when it advances. Then you can move onto a bishop against two pawns. Try this with pawns on different files. How far apart must the pawns be to beat the bishop? If the pawns are on adjacent files, how far up the board must they start in order to win? The game below, with bishop against three pawns on adjacent files, is an interesting exercise, and not easy to play well.",
      fen: "8/ppp5/8/8/8/8/8/5B2 w - - 0 1"
    },
    {
      id: 31,
      title: "Bishop Vs Three Pawns",
      content:
        "Black can win with best play but the best strategy may seem counter-intuitive. If White starts by moving the bishop to g2, Black must play c6 rather than b6. You need to advance on the same colour square as the enemy bishop when it is safe to do so. If you advance on the same colour square the bishop will eventually occupy the diagonal in front of your pawns so that you will lose whichever pawn you advance.",
      fen: "8/ppp5/8/8/8/8/8/5B2 w - - 0 1"
    },
    {
      id: 32,
      title: "More Bishop Puzzles",
      content:
        "You can play bishop against two, three or four pawns against the computer at www.chesskids.org.uk/newcourse/bishopcomb.htm. Try making up different games and puzzles with both rooks and bishops as well as pawns. The next set of worksheets includes puzzles involving bishop captures, safety and making choices in Capture the Flag games. If any particular question type proves difficult, be prepared to come back to it again later.",
      fen: "8/ppp5/8/8/8/8/8/5B2 w - - 0 1"
    },
    {
      id: 33,
      title: "Page 40 - Q1",
      content: "Q1. Capture a pawn safely.",
      fen: "8/8/2p3p1/1p6/8/3B4/8/8 w - - 0 1"
    },
    {
      id: 34,
      title: "Page 40 - Q2",
      content: "Q2. Capture a pawn safely.",
      fen: "8/p2r4/7p/8/8/4B3/8/8 w - - 0 1"
    },
    {
      id: 35,
      title: "Page 40 - Q3",
      content: "Q3. Capture a pawn safely.",
      fen: "8/6p1/2p2p2/8/8/2B5/6B1/8 w - - 0 1"
    },
    {
      id: 36,
      title: "Page 40 - Q4",
      content: "Q4. Capture a pawn safely.",
      fen: "8/8/2p4p/8/4B3/7r/3B4/8 w - - 0 1"
    },
    {
      id: 37,
      title: "Page 40 - Q5",
      content: "Q5. Capture a pawn safely. Give two answers.",
      fen: "8/2p2p2/p7/8/2B2B2/8/8/r7 w - - 0 1"
    },
    {
      id: 38,
      title: "Page 40 - Q6",
      content: "Q6. Capture a pawn safely. Give two answers.",
      fen: "8/p2pp3/8/2B5/6B1/8/r7/8 w - - 0 1"
    },
    {
      id: 39,
      title: "Page 41 - Q1",
      content: "Q1. Is this capture a) good b) equal c) bad?",
      fen: "8/7p/6b1/8/8/3B4/8/8 w - - 0 1",
      shapes: arrows(["d3", "g6"])
    },
    {
      id: 40,
      title: "Page 41 - Q2",
      content: "Q2. Is this capture a) good b) equal c) bad?",
      fen: "8/8/2p5/3b4/4P3/8/2B5/8 w - - 0 1",
      shapes: arrows(["d5", "e4"])
    },
    {
      id: 41,
      title: "Page 41 - Q3",
      content: "Q3. Is this capture a) good b) equal c) bad?",
      fen: "8/3p4/4r3/7P/8/1B6/8/8 w - - 0 1",
      shapes: arrows(["b3", "e6"])
    },
    {
      id: 42,
      title: "Page 41 - Q4",
      content: "Q4. Is this capture a) good b) equal c) bad?",
      fen: "5r2/5p2/4b3/8/8/4R3/8/8 w - - 0 1",
      shapes: arrows(["e3", "e6"])
    },
    {
      id: 43,
      title: "Page 41 - Q5",
      content: "Q5. Is this capture a) good b) equal c) bad?",
      fen: "8/8/8/2p5/1B6/8/8/2B3b1 w - - 0 1",
      shapes: arrows(["b4", "c5"])
    },
    {
      id: 44,
      title: "Page 41 - Q6",
      content: "Q6. Is this capture a) good b) equal c) bad?",
      fen: "8/8/4b3/8/8/1B6/4r2R/8 w - - 0 1",
      shapes: arrows(["b3", "e6"])
    },
    {
      id: 45,
      title: "Page 42 - Q1",
      content: "Q1. Is this move safe?",
      fen: "1b6/8/8/8/8/8/5P2/8 w - - 0 1",
      shapes: arrows(["f2", "f4"])
    },
    {
      id: 46,
      title: "Page 42 - Q2",
      content: "Q2. Is this move safe?",
      fen: "8/8/5b2/R7/7P/8/8/8 w - - 0 1",
      shapes: arrows(["h3", "h4"])
    },
    {
      id: 47,
      title: "Page 42 - Q3",
      content: "Q3. Is this move safe?",
      fen: "5r2/8/2B5/8/8/8/8/8 w - - 0 1",
      shapes: arrows(["c6", "f3"])
    },
    {
      id: 48,
      title: "Page 42 - Q4",
      content: "Q4. Is this move safe?",
      fen: "5r2/8/2B5/8/8/8/4P3/8 w - - 0 1",
      shapes: arrows(["c6", "f3"])
    },
    {
      id: 49,
      title: "Page 42 - Q5",
      content: "Q5. Is this move safe?",
      fen: "8/3b4/8/8/2R5/p4P2/8/8 w - - 0 1",
      shapes: arrows(["c4", "g4"])
    },
    {
      id: 50,
      title: "Page 42 - Q6",
      content: "Q6. Is this move safe?",
      fen: "6r1/3B4/8/8/2R5/8/8/8 w - - 0 1",
      shapes: arrows(["c4", "g4"])
    },
    {
      id: 51,
      title: "Page 43 - Q1",
      content: "Q1. Capture the Flag: choose a move a) Bd5-a2 b) Bd5-e4",
      fen: "8/8/8/3B4/8/p7/1p6/8 w - - 0 1",
      shapes: arrows(["d5", "a2"], ["d5", "e4"])
    },
    {
      id: 52,
      title: "Page 43 - Q2",
      content: "Q2. Capture the Flag: choose a move a) Bf5-b1 b) Bf5-e6",
      fen: "8/8/8/5B2/1p6/p7/8/8 w - - 0 1",
      shapes: arrows(["f5", "b1"], ["f5", "e6"])
    },
    {
      id: 53,
      title: "Page 43 - Q3",
      content: "Q3. Capture the Flag: choose a move a) c6-c7 b) d6-d7",
      fen: "8/8/2PP4/8/6b1/8/8/8 w - - 0 1",
      shapes: arrows(["c6", "c7"], ["d6", "d7"])
    },
    {
      id: 54,
      title: "Page 43 - Q4",
      content: "Q4. Capture the Flag: choose a move a) c6-c7 b) d6-d7",
      fen: "8/8/2PP4/8/8/6b1/8/8 w - - 0 1",
      shapes: arrows(["c6", "c7"], ["d6", "d7"])
    },
    {
      id: 55,
      title: "Page 43 - Q5",
      content: "Q5. Capture the Flag: choose a move a) c5-c6 b) d6-d7",
      fen: "8/8/3P4/2P5/7b/8/8/8 w - - 0 1",
      shapes: arrows(["c5", "c6"], ["d6", "d7"])
    },
    {
      id: 56,
      title: "Page 43 - Q6",
      content: "Q6. Capture the Flag: choose a move a) Bd6-a3 b) Bd6-f4",
      fen: "8/8/3B4/8/4p3/3p4/2p5/8 w - - 0 1",
      shapes: arrows(["d6", "a3"], ["d6", "f4"])
    },
    {
      id: 57,
      title: "One Bishop Each",
      content:
        "You can also familiarise yourself with the bishop move by playing these Capture the Flag games. Again, you could start with just one bishop each, and give odds if your children are lacking in confidence.",
      fen: "2b5/pppppppp/8/8/8/8/PPPPPPPP/5B2 w - - 0 1"
    },
    {
      id: 58,
      title: "Two Bishops Each",
      content:
        "Note that if you start with one bishop each on f1 and f8, they will start on different coloured squares so a direct exchange will not be possible. You can play some of these games against the computer at www.chesskids.org.uk/newcourse/pbishoprace.htm.",
      fen: "2b2b2/pppppppp/8/8/8/8/PPPPPPPP/2B2B2 w - - 0 1"
    },
    {
      id: 59,
      title: "Rooks And Bishops",
      content:
        "Once your children are confident, they can try playing games with both rooks and bishops. You could use all of them, as in the diagram below, or start with just one rook and bishop each.",
      fen: "r1b2b1r/pppppppp/8/8/8/8/PPPPPPPP/R1B2B1R w - - 0 1"
    },
    {
      id: 60,
      title: "Rook Vs Bishop",
      content:
        "An excellent exercise, especially for less confident players, is to let them play with a rook against a bishop. The rook should win easily as long as you exchange pawns to open files for your rook. Once your rook can make inroads into Black's position it should be easy to pick off the enemy pawns and shepherd a pawn through to the end yourself. Of course you also have to be careful not to lose your rook: always check that your intended move is safe before playing it.",
      fen: "5b2/pppppppp/8/8/8/8/PPPPPPPP/7R w - - 0 1"
    }
  ],
  assessment: [
    {
      id: "q1",
      type: "mcq",
      question: "How many points is a bishop worth?",
      fen: "8/8/8/8/8/8/8/4B3 w - - 0 1",
      options: ["3", "5", "1", "9"],
      correctAnswer: "3"
    },
    {
      id: "q2",
      type: "mcq",
      question: "Which statement about bishop movement is correct?",
      fen: "8/8/8/8/4B3/8/8/8 w - - 0 1",
      options: [
        "It moves diagonally any number of squares",
        "It moves horizontally or vertically any number of squares",
        "It moves in an L-shape",
        "It moves one square straight forward"
      ],
      correctAnswer: "It moves diagonally any number of squares"
    },
    {
      id: "q3",
      type: "mcq",
      question: "Which squares are the bishops' starting squares?",
      fen: "2b2b2/8/8/8/8/8/8/2B2B2 w - - 0 1",
      options: [
        "c1, f1, c8, f8",
        "b1, g1, b8, g8",
        "a1, h1, a8, h8",
        "d1, e1, d8, e8"
      ],
      correctAnswer: "c1, f1, c8, f8"
    },
    {
      id: "q4",
      type: "mcq",
      question: "A bishop that starts on a white square can move to a black square.",
      fen: "8/8/8/8/8/8/8/2B5 w - - 0 1",
      options: ["False", "True"],
      correctAnswer: "False"
    },
    {
      id: "q5",
      type: "mcq",
      question: "Which trade usually wins points for you?",
      fen: "8/8/8/8/8/8/8/4B1r1 w - - 0 1",
      options: [
        "Trading your bishop for an enemy rook",
        "Trading your rook for an enemy bishop",
        "Trading your rook for a pawn",
        "Trading your bishop for a pawn when you do not have to"
      ],
      correctAnswer: "Trading your bishop for an enemy rook"
    }
  ]
};

export default lesson4;

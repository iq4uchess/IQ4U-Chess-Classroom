const arrows = (...pairs) =>
  pairs.map(([orig, dest]) => ({
    orig,
    dest,
    brush: "blue"
  }));

const lesson6_theknight = {
  meta: {
    id: "lesson-6",
    title: "THE KNIGHT",
    level: "Beginner",
    order: 6
  },
  teaching: [
    {
      id: 1,
      title: "Set Up the Knights",
      content:
        "Knights start next to the rooks. White knights begin on b1 and g1. Black knights begin on b8 and g8.",
      fen: "1n4n1/8/8/8/8/8/8/1N4N1 w - - 0 1"
    },
    {
      id: 2,
      title: "Knight Movement",
      content:
        "A knight moves in an L-shape: two squares in one direction and one square to the side. The knight is the only piece that can jump over other pieces.",
      fen: "8/8/8/8/4N3/8/8/8 w - - 0 1",
      shapes: arrows(["e4", "c5"], ["e4", "c3"], ["e4", "d6"], ["e4", "f6"], ["e4", "g5"], ["e4", "g3"], ["e4", "d2"], ["e4", "f2"])
    },
    {
      id: 3,
      title: "Knight Guidelines",
      content:
        "Knight guidelines: 1. Knights are strongest near the center. 2. Knights love outposts, where pawns cannot chase them easily. 3. Knights can fork many pieces at once. 4. Knights are slow on the edge of the board. 5. Before moving a knight, check all of its new attack squares.",
      fen: "8/8/8/3N4/8/8/8/8 w - - 0 1"
    }
  ],
  assessment: [
    {
      id: "q1",
      type: "mcq",
      question: "How does a knight move?",
      fen: "8/8/8/8/4N3/8/8/8 w - - 0 1",
      options: [
        "In an L-shape",
        "Straight like a rook",
        "Diagonally like a bishop",
        "One square only"
      ],
      correctAnswer: "In an L-shape"
    }
  ]
};

export default lesson6_theknight;

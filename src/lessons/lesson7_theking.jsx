const arrows = (...pairs) =>
  pairs.map(([orig, dest]) => ({
    orig,
    dest,
    brush: "blue"
  }));

const lesson7_theking = {
  meta: {
    id: "lesson-7",
    title: "THE KING",
    level: "Beginner",
    order: 7
  },
  teaching: [
    {
      id: 1,
      title: "Set Up the Kings",
      content:
        "The kings start next to the queens. White king begins on e1. Black king begins on e8. The king is the most important piece in chess.",
      fen: "4k3/8/8/8/8/8/8/4K3 w - - 0 1"
    },
    {
      id: 2,
      title: "King Movement",
      content:
        "The king moves one square in any direction: up, down, sideways, or diagonally.",
      fen: "8/8/8/8/4K3/8/8/8 w - - 0 1",
      shapes: arrows(["e4", "d5"], ["e4", "e5"], ["e4", "f5"], ["e4", "d4"], ["e4", "f4"], ["e4", "d3"], ["e4", "e3"], ["e4", "f3"])
    },
    {
      id: 3,
      title: "King Guidelines",
      content:
        "King guidelines: 1. Keep your king safe. 2. Do not move your king into check. 3. In the opening and middlegame, the king usually stays protected behind pawns. 4. In the endgame, the king becomes an active fighting piece. 5. Always look at enemy checks first.",
      fen: "8/8/8/8/4K3/8/3PPP2/8 w - - 0 1"
    }
  ],
  assessment: [
    {
      id: "q1",
      type: "mcq",
      question: "How many squares does a king usually move?",
      fen: "8/8/8/8/4K3/8/8/8 w - - 0 1",
      options: ["One square", "Two squares", "Like a knight", "Any number"],
      correctAnswer: "One square"
    }
  ]
};

export default lesson7_theking;

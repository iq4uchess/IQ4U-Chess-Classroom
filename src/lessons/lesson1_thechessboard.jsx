const lesson1_thechessboard = {
  meta: {
    id: "lesson-1",
    title: "THE CHESS BOARD",
    level: "Beginner",
    order: 1,
    passcode: "1234"
  },

  teaching: [
    {
      id: 1,
      title: "The Chessboard Itself",
      content:
        "The chessboard is where we play chess. It has 64 equal squares in 8 rows and 8 columns. Every move in chess happens on these squares.",
      fen: "8/8/8/8/8/8/8/8 w - - 0 1"
    },
    {
      id: 2,
      title: "Board Size and Structure",
      content:
        "The board has 64 squares. Columns go up and down. Rows go left and right. This grid helps us explain moves clearly.",
      fen: "8/8/8/8/8/8/8/8 w - - 0 1"
    },
    {
      id: 3,
      title: "Light and Dark Squares",
      content:
        "The board has light and dark squares in an alternating pattern. Two touching squares are never the same color. This color pattern is important in chess and you will use it more in later lessons.",
      fen: "8/8/8/8/8/8/8/8 w - - 0 1"
    },
    {
      id: 4,
      title: "Correct Board Orientation",
      content:
        "Set up the board so the bottom-right corner is a light square for each player. This helps us place the board correctly every time.",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: 5,
      title: "Directions on the Board",
      content:
        "On a chessboard, we can move in three main directions: up and down, left and right, and diagonal (corner to corner). For now, just learn these directions on the board.",
      fen: "8/8/8/8/8/8/8/8 w - - 0 1"
    },
    {
      id: 6,
      title: "Files (Vertical Columns)",
      content:
        "Files are the vertical columns. They are named with letters a to h, from White's left to right. File names always stay the same.",
      fen: "8/8/8/8/8/8/8/8 w - - 0 1"
    },
    {
      id: 7,
      title: "Ranks (Horizontal Rows)",
      content:
        "Ranks are the horizontal rows. They are numbered 1 to 8. Rank 1 is closest to White, and Rank 8 is closest to Black.",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: 8,
      title: "Square Naming System",
      content:
        "Each square has a name made from one letter and one number. Example: e4 means file e and rank 4. This gives every square its own name.",
      fen: "8/8/8/8/8/8/8/8 w - - 0 1"
    },
    {
      id: 9,
      title: "Diagonals",
      content:
        "A diagonal is a line of squares that touches corner to corner. Some diagonals are long and some are short. All squares on one diagonal are the same color.",
      fen: "8/8/8/8/8/8/8/8 w - - 0 1"
    },
    {
      id: 10,
      title: "The Center of the Board",
      content:
        "The center squares are d4, e4, d5, and e5. These are important squares in chess. For now, just learn where they are.",
      fen: "8/8/8/8/8/8/8/8 w - - 0 1"
    },
    {
      id: 11,
      title: "CHESS PIECES - STARTING POSITIONS",
      content:
        "Two Sides in Chess: Chess has two sides, White and Black. White pieces start at the bottom. Black pieces start at the top.\n\nPawns: Pawns stand in front of all other pieces. Each side has 8 pawns. White pawns start on a2, b2, c2, d2, e2, f2, g2, h2. Black pawns start on a7, b7, c7, d7, e7, f7, g7, h7. Pawns make a straight line.\n\nRooks: Rooks are corner pieces. Each side has 2 rooks. White rooks start on a1 and h1. Black rooks start on a8 and h8. Rooks always start in the corners.\n\nKnights: Knights stand next to the rooks. Each side has 2 knights. White knights start on b1 and g1. Black knights start on b8 and g8. Knights are beside the rooks.\n\nBishops: Bishops stand next to the knights. Each side has 2 bishops. White bishops start on c1 and f1. Black bishops start on c8 and f8. One bishop is on a light square and one bishop is on a dark square.\n\nQueen: Each side has 1 queen. The queen goes on her own color. White queen starts on d1. Black queen starts on d8. Remember: Queen on her own color.\n\nKing: Each side has 1 king. The king stands next to the queen. White king starts on e1. Black king starts on e8. The king is the most important piece.\n\nEasy Memory Line (Back Row): Rook - Knight - Bishop - Queen - King - Bishop - Knight - Rook.",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    }
  ],

  assessment: [
    {
      id: "q1",
      type: "mcq",
      question: "How many squares are there on a chessboard?",
      options: ["16", "32", "64", "100"],
      fen: "8/8/8/8/8/8/8/8 w - - 0 1",
      correctAnswer: "64"
    },
    {
      id: "q2",
      type: "mcq",
      question: "How many rows (ranks) are on a chessboard?",
      options: ["6", "7", "8", "10"],
      fen: "8/8/8/8/8/8/8/8 w - - 0 1",
      correctAnswer: "8"
    },
    {
      id: "q3",
      type: "mcq",
      question: "How many columns (files) are on a chessboard?",
      options: ["6", "7", "8", "9"],
      fen: "8/8/8/8/8/8/8/8 w - - 0 1",
      correctAnswer: "8"
    },
    {
      id: "q4",
      type: "mcq",
      question: "What colors are the squares on a chessboard?",
      options: ["Red and Blue", "Green and White", "Light and Dark", "Black only"],
      fen: "8/8/8/8/8/8/8/8 w - - 0 1",
      correctAnswer: "Light and Dark"
    },
    {
      id: "q5",
      type: "mcq",
      question: "What square color must be on the bottom-right corner?",
      options: ["Dark square", "Light square"],
      fen: "8/8/8/8/8/8/8/8 w - - 0 1",
      correctAnswer: "Light square"
    },
    {
      id: "q6",
      type: "mcq",
      question: "Files go in which direction?",
      options: ["Left to right", "Up and down", "Circle", "Zigzag"],
      fen: "8/8/8/8/8/8/8/8 w - - 0 1",
      correctAnswer: "Up and down"
    },
    {
      id: "q7",
      type: "mcq",
      question: "Ranks go in which direction?",
      options: ["Up and down", "Diagonal", "Left to right", "Round"],
      fen: "8/8/8/8/8/8/8/8 w - - 0 1",
      correctAnswer: "Left to right"
    },
    {
      id: "q8",
      type: "mcq",
      question: "Files are named using:",
      options: ["Numbers", "Colors", "Letters a to h", "Shapes"],
      fen: "8/8/8/8/8/8/8/8 w - - 0 1",
      correctAnswer: "Letters a to h"
    },
    {
      id: "q9",
      type: "mcq",
      question: "Ranks are named using:",
      options: ["Letters", "Numbers 1 to 8", "Colors", "Arrows"],
      fen: "8/8/8/8/8/8/8/8 w - - 0 1",
      correctAnswer: "Numbers 1 to 8"
    },
    {
      id: "q10",
      type: "mcq",
      question: "What does the square name \"e4\" mean?",
      options: ["Color only", "Row only", "One letter and one number", "Two letters"],
      fen: "8/8/8/8/8/8/8/8 w - - 0 1",
      correctAnswer: "One letter and one number"
    },
    {
      id: "q11",
      type: "square-selection",
      question: "Select the square e4.",
      fen: "8/8/8/8/8/8/8/8 w - - 0 1",
      correctSquares: ["e4"]
    },
    {
      id: "q12",
      type: "square-selection",
      question: "Select the square a1.",
      fen: "8/8/8/8/8/8/8/8 w - - 0 1",
      correctSquares: ["a1"]
    },
    {
      id: "q13",
      type: "square-selection",
      question: "Select the square h8.",
      fen: "8/8/8/8/8/8/8/8 w - - 0 1",
      correctSquares: ["h8"]
    },
    {
      id: "q14",
      type: "square-selection",
      question: "Select all square on the d-file.",
      fen: "8/8/8/8/8/8/8/8 w - - 0 1",
      correctSquares: ["d1", "d2", "d3", "d4", "d5", "d6", "d7", "d8"]
    },
    {
      id: "q15",
      type: "square-selection",
      question: "Select all square on rank 3.",
      fen: "8/8/8/8/8/8/8/8 w - - 0 1",
      correctSquares: ["a3", "b3", "c3", "d3", "e3", "f3", "g3", "h3"]
    },
    {
      id: "q16",
      type: "mcq",
      question: "A King is on the board. Which square is the King on?",
      options: ["c3", "d3", "e3", "d4"],
      fen: "8/8/8/8/3K4/8/8/8 w - - 0 1",
      correctAnswer: "d4"
    },
    {
      id: "q17",
      type: "mcq",
      question: "A Queen is placed near the center. Which square is the Queen on?",
      options: ["e4", "d5", "f4", "e5"],
      fen: "8/8/8/4Q3/8/8/8/8 w - - 0 1",
      correctAnswer: "e5"
    },
    {
      id: "q18",
      type: "mcq",
      question: "A Rook is on the left side of the board. Which square is the Rook on?",
      options: ["a4", "b4", "a5", "c4"],
      fen: "8/8/8/R7/8/8/8/8 w - - 0 1",
      correctAnswer: "a5"
    },
    {
      id: "q19",
      type: "mcq",
      question: "A Bishop is on a dark square. Which square is correct?",
      options: ["c2", "d3", "e4", "f5"],
      fen: "8/8/8/5B2/8/8/8/8 w - - 0 1",
      correctAnswer: "f5"
    },
    {
      id: "q20",
      type: "mcq",
      question: "A Knight is close to the top of the board. Which square is the Knight on?",
      options: ["g6", "f7", "h6", "g7"],
      fen: "8/6N1/8/8/8/8/8/8 w - - 0 1",
      correctAnswer: "g7"
    }
  ]
};

export default lesson1_thechessboard;

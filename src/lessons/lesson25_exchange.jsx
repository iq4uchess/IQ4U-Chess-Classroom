const lesson25_exchange = {
  meta: {
    id: "lesson-25",
    title: "Exchange",
    level: "Beginner",
    order: 25
  },
  teaching: [
  {
    "id": 1,
    "title": "Relative Value of Chess Pieces",
    "content": "In the previous lessons, Relative Value of Chess Pieces and Exchange of Pieces, you learned the value of each chess piece.\nThese values help us decide whether capturing or exchanging pieces is good or bad for us.\nBefore moving forward, let us revise the value of each chess piece.\n[[TABLE_0]]\n\n\nமுந்தைய lessons-ல் Relative Value of Chess Pieces மற்றும் Exchange of Pieces பற்றிப் படித்திருக்கிறீர்கள். ஒவ்வொரு chess piece-ன் Value என்ன என்பதையும் தெரிந்திருப்பீர்கள்.\nஇந்த Values, ஒரு piece-ஐ capture செய்வது அல்லது Exchange செய்வது நமக்கு நல்லதா இல்லையா என்பதை முடிவு செய்ய உதவும்.\nஅடுத்த topic-க்குப் போவதற்கு முன், ஒவ்வொரு chess piece-ன் Value-ஐயும் மீண்டும் பார்க்கலாம்.",
    "fen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    "tables": [
      {
        "headers": [
          "Chess Piece",
          "Value"
        ],
        "rows": [
          [
            "Queen",
            "9"
          ],
          [
            "Rook",
            "5"
          ],
          [
            "Bishop",
            "3"
          ],
          [
            "Knight",
            "3"
          ],
          [
            "Pawn",
            "1"
          ]
        ]
      }
    ]
  },
  {
    "id": 2,
    "title": "Basic Rules for Winning Material Through Exchanges",
    "content": "To find out whether we can win material through a series of exchanges on a particular square, follow these three steps:\nCount how many of your pieces are attacking that square.\nCount how many of your opponent's pieces are defending that square.\nIf your attacking pieces are one more than your opponent's defending pieces, you may be able to win material on that square.\nBut remember, the number of attacking and defending pieces is not the only thing we should check.\nWe must also consider the value of the pieces involved in the exchange.\nLet us understand this with two examples.\n\nஒரு குறிப்பிட்ட square-ல் தொடர்ச்சியான Exchanges மூலம் material வெல்ல முடியுமா என்பதைக் கண்டுபிடிக்க, இந்த மூன்று படிகளைப் பின்பற்றுங்கள்.\nஅந்த square-ஐ attack செய்யும் உங்கள் pieces எத்தனை என்று எண்ணுங்கள்.\nஅந்த square-ஐ defend செய்யும் opponent-ன் pieces எத்தனை என்று எண்ணுங்கள்.\nஉங்கள் attacking pieces எண்ணிக்கை, opponent-ன் defending pieces எண்ணிக்கையைவிட ஒன்று அதிகமாக இருந்தால், அந்த square-ல் material வெல்ல வாய்ப்பு இருக்கலாம்.\nஆனால், attacking மற்றும் defending pieces எண்ணிக்கையை மட்டும் பார்த்து Exchange-ஐ முடிவு செய்யக்கூடாது.\nExchange-ல் ஈடுபடும் pieces-ன் Value-ஐயும் கணக்கில் எடுத்துக்கொள்ள வேண்டும்.\nஇதை இரண்டு உதாரணங்கள் மூலம் புரிந்துகொள்வோம்.",
    "fen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
  },
  {
    "id": 3,
    "title": "Example 1: Bad Exchange",
    "content": "In Diagram 1, Black's Queen on d6 and Rook on d8 are both attacking White's Pawn on d4.\nSo, Black is attacking the d4 Pawn with two pieces.\nBut White's Rook on d1 is the only piece defending that Pawn.\nShould Black capture the Pawn on d4?\nNo! It would be a bad exchange for Black.\nThe moves would be:\n[[TABLE_0]]\nAfter these moves:\nBlack loses the Queen (9 points).\nWhite loses the Rook (5 points) and Pawn (1 point).\nMaterial Calculation:\nBlack loses = 9 points\nWhite loses = 6 points\nBlack's total loss = 3 points\nBlack tried to win a Pawn but ended up losing the Queen.\nTherefore, Black should not capture the Pawn. It is a bad exchange because Black loses 3 points of material.\n\nDiagram 1-ல், d6-ல் உள்ள Black-ன் Queen-மும் d8-ல் உள்ள Rook-மும் d4-ல் உள்ள White-ன் Pawn-ஐ attack செய்கின்றன.\nஅதாவது, Black-ன் இரண்டு pieces d4 Pawn-ஐ attack செய்கின்றன.\nஆனால், d1-ல் உள்ள White-ன் Rook மட்டுமே அந்த Pawn-ஐ defend செய்கிறது.\nBlack, d4-ல் உள்ள Pawn-ஐ capture செய்யலாமா?\nகூடாது! இது Black-க்கு ஒரு மோசமான Exchange.\nஇந்த Exchange-ல் பின்வரும் moves நடக்கும்:\nஇந்த moves முடிந்த பிறகு:\nBlack-ன் Queen (9 points) இழக்கப்படும்.\nWhite-ன் Rook (5 points) மற்றும் Pawn (1 point) இழக்கப்படும்.\nMaterial கணக்கீடு:\nBlack இழப்பது = 9 points\nWhite இழப்பது = 6 points\nBlack-ன் மொத்த இழப்பு = 3 points\nBlack ஒரு Pawn-ஐ வெல்ல முயன்று, அதற்குப் பதிலாகத் தனது Queen-ஐ இழக்கிறது.\nஎனவே, Black அந்த Pawn-ஐ capture செய்யக்கூடாது. இந்த Exchange-ல் Black 3 points material இழக்கிறது.",
    "fen": "3r2k1/pp2npp1/1r1qp2p/8/3P4/1BR3P1/PP3P1P/3RQ1K1 b - - 0 1",
    "tables": [
      {
        "headers": [
          "Move No.",
          "White",
          "Black"
        ],
        "rows": [
          [
            "1.",
            "—",
            "Qxd4?"
          ],
          [
            "2.",
            "Rxd4",
            "Rxd4"
          ]
        ]
      }
    ],
    "shapes": [
      {
        "orig": "d4",
        "brush": "red"
      }
    ]
  },
  {
    "id": 4,
    "title": "Example 2: Good Exchange",
    "content": "Now, let us change the positions of Black's Queen and Rook as shown in Diagram 2.\nCan Black capture the Pawn on d4 this time?\nYes! This time, it is a good exchange for Black.\nThe moves would be:\n[[TABLE_0]]\nAfter these moves:\nBlack loses the Rook (5 points).\nWhite loses the Rook (5 points) and Pawn (1 point).\nMaterial Calculation:\nBlack loses = 5 points\nWhite loses = 6 points\nBlack's material gain = 1 point\nBlack exchanges the Rook for White's Rook and also wins the Pawn.\nTherefore, Black gains 1 point of material through this exchange.\n\nஇப்போது Diagram 2-ல் காட்டியபடி Black-ன் Queen மற்றும் Rook இருக்கும் இடங்களை மாற்றிப் பாருங்கள்.\nஇந்த நிலையில் Black, d4-ல் உள்ள Pawn-ஐ capture செய்யலாமா?\nஆம்! இந்த முறை Black-க்கு இது நல்ல Exchange.\nஇந்த Exchange-ல் பின்வரும் moves நடக்கும்:\nஇந்த moves முடிந்த பிறகு:\nBlack-ன் Rook (5 points) இழக்கப்படும்.\nWhite-ன் Rook (5 points) மற்றும் Pawn (1 point) இழக்கப்படும்.\nMaterial கணக்கீடு:\nBlack இழப்பது = 5 points\nWhite இழப்பது = 6 points\nBlack-ன் material gain = 1 point\nBlack, White-ன் Rook-ஐ Exchange செய்து, கூடவே White-ன் Pawn-ஐயும் வெல்கிறது.\nஎனவே, இந்த Exchange மூலம் Black 1 point material advantage பெறுகிறது.",
    "fen": "3q2k1/pp2npp1/1r1rp2p/8/3P4/1BR3P1/PP3P1P/3RQ1K1 b - - 0 1",
    "tables": [
      {
        "headers": [
          "Move No.",
          "White",
          "Black"
        ],
        "rows": [
          [
            "1.",
            "—",
            "Rxd4!"
          ],
          [
            "2.",
            "Rxd4",
            "Qxd4"
          ]
        ]
      }
    ],
    "shapes": [
      {
        "orig": "d4",
        "brush": "red"
      }
    ]
  },
  {
    "id": 5,
    "title": "Practice Positions",
    "content": "Now you have learned how to calculate the value of pieces and decide whether an exchange is good or bad.\nBefore capturing an opponent's piece, you should always check the attacking pieces, defending pieces and the value of the pieces involved.\nLet us test your understanding with the following some positions.\nFor each position, find the answers to these questions:\nHow many pieces are attacking the target square?\nHow many pieces are defending that square?\nIs the exchange good or bad?\nWho gains material after the exchange?\nRemember: Always calculate the value of the pieces before making an exchange. A capture may look good, but it can sometimes lead to a material loss.\n\nஇப்போது pieces-ன் Value-ஐக் கணக்கிடுவதும், ஒரு Exchange நல்லதா கெட்டதா என்று முடிவு செய்வதும் உங்களுக்குத் தெரியும்.\nOpponent-ன் piece-ஐ capture செய்வதற்கு முன், attacking pieces, defending pieces மற்றும் Exchange-ல் ஈடுபடும் pieces-ன் Value ஆகியவற்றை எப்போதும் சரிபார்க்க வேண்டும்.\nஇப்போது கீழே உள்ள positions மூலம் உங்கள் புரிதலைச் சோதிப்போம்.\nஒவ்வொரு position-க்கும் இந்தக் கேள்விகளுக்குப் பதில் சொல்லுங்கள்:\nTarget square-ஐ எத்தனை pieces attack செய்கின்றன?\nஅந்த square-ஐ எத்தனை pieces defend செய்கின்றன?\nஇந்த Exchange நல்லதா கெட்டதா?\nExchange முடிந்த பிறகு யாருக்கு material advantage கிடைக்கும்?\nநினைவில் கொள்ளுங்கள்: ஒரு piece-ஐ capture செய்வதற்கு முன் அதன் Value-ஐ எப்போதும் கணக்கிடுங்கள். பார்ப்பதற்கு நல்லதாகத் தோன்றும் capture, சில நேரங்களில் material இழப்பில் முடியலாம்.",
    "fen": "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
  }
],
  assessment: [
  {
    "id": "q1",
    "type": "pgn",
    "question": "How will you capture on e5?\n\nInstruction: Move based question.",
    "fen": "r2qkb1r/1pp2ppp/p1bp1n2/4p3/3PP3/2N2N2/PPP2PPP/R1BQ1RK1 w kq - 0 1",
    "correctMoves": [

      "dxe5"
    ],
    "shapes": [
      {
        "orig": "e5",
        "brush": "red"
      }
    ]
  },
  {
    "id": "q2",
    "type": "pgn",
    "question": "White wants to capture on f5. Which is the best choice?\n\nInstruction: Move based question.",
    "fen": "2rqr1k1/pp1b2pp/2nbp3/3N1nP1/3P4/3Q1N1B/PP5P/R1B2R1K w - - 0 1",
    "correctMoves": [
      "Bxf5"
    ],
    "shapes": [
      {
        "orig": "f5",
        "brush": "red"
      }
    ]
  },
  {
    "id": "q3",
    "type": "pgn",
    "question": "Of the 3-possible captures, which is best for Black?\n\nInstruction: Move based question.",
    "fen": "rnbQ1rk1/ppp2pbp/5np1/4p3/2P1P3/2N2N1P/PP3PP1/R1B1KB1R b KQ - 0 1",
    "correctMoves": [
      "Rxd8"
    ],
    "shapes": [
      {
        "orig": "e4",
        "brush": "red"
      },
      {
        "orig": "d8",
        "brush": "red"
      },
      {
        "orig": "h3",
        "brush": "red"
      }
    ]
  },
  {
    "id": "q4",
    "type": "pgn",
    "question": "How will you re-capture on c3?\n\nInstruction: Move based question.",
    "fen": "r1bqk2r/1ppp1ppp/p7/4P3/Bb1Q4/2n5/PPP2PPP/R1B1K2R w KQkq - 0 1",
    "correctMoves": [
      "bxc3"
    ],
    "shapes": [
      {
        "orig": "c3",
        "brush": "red"
      }
    ]
  },
  {
    "id": "q5",
    "type": "pgn",
    "question": "Black wants to re-capture on f7. Which is the best choice?\n\nInstruction: Move based question.",
    "fen": "r3kb1r/pppq1Bpp/2np3n/4p1N1/4P1b1/1QP5/PP1P1PPP/RNB1K2R b KQkq - 0 1",
    "correctMoves": [
      "Nxf7"
    ],
    "shapes": [
      {
        "orig": "f7",
        "brush": "red"
      }
    ]
  },
  {
    "id": "q6",
    "type": "pgn",
    "question": "How will you capture on d5?\n\nInstruction: Move based question.",
    "fen": "rnbq1rk1/pp3ppp/4pn2/2bp4/2P2B2/2N1P3/PP3PPP/2RQKBNR w K - 0 1",
    "correctMoves": [
      "cxd5"
    ],
    "shapes": [
      {
        "orig": "d5",
        "brush": "red"
      }
    ]
  },
  {
    "id": "q7",
    "type": "pgn",
    "question": "Move a White chessman attacking Black's Pawn on d4 to capture it.\n\nInstruction: Move based question.",
    "fen": "r2r2k1/p3qpp1/1Pn1bb1p/8/3p4/2N1PNP1/PP1Q1PBP/3RK2R w K - 0 1",
    "correctMoves": [
      "exd4"
    ],
    "shapes": [
      {
        "orig": "d4",
        "brush": "red"
      }
    ]
  },
  {
    "id": "q8",
    "type": "pgn",
    "question": "Move the White Knight to capture Black's Pawn on d5. Notice which Black pieces are defending it.\n\nInstruction: Move based question.",
    "fen": "r1b1r1k1/1pb2ppp/p1nq1n2/3p4/8/1PNQPN2/PB2BPPP/R2R2K1 w - - 0 1",
    "correctMoves": [
      "Nxd5"
    ],
    "shapes": [
      {
        "orig": "d5",
        "brush": "red"
      }
    ]
  }
]
};

export default lesson25_exchange;

const lesson8 = {
  meta: {
    id: "lesson-8",
    title: "THEOPENING",
    level: "Beginner",
    order: 8
  },

  teaching: [
    {
      id: 1,
      title: "Introduction — What the Opening Is",
      content:
        "WHAT IT MEANS\nThe opening is the first part of the game, roughly moves 1 to 15. In this stage you are not trying to win yet. You are trying to get your army ready.\nOnly three jobs: (1) control the center, (2) bring your pieces into play, (3) make your king safe by castling.\nThe center means the four squares d4, e4, d5 and e5.\n\nWHY\nA piece in the middle attacks many squares and can jump to either side fast. A piece at the edge attacks very little and takes many moves to travel. So the opening is really a race: who finishes the ready job first?\nAlso these rules are not laws. They are good habits. Sometimes a strong move breaks a rule on purpose — but only when you have a reason.\n\nHOW TO SAY IT IN CLASS\nIn the opening you are not fighting yet. You are parking your army in the best spots. Whoever parks first gets to choose the fight.\n\nASK\nWhat are the four center squares? (Answer: d4, e4, d5, e5)",
      fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
    },
    {
      id: 2,
      title: "Rule 1 — Control the center!",
      content:
        "WHAT IT MEANS\nFight for the middle squares. Put pawns and pieces where they attack or cover d4, e4, d5, e5. Do this from the very first move.\n\nWHY\nCount the squares a piece attacks:\n- A knight on a corner square attacks 2 squares. On a center square it attacks 8.\n- A bishop on a1 attacks 7 squares. On a center square it attacks 13.\n- A queen on a center square attacks 27 squares; on a corner only 21.\nSame piece, same board — 4 times more power in the middle.\nThe second reason is travel time. From the center one move reaches either side of the board. From the wing many moves are needed. So if you own the center, you can attack kingside or queenside first, and your opponent is always late. Attacking from the flanks is usually harder and takes more time.\n\nHOW TO SAY IT IN CLASS\nThe center is the high ground. Whoever stands on the hill can see both valleys.\n\nCOMMON MISTAKE\nPlaying moves like a3, h3, b3 in the opening — they control edge squares only.\n\nASK\nHow many squares does a knight on a1 attack? On e4? (Answer: 2 and 8.)",
      fen: "rnbqkbnr/ppp2ppp/8/3pp3/3PP3/8/PPP2PPP/RNBQKBNR w KQkq d6 0 3"
    },
    {
      id: 3,
      title: "Rule 2 — Put one or two pawns in the center",
      content:
        "WHAT IT MEANS\nStart with the d-pawn or the e-pawn two squares forward: 1.e4 or 1.d4. With Black, answer 1.e4 with 1...e5, and 1.d4 with 1...d5. These are the safe, standard replies.\n\nWHY\nPawns in the center do two things at once.\nFirst, they occupy the strongest squares and take away the best squares from enemy pieces — no enemy knight can sit on d4 or e4 if your pawn owns it.\nSecond, they open doors for your own pieces. Your king's bishop and queen start behind pawns on the back rank; when the e-pawn or d-pawn jumps forward, those lines open immediately. A pawn on e4 opens the f1-a6 diagonal. A pawn on d4 opens the c1-h6 diagonal.\nIf you can safely get BOTH d4 and e4 with White, you probably have a big advantage — your pawns cover eight center squares and Black has nothing to stand on. That is why you should fight back, not just let it happen.\n\nHOW TO SAY IT IN CLASS\nCenter pawns are the two guards you post in the middle of the room. And while they walk there, they also open the door for your bishops.\n\nASK\nWhy is 1.e4 better than 1.h4? Give two reasons. (Answer: it takes a center square and opens the f1 bishop and queen.)",
      fen: "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2"
    },
    {
      id: 4,
      title: "Rule 3 — Develop your pieces quickly and well",
      content:
        "WHAT IT MEANS\nDevelop means move a piece off the back rank to a square where it does work — helping to fight for the center. Do this early and do it well.\n\nWHY\nChess is a fight between two armies, and only the soldiers who are on the field can fight. The pieces still sitting on the back rank contribute nothing: zero attacked squares, zero defense. In this position White has the knight on f3 and the bishop on c4 — two real attackers. Black has nothing out. If a fight starts right now, it is 2 against 0, not 2 against 1. That is why the player whose pieces are ready for action sooner gets to decide the course of the game — he chooses when and where the fight begins.\nQuickly AND well matters too: a piece developed to a passive square is out of the back rank but still useless.\n\nHOW TO SAY IT IN CLASS\nA piece on the back rank is a bench player. Develop it and it becomes a team-mate.\n\nASK\nCount the pieces off the back rank for both sides. Who decides the next fight? (Answer: White 2, Black 0.)",
      fen: "rnbqkbnr/ppp2ppp/3p4/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 1 3"
    },
    {
      id: 5,
      title: "Rule 4 — Develop pieces by attacking",
      content:
        "WHAT IT MEANS\nWhenever you can, make a developing move that also creates a threat. Attack something while your piece arrives on its good square.\n\nWHY\nEvery move is one unit of time. Your opponent must spend a unit of time on whatever you threaten: move the attacked piece, defend it, or block it. That unit of time is called a tempo. So one move does two jobs for you (develop + gain a threat) but only one job for the opponent (react) — and his next developing move is delayed. Freezing him while you develop is how you get ahead without any tactics.\nIn the example 2.Nf3 develops the knight and attacks the e5 pawn, which Black only just put there. Black now must spend attention on e5. And 3.Bb5 develops the bishop and immediately attacks the c6 knight that defends e5 — double pressure on the same point.\n\nHOW TO SAY IT IN CLASS\nDon't knock politely. Enter the room and point at something at the same time.\n\nASK\nName a move for White that develops a piece and attacks a pawn in one move. (Answer: 2.Nf3, hitting e5.)",
      fen: "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3"
    },
    {
      id: 6,
      title: "Rule 5 — Do not bring out the other pawns early",
      content:
        "WHAT IT MEANS\nDo not push the a-, h-, b-, g-, f- pawns early without a reason. The c- and f-pawns are useful for fighting for the center — but be very careful with the f-pawn. If you move it before you castle, you can be checkmated in the opening.\n\nWHY\nTwo separate reasons.\n(1) Pawns cannot move backward. A pawn move is permanent. Side pawns open lines and weaken squares but they do not fight for the center and they do not develop a piece. So each early side-pawn move is time spent and weakness gained — a bad trade in the opening.\n(2) The f-pawn is special, because it is the only pawn sitting in front of your king's shelter while your king is still on e1. The diagonal e1-h4 (for Black: e8-h5) is the king's most dangerous street. Move the f-pawn and that diagonal opens toward your own king. In the example 1.f4 e6 2.g4?? Black plays 2...Qh4# immediately: the queen lands on h4 and the king on e1 has no escape because his own f-pawn has left f2. Same mate by Fool's Mate: 1.f3 e5 2.g4 Qh4#. Two careless pawn moves, mate on move 3.\nGM Ben Finegold likes to say: F stands for Forget About It! Never move your f-pawn!\n\nHOW TO SAY IT IN CLASS\nA pawn move is a decision you can never take back. The f-pawn is the brick in front of your king's window — don't pull it out before the king moves inside.\n\nASK\nBlack to play after 1.f4 e6 2.g4. What is the move and why does it finish the game? (Answer: 2...Qh4# — f2 and the e1-h4 diagonal are open, king has no flight square, nothing can block or capture.)",
      fen: "rnbqkbnr/pppp1ppp/4p3/8/5PP1/8/PPPPP2P/RNBQKBNR b KQkq g3 0 2"
    },
    {
      id: 7,
      title: "Rule 6 — Knights before bishops",
      content:
        "WHAT IT MEANS\nBring out the knights first, toward the center — to c3, f3, c6 or f6. Those are usually the best squares. Keep knights away from the edges and corners: knights on the rim are grim.\n\nWHY\nThe reason is information, not taste. A knight has one clearly best home in the opening: c3/f3/c6/f6. It supports the center, attacks center squares, and can jump forward later. So you can play the move immediately, no thinking needed.\nA bishop is a long-range piece, and its best square depends on what happens next — where the pawns go, where the enemy pieces stand, whether the center closes. A bishop developed to a good-looking square can be hit later by a pawn with tempo (for example ...b5 chasing a bishop on c4). So waiting one or two moves for the bishop is usually free, while waiting for the knight costs time.\nAlso, knights are short-range. They need to be near the middle to matter. The knight on d4 attacks 8, the knight on a1 attacks only 2. Same piece, four times less useful.\n\nHOW TO SAY IT IN CLASS\nKnights first, because you already know where they go. Bishops after, because you need to see the pawn structure first. And never send a knight to the edge.\n\nASK\nBoth knights are on the same board. Which one is worth more and why? (Answer: the one on d4 — 8 squares vs 2.)",
      fen: "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3"
    },
    {
      id: 8,
      title: "Rule 7 — Then bring out the bishops, to the 3rd, 4th or 5th rank",
      content:
        "WHAT IT MEANS\nAfter the knights are out, develop the bishops to the 3rd, 4th or 5th rank — squares like c4, b5, d3, g5 for White, c5, b4, d6, g4 for Black.\n\nWHY\nA bishop on the 2nd rank (like f1 or c1) is still blocked by pawns and controls nothing important. A bishop on the back rank controls nothing. But once it steps to the 3rd-5th rank it is looking across the whole board, because bishops are long-range pieces: they do not need to walk forward like knights — they see across from where they stand. One move is enough to make a bishop a real piece.\nSecond point: aim the bishop at something valuable. On c4 it eyes f7, the weakest square in Black's camp (only the king defends it). On b5 it pins or pressures a knight. On g5 it eyes the queen and the f6 knight. A bishop on the 4th or 5th rank that stares at a real target is doing work every single move.\nWatch out: do not put a bishop where a pawn can chase it for free tempo. That is why you play knights before bishops and check your target first.\n\nHOW TO SAY IT IN CLASS\nBishops are snipers. They don't need to be close — they just need a clear road. Put them on the 3rd, 4th or 5th rank pointing at something.\n\nASK\nWhere does a bishop attack f7 in one move from? (Answer: c4, on the a2-g8 diagonal.)",
      fen: "r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4"
    },
    {
      id: 9,
      title: "Rule 8 — Castle early",
      content:
        "WHAT IT MEANS\nCastle as soon as you legally can, usually within the first 5-10 moves.\n\nWHY\nCastling is the only move in chess that does two development jobs at the same time: the king reaches safety in the corner and a rook is brought to the center-side of the board and connected with the other rook. One move, two pieces.\nThe king is in danger in the center because center files open up when pawns get exchanged; an open e-file or d-file points straight at e1. On g1 the king hides behind three pawns (f2, g2, h2).\nKingside castling is easier and slightly better. Easier: only two pieces stand between the king and the corner — the king's bishop and the king's knight — so with 3.Bc4 and 2.Nf3 out, O-O is ready. Safer: the king ends further from the center, away from the open lines.\nThat is exactly why you should develop the king's bishop and king's knight BEFORE the queen's bishop and queen's knight — you remove the two blockers first, so you can castle whenever you want.\n\nHOW TO SAY IT IN CLASS\nCastle is one move but it is two pieces. And the further your king is from the crowded middle, the safer he is.\n\nASK\nWhich two pieces must move before White can castle kingside? (Answer: the f1 bishop and the g1 knight.)",
      fen: "r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQ1RK1 w kq - 6 5"
    },
    {
      id: 10,
      title: "Rule 9 — Try to prevent your opponent from castling",
      content:
        "WHAT IT MEANS\nTwo ways to deny castling: (a) put the king in check when he has nothing to block with, or (b) trade queens early so the enemy king must recapture.\nAlso try to create a check line — a line the enemy king is not allowed to cross while castling.\n\nWHY\nCastling is not only king safety — it is also a rook-developing move. If you take it away, your opponent keeps both problems at once: a king stuck in the center and rooks still on the back rank, unconnected. A king that cannot castle must walk into the middlegame on e1/e8 and becomes a target.\nWhy the queen trade works: after 4.Qxd8+ the black king is the only piece that can capture on d8. If he does, he has moved — and once a king moves, castling rights are gone forever. So you did not just win a queen trade; you permanently changed Black's structure.\nWhy a check line works: castling is illegal if the king starts in check, passes through a square that is attacked, or lands on a square that is attacked. So a bishop on the a3-f8 line attacks f8 — the landing square of kingside castling — and Black simply cannot castle until that bishop is dealt with.\n\nHOW TO SAY IT IN CLASS\nIf you can't beat the king, keep him in the middle. A king with no castle has no shelter and no rooks.\n\nASK\nBlack's king has moved to d8. Name two things he has lost. (Answer: castling forever, and the king is exposed in the center.)",
      fen: "rnbk1bnr/ppp2ppp/8/4P3/4p3/8/PPP2PPP/RNB1KBNR w KQ - 0 5"
    },
    {
      id: 11,
      title: "Rule 10 — Do not move the pawns shielding your king",
      content:
        "WHAT IT MEANS\nAfter you castle, leave f2, g2, h2 (or f7, g7, h7) alone as long as possible. They are the king's bodyguards. But if pressure builds up, you may have to push one pawn to give the king an escape door. When you do, try not to move the bishop's pawn (the f-pawn).\n\nWHY\nThe shield works because pawns control squares in front of them. With pawns on f2, g2, h2 the king on g1 is protected by 4 squares each: those pawns stop every enemy piece from landing next to him. A pawn move removes those guards permanently (pawns cannot move backward), and the squares left behind can never be closed again — they become holes. An enemy knight or bishop that settles on a hole in front of your king is worth a whole piece in an attack.\nWhy avoid the f-pawn specifically: f2/f3 sits on the long diagonal that runs from the center to your king's square. Push it and you open the path of the enemy bishop and queen straight to h1/h2. That is the same idea as the f-pawn warning in Rule 5.\nWhy push at all sometimes: the king can be mated on his own back rank if the shield is fully closed. A quiet h2-h3 (called making luft, air) gives him a flight square. So the decision is: push only what pressure forces you to push, prefer the h-pawn, and never the f-pawn.\n\nHOW TO SAY IT IN CLASS\nThe three pawns in front of your king are his bodyguards. You can send one bodyguard away, but you can never call him back.\n\nASK\nWhich shield pawn is the most dangerous to move, and why? (Answer: the f-pawn — it opens the diagonal from the center to the king.)",
      fen: "r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 2 7"
    },
    {
      id: 12,
      title: "Rule 11 — Do not move your queen out too early",
      content:
        "WHAT IT MEANS\nKeep the queen at home until your minor pieces are developed. No queen adventures without a good reason.\n\nWHY\nThe queen is the strongest piece, so she can win almost anything. But that is the trap: the queen is too valuable to be chased, and every less-valuable piece can attack her. An attack on the queen is free time for the attacker, because the queen must move again. So each early queen move can give your opponent a developing move for free — the exact opposite of Rule 4.\nCount the five moves in the example:\n2.Qg4 (queen) / 2...Nf6 (develops + attacks queen)\n3.Qf5 (queen) / 3...d5 (center)\n4.Qf3 (queen) / 4...Bg4 (develops + attacks queen)\n5.Qb3 (queen) / 5...normal developing move\nResult after 5 moves: White pieces developed = 0. Black minor pieces developed = 2 (knight f6, bishop g4) plus a center pawn. White spent 4 of 5 moves with one piece.\nWorse, the queen on g4 blocks nothing important — and if she ever gets trapped, you lose the game on the spot. The rule is not never use the queen. It is: bring the queen out after the knights and bishops are developed, because then she has support and real targets.\n\nHOW TO SAY IT IN CLASS\nThe queen is a taxi. Send her out early and everyone hails her and she spends the whole game driving — while your other pieces are still at home.\n\nASK\nHow many pieces has White developed after 5.Qb3? How many does Black have? (Answer: White 0, Black 2.)",
      fen: "rn1qkb1r/ppp2ppp/5n2/3pp3/4P1b1/5Q2/PPPP1PPP/RNB1KBNR w KQkq - 2 5"
    },
    {
      id: 13,
      title: "Rule 12 — Do not block your own pieces",
      content:
        "WHAT IT MEANS\nDo not place your own pawns so that your own pieces cannot move. In particular, do not push the d- or e-pawn only ONE square (to d3, e3, d6 or e6) if your bishop lives on that same color — it will be sealed in. A bishop trapped by its own pawns is called a bad bishop. Strong attacks are usually impossible in cramped positions.\n\nWHY\nA bishop moves only on one color. So a bishop's value depends entirely on whether its own-colored squares are free. Pawns fixed on the bishop's color become walls.\nNow look at the board: after 1.e4 e6 2.d4 d5, Black's pawn chain sits on light squares (e6 and d5 are both light). His c8 bishop is a light-square bishop, and its only road (c8-d7-e6-f5-g4-h3) is blocked by its own e6 pawn, and the other road (c8-b7-a6) is blocked by the b7 pawn. That bishop is a spectator: it cannot reach any useful square.\nCompare this with your own extra knight — except this knight is stuck behind a wall forever. Meanwhile the White bishops are free because the White pawns are on dark squares (d4, e4 are dark).\nCramping works against whole pieces too, not only bishops: pawns on d3 and e3 lock the c1 bishop (dark-square) and the f1 bishop (light-square). That is why one-square pawn pushes are suspect in the opening — they use tempo AND hurt a piece.\nFinally, cramped positions lose because you cannot send pieces to the spot where you want to attack: three pieces cannot occupy two squares.\n\nHOW TO SAY IT IN CLASS\nDon't build your own fence. If your bishop can't walk on its own color squares, it isn't a bishop — it's a pawn with a hat.\n\nASK\nWhich black bishop is bad after 1.e4 e6 2.d4 d5, and which pawns are responsible? (Answer: the c8 bishop; its own e6 and d5 pawns, because they are on light squares.)",
      fen: "rnbqkbnr/ppp2ppp/4p3/3p4/3PP3/8/PPP2PPP/RNBQKBNR w KQkq d6 0 3"
    },
    {
      id: 14,
      title: "Rule 13 — Move each piece only once during development",
      content:
        "WHAT IT MEANS\nDuring development, move each piece one time only. It is better to bring out a new piece than to move an already-developed piece to a slightly nicer square. Finish getting the back rank pieces out first.\nTwo exceptions: FREEBIES (you can simply take an enemy piece for free) and SURVIVAL (your piece would be captured if it stays).\n\nWHY\nTime is the same for both sides: one move each. Development is measured by how many of your pieces are on active squares, not how nice each square is. A piece on a good square is worth about one unit of development. A second piece brought out is another unit. So moving a developed piece to a slightly better spot usually buys less than one unit — while a new piece buys a full unit. Two small improvements of one piece are almost never worth one whole piece left at home.\nLook at board B: the knight went Nf3-g5-f3, three moves for one knight, and Black gained ...h6 and ...Nf6 in that time. White spent 2 tempi for zero extra development. That is exactly how a lead is thrown away.\nThe two exceptions are real: a free piece is worth three tempi, so take it; and a piece that would be captured must move, so move it.\n\nHOW TO SAY IT IN CLASS\nGet everybody on the field first. Then move your best player to a better position. Don't re-position one player while three are still in the dressing room.\n\nASK\nWhite played Nf3, Ng5, Nf3. Black played h6 and Nf6. Who got ahead and by how much? (Answer: Black, by about two tempi.)",
      fen: "r1bqk2r/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 0 6"
    },
    {
      id: 15,
      title: "Rule 14 — When is the opening finished?",
      content:
        "WHAT IT MEANS\nThe opening is finished when your ROOKS ARE CONNECTED — that is, after you have castled and developed at least two of your minor pieces (some say all four). When the rooks are connected, you are in the middlegame.\n\nWHY\nThe rooks are the last pieces to come alive, because they start in the corners behind knight, bishop and queen. Connected means the two rooks stand on the same rank with nothing in between, so they defend each other and can double on a file.\nThat condition is a perfect checklist, because you can only reach it if you have already done all three opening jobs:\n(a) you castled, so the king is safe and one rook is already in play;\n(b) your bishops and knights are off the back rank (they were the blockers), so the minor pieces are developed;\n(c) your queen moved forward, which normally only happens after the bishops and knights are out — so nothing is left in the way.\nSo rooks connected is not an opinion, it is a proof that your army is ready. In the illustrated board: king on g1 castled, knights on f3/d2, bishop on c4, queen on e2 — the a1 and f1 rooks see each other. White's army is complete, so now the real fight starts.\nPractical use: while your rooks are NOT connected, you are still developing. Attacking then is usually a mistake, because half your army is not on the field.\n\nHOW TO SAY IT IN CLASS\nShake hands with your opponent's plan only when your two rooks can shake hands with each other.\n\nASK\nAre these rooks connected? What tells you the opening is over?",
      fen: "r1b2rk1/ppp2pp1/2np1q1p/2b1p3/2B1P3/3P1N2/PPPNQPPP/R4RK1 b - - 3 9"
    },
    {
      id: 16,
      title: "Rule 15 — Take a center pawn safely",
      content:
        "WHAT IT MEANS\nA center pawn is a special pawn. If you can capture one without losing material or getting mated, take it — it is usually worth the risk.\n\nWHY\nNot all pawns are equal. A center pawn is worth more than its one point because of the space and squares it controls: it takes away the four or six best outposts from the enemy pieces. When you capture it, three things happen at once:\n(1) you gain a material pawn;\n(2) you destroy the enemy's control of the middle squares — their pieces are suddenly welcome on d4/e4/d5/e5 again;\n(3) you open a file or diagonal for your own pieces.\nThat is why the position changes character after 7...Nxe4: Black's knight now sits on the fourth-rank center with a real pawn, and White's whole pawn construction in the middle is broken.\nWhy the word SAFELY matters: taking a center pawn usually costs time (your piece lands on a square that can be hit by enemy pawns or pieces, and you are one move behind in development). In the example the knight on e4 can be attacked later by f3 or hit by a bishop, so Black must be ready to defend it or bring it back. So the rule is a judgement call: material + space + open lines > the time you lose.\nThe same rule works in reverse — do not hand your center pawn over for free, and if your opponent grabs it carelessly, punish it with development.\n\nHOW TO SAY IT IN CLASS\nA center pawn is not one point. It is one point plus the four squares in front of it. If you can take it and stay safe, take it.\n\nASK\nAfter 7...Nxe4, what three things did Black gain — and what did he risk? (Answer: a pawn, control of the center, open lines; risk = the knight can be chased and he spent a tempo.)",
      fen: "r1bqk2r/pppp1ppp/2n2n2/8/1bBPP3/2N2N2/PP3PPP/R1BQK2R b KQkq - 2 7"
    }
  ],

  assessment: []
};

export default lesson8;
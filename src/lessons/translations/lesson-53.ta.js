/* Tamil translation module for lesson-53 (canonical English base:
 * src/lessons/lesson53_kingcentre.jsx). Text-only; ids/FEN/logic stay in base.
 * Teaching sections are mapped to the 18 canonical page ids (the supplied
 * script merges Steps 1-5 under one heading and splits the escape/convert
 * page; content is distributed across pages 6-8 and 16 without rewriting). */
export default {
  meta: { title: "நடுவில் நிற்கும் ராஜா" },
  teaching: {
    1: {
      title: "Introduction",
      content: `இன்னைக்கு நாம் Chess-ல் ஒரு முக்கியமான attacking concept பற்றித் தெரிந்துகொள்ளப் போகிறோம். அதனுடைய பெயர் The King Left in the Centre.

Lesson ஆரம்பிப்பதற்கு முன்னாடி ஒரு கேள்வி.

Opening-ல் நம்முடைய முக்கியமான objectives என்ன?

- Centre-ஐ control பண்ண வேண்டும்.
- Pieces-ஐ develop பண்ண வேண்டும்.
- Castling பண்ணி King-ஐ பாதுகாப்பாக வைத்துக்கொள்ள வேண்டும்.
- Rooks-ஐ game-க்குள் கொண்டுவர வேண்டும்.

இப்போ நீ உன்னுடைய பெரும்பாலான pieces-ஐ develop பண்ணி, Castling-ம் பண்ணிவிட்டாய் என்று வைத்துக்கொள்வோம். ஆனால் உன்னுடைய opponent இன்னும் Castling பண்ணவில்லை.

இப்போ யாருடைய King பாதுகாப்பாக இருக்கும்?

உன்னுடைய King!

Opponent-னுடைய King இன்னும் Centre-ல் இருக்கிறது. அதனால் அந்த King-ஐ attack பண்ணுவதற்கு உனக்கு ஒரு வாய்ப்பு கிடைக்கலாம்.

அந்த வாய்ப்பை எப்படிக் கண்டுபிடிப்பது, அதை எப்படிச் சரியாகப் பயன்படுத்துவது என்பதைத்தான் இன்னைக்கு கற்றுக்கொள்ளப் போகிறோம்.`,
    },
    2: {
      title: "Importance of Castling",
      content: `முதலில் நாம் ஏன் Castling பண்ண வேண்டும் என்று புரிந்துகொள்வோம்.

Castling பண்ணுவதால் நமக்கு இரண்டு முக்கியமான advantages கிடைக்கும்.

King Safety

- King-ஐ Centre-லிருந்து பாதுகாப்பான பகுதிக்குக் கொண்டுபோக முடியும்.
- Protective Pawn Structure-க்குப் பின்னாடி King-ஐ பாதுகாப்பாக வைத்துக்கொள்ள முடியும்.
- Opponent நம்முடைய King-ஐ நேரடியாக attack பண்ணுவது கடினமாக இருக்கும்.

Rook Development

- Game ஆரம்பிக்கும்போது Rooks board-னுடைய corners-ல் இருக்கும்.
- மற்ற pieces வழியை block பண்ணுவதால் Rooks-ஐ எளிதாக game-க்குள் கொண்டுவர முடியாது.
- Castling பண்ணுவதால் ஒரு Rook Centre-க்கு அருகில் வரும்.
- Development-ஐ முழுமையாக முடித்த பிறகு இரண்டு Rooks-ம் connect ஆகி ஒன்றுக்கொன்று support பண்ண முடியும்.

உதாரணமாக, White Kingside Castling பண்ணும்போது King e1-லிருந்து g1-க்குப் போகும். Rook h1-லிருந்து f1-க்கு வரும்.

இப்போ என்ன நடந்திருக்கிறது?

ஒரே move-ல் King Safety-ஐ improve பண்ணியிருக்கிறோம். அதே நேரத்தில் Rook-னுடைய position-ஐயும் improve பண்ணியிருக்கிறோம்.

அதனால் Castling என்பது King Safety-க்கு மட்டுமல்ல. Piece Activity-ஐ improve பண்ணுவதற்கும் உதவுகிறது.`,
    },
    3: {
      title: "Why Is a King in the Centre Vulnerable?",
      content: `இப்போ King ஏன் Centre-ல் இருந்தால் ஆபத்தாக இருக்கலாம் என்று புரிந்துகொள்வோம்.

Opening மற்றும் Middlegame-ல் பெரும்பாலான pieces மற்றும் pawns Centre-ஐ control பண்ணுவதற்காகப் போராடும்.

Central Pawns exchange ஆகும்போது Files மற்றும் Diagonals open ஆக வாய்ப்பு இருக்கிறது.

அந்த நேரத்தில் King Centre-ல் இருந்தால் என்ன நடக்கும்?

- Opponent-னுடைய Rooks, Open Files வழியாக King-ஐ attack பண்ணலாம்.
- Bishops, Open Diagonals வழியாக attack பண்ணலாம்.
- Queen, Files மற்றும் Diagonals இரண்டையும் பயன்படுத்தி attack பண்ணலாம்.
- Undeveloped Pieces, King-ஐ defend பண்ண முடியாமல் போகலாம்.
- King-க்கு Escape Squares குறைவாக இருக்கலாம்.
- Rooks passive-ஆகவும், connect ஆகாமலும் இருக்கலாம்.

உதாரணமாக, Black King e8-ல் இருக்கிறது என்று வைத்துக்கொள்வோம். e-file முழுமையாக Open-ஆக இருக்கிறது.

White Rook-ஐ e-file-ல் வைத்தால், அந்த Rook நேரடியாக Black King-ஐ attack பண்ண முடியும்.

இதனால்தான் King-ஐ Centre-ல் விட்டுவைப்பது ஆபத்தாக மாறலாம்.

ஆனால் ஒரு முக்கியமான விஷயத்தை நினைவில் வைத்துக்கொள்.

King Centre-ல் இருந்தாலே அது weak என்று அர்த்தம் இல்லை.

Centre Closed-ஆக இருந்தால், opponent-னுடைய pieces active-ஆக இல்லையென்றால், King தற்காலிகமாகப் பாதுகாப்பாக இருக்கலாம்.

அதனால் attack ஆரம்பிப்பதற்கு முன்னாடி Position-ஐ நன்றாக observe பண்ண வேண்டும்.`,
    },
    4: {
      title: "Development Advantage",
      content: `இப்போ Development Advantage என்றால் என்ன என்று புரிந்துகொள்வோம்.

Development என்றால் நம்முடைய pieces-ஐ Starting Squares-லிருந்து பயனுள்ள Active Squares-க்குக் கொண்டுவருவது.

நீ இரண்டு Knights மற்றும் இரண்டு Bishops-ஐ develop பண்ணிவிட்டாய் என்று வைத்துக்கொள்வோம்.

ஆனால் உன்னுடைய opponent Pawns-ஐ capture பண்ணுவதிலேயே நிறைய moves செலவு பண்ணியதால் ஒரே ஒரு Knight-ஐ மட்டும்தான் develop பண்ணியிருக்கிறார்.

இப்போ யாரிடம் attack பண்ணுவதற்கு அதிகமான pieces தயாராக இருக்கின்றன?

உன்னிடம்தான்!

Opponent-னிடம் ஒரு Extra Pawn இருக்கலாம். ஆனால் உன்னிடம் அதிகமான Active Pieces இருக்கின்றன.

இதைத்தான் Development Advantage என்று சொல்கிறோம்.

Opponent Development-ல் பின்னாடி இருந்தால்:

- அவருடைய King Centre-ல் இருக்கலாம்.
- Pieces defend பண்ணுவதற்குத் தயாராக இருக்காது.
- Rooks inactive-ஆக இருக்கலாம்.
- Develop பண்ணுவதற்குப் பதிலாக defend பண்ணுவதிலேயே moves செலவு பண்ண வேண்டியிருக்கும்.
- Opponent Development-ஐ முடிப்பதற்கு முன்னாடியே உனக்கு attack பண்ணுவதற்கு வாய்ப்பு கிடைக்கலாம்.

அதனால் Opening-ல் Pawns-ஐ collect பண்ணுவதற்காகவோ, ஒரே piece-ஐ திரும்பத் திரும்ப move பண்ணுவதற்காகவோ அதிகமான நேரத்தை வீணாக்கக் கூடாது.

Development-ஐ முடித்து King Safety-ஐ improve பண்ண வேண்டும்.`,
    },
    5: {
      title: "Material Advantage vs Positional Advantage",
      content: `இப்போ உனக்கு ஒரு சுவாரசியமான கேள்வி.

ஒரு Player-கிட்ட அதிகமான Material இருந்தால், அவருடைய Position கண்டிப்பாக better-ஆக இருக்கும் என்று சொல்ல முடியுமா?

முடியாது!

முதலில் நம்முடைய basic Material Values-ஐ நினைவுபடுத்திக்கொள்வோம்.

- Pawn = 1 Point
- Knight = 3 Points
- Bishop = 3 Points
- Rook = 5 Points
- Queen = 9 Points

Black ஒரு Queen-ஐ கொடுத்து, இரண்டு Rooks மற்றும் ஒரு Pawn வாங்கியிருக்கிறார் என்று வைத்துக்கொள்வோம்.

இரண்டு Rooks மற்றும் ஒரு Pawn-னுடைய value 11 Points.

Queen-னுடைய value 9 Points.

அதனால் Black-க்கு 2 Points Material Advantage இருக்கிறது.

ஆனால் Black-னுடைய இரண்டு Rooks-ம் inactive-ஆக இருக்கின்றன. Black King பாதுகாப்பாக இல்லை. White Queen active-ஆக Black King-ஐ attack பண்ணிக்கொண்டிருக்கிறது.

இப்போ Black-னிடம் Extra Material இருக்கிறது என்பதற்காக மட்டும் Black-னுடைய Position better என்று சொல்ல முடியுமா?

முடியாது.

ஒரு Position-ஐ evaluate பண்ணும்போது நாம் என்னவெல்லாம் கவனிக்க வேண்டும்?

- Material Balance
- Piece Activity
- Development
- King Safety
- Attacking Opportunities

சில சூழ்நிலைகளில் குறைவான Material வைத்திருக்கும் Player-கிட்டக்கூட Stronger Position இருக்கலாம். ஏனென்றால் அவருடைய pieces அதிகமாக active-ஆக இருக்கும்.

Checkmate கொடுக்கக்கூடிய ஒரு Pawn, அந்தச் சூழ்நிலையில் inactive-ஆக இருக்கும் Queen-ஐவிட முக்கியமானதாக இருக்கலாம்.

Chess-ல் நம்முடைய முக்கியமான objective opponent-னுடைய King-ஐ Checkmate பண்ணுவதுதான். Material collect பண்ணுவது மட்டும் கிடையாது.`,
    },
    6: {
      title: "How to Attack a King Left in the Centre - Steps 1 and 2",
      content: `இப்போ opponent-னுடைய King Centre-ல் இருந்தால் நாம் எப்படி attack பண்ண வேண்டும் என்பதை Step by Step-ஆக கற்றுக்கொள்வோம்.

Step 1: Identify the Weaknesses

Attack ஆரம்பிப்பதற்கு முன்னாடி opponent-னுடைய Position-ஐ நன்றாக observe பண்ண வேண்டும்.

உனக்கு நீயே இந்தக் கேள்விகளைக் கேட்டுக்கொள்.

- Enemy King exposed-ஆக இருக்கிறதா?
- Weak Pawns அல்லது Undefended Pawns இருக்கின்றனவா?
- Undeveloped Pieces அல்லது Passive Pieces இருக்கின்றனவா?
- King-க்கு அருகில் Open Files அல்லது Open Diagonals இருக்கின்றனவா?
- King-ஐச் சுற்றி Weak Squares இருக்கின்றனவா?
- King-க்கு எத்தனை Escape Squares இருக்கின்றன?

ஏன் முதலில் Weaknesses-ஐ identify பண்ண வேண்டும்?

எங்கே attack பண்ண வேண்டும், எந்த pieces-ஐ பயன்படுத்தி attack பண்ண வேண்டும் என்று புரிந்துகொள்வதற்கு இது உதவும்.

சரியான Target இல்லாமல் attack பண்ணக் கூடாது.

Step 2: Prevent Castling

உன்னுடைய opponent இன்னும் ஒரே ஒரு move develop பண்ணிவிட்டால் Castling பண்ணிவிடுவார் என்று வைத்துக்கொள்வோம்.

இப்போ நீ ஒரு Slow Move பண்ணினால் என்ன நடக்கும்?

Opponent Castling பண்ணி King-ஐ பாதுகாப்பான இடத்திற்குக் கொண்டுபோய்விடலாம்.

உனக்கு இருந்த Attacking Opportunity-ஐ நீ இழக்கலாம்.

அதனால் opponent Castling பண்ணுவதை prevent அல்லது delay பண்ணுவதற்கு என்ன moves இருக்கின்றன என்று பார்க்க வேண்டும்.

எப்படி prevent பண்ணலாம்?

- பயனுள்ள Check கொடுக்கலாம்.
- King-னுடைய Castling Squares-ஐ control பண்ணலாம்.
- Enemy King-ஐ move பண்ணுமாறு force பண்ணலாம்.
- Opponent பதிலளிக்க வேண்டிய Threats-ஐ create பண்ணலாம்.

உதாரணமாக, White Kingside Castling பண்ணத் தயாராக இருக்கிறார். Black-னுடைய Bishop அல்லது Knight g1-square-ஐ control பண்ணுகிறது.

இப்போ White Kingside Castling பண்ண முடியுமா?

முடியாது!

g1-square attack-ல் இருக்கும்வரை Castling பண்ண முடியாது.

Enemy King-ஐ move பண்ணுமாறு force பண்ணிவிட்டால், opponent நிரந்தரமாக Castling Rights-ஐ இழந்துவிடுவார்.

இது நமக்கு attack பண்ணுவதற்கு அதிகமான நேரத்தைக் கொடுக்கும்.`,
    },
    7: {
      title: "How to Attack - Steps 3 and 4",
      content: `Step 3: Open the Centre

Enemy King Centre-ல் இருக்கிறது என்று வைத்துக்கொள்வோம். ஆனால் நிறைய Pawns நம்முடைய Attacking Pieces-ஐ block பண்ணுகின்றன.

நம்முடைய Rooks மற்றும் Bishops அந்த Pawns வழியாக attack பண்ண முடியுமா?

முடியாது.

அதனால் நாம் Position-ஐ Open பண்ண வேண்டும்.

எப்படி Open பண்ணலாம்?

- Pawn Breaks பண்ணலாம்.
- Central Pawns-ஐ exchange பண்ணலாம்.
- Rooks-க்கு Files Open பண்ணலாம்.
- Bishops மற்றும் Queen-க்கு Diagonals Open பண்ணலாம்.
- Attacking Lines-ஐ block பண்ணும் pieces-ஐ remove பண்ணலாம்.

உதாரணமாக, Enemy King e-file-ல் இருந்தால், அந்த e-file-ஐ Open பண்ணுவதன் மூலம் நம்முடைய Rook அல்லது Queen, King-ஐ attack பண்ண முடியும்.

Centre-ஐ Open பண்ணுவதனுடைய முக்கியமான நோக்கம், நம்முடைய Attacking Pieces-க்கும் Enemy King-க்கும் நடுவில் இருக்கும் தடைகளை remove பண்ணுவதுதான்.

ஆனால் Centre-ஐ Open பண்ணுவதற்கு முன்னாடி உன்னுடைய King Safety-ஐ check பண்ண வேண்டும்.

உன்னுடைய King-ம் unsafe-ஆக இருந்தால், Centre-ஐ Open பண்ணுவது opponent-க்கும் Advantage-ஆக மாறலாம்.

Step 4: Bring More Pieces into the Attack

ஒரே ஒரு Attacking Piece-ஐ வைத்து, அதிகமான Defending Pieces இருக்கும் King-ஐ எப்போதுமே attack பண்ணி win பண்ண முடியுமா?

பொதுவாக முடியாது.

நம்முடைய pieces எல்லாம் ஒன்றாக வேலை செய்ய வேண்டும்.

- Rooks, Open Files மற்றும் Ranks-ஐ control பண்ணும்.
- Bishops, Diagonals வழியாக attack பண்ணும்.
- Knights, Checks கொடுக்கலாம், Defenders-ஐ attack பண்ணலாம், Escape Squares-ஐ control பண்ணலாம்.
- Queen, Multiple Threats-ஐ create பண்ணும்.
- Pawns, Attacking Lines-ஐ Open பண்ணும் மற்றும் மற்ற pieces-ஐ support பண்ணும்.

அதிகமான பயனுள்ள Attacking Pieces இருந்தால் opponent-க்கு defend பண்ணுவது கடினமாக இருக்கும்.

இதைத்தான் Piece Coordination என்று சொல்கிறோம்.`,
    },
    8: {
      title: "How to Attack - Step 5",
      content: `Step 5: Create Continuous Threats

Attack ஆரம்பித்த பிறகு opponent-க்கு recover ஆவதற்கு தேவையில்லாமல் நேரம் கொடுக்கக் கூடாது.

இந்த மாதிரியான Forcing Moves இருக்கின்றனவா என்று பார்க்க வேண்டும்.

- Checks
- Captures
- Checkmate Threats
- Valuable Pieces மீதான Attacks
- Multiple Threats உருவாக்கும் Moves

Opponent நம்முடைய Threats-க்கு பதிலளிப்பதிலேயே busy-ஆக இருந்தால், அவருக்கு Development பண்ணுவதற்கும் Castling பண்ணுவதற்கும் நேரம் கிடைக்காமல் போகலாம்.

அப்படியென்றால் கொடுக்க முடிந்த எல்லா Checks-ஐயும் கொடுக்க வேண்டுமா?

இல்லை.

ஒவ்வொரு Move-க்கும் ஒரு Purpose இருக்க வேண்டும்.

பயனில்லாத ஒரு Check, Enemy King பாதுகாப்பான Square-க்கு escape ஆவதற்குக்கூட உதவிவிடலாம்.`,
    },
    9: {
      title: "Development with Tempo",
      content: `Chess-ல் Tempo என்றால் என்ன என்று தெரியுமா?

Tempo என்பது Chess-ல் ஒரு Unit of Time. பொதுவாக அது ஒரு Move-ஐக் குறிக்கும்.

Development with Tempo என்றால் ஒரு Piece-ஐ Develop பண்ணும் அதே நேரத்தில் opponent பதிலளிக்க வேண்டிய ஒரு Threat-ஐ create பண்ணுவது.

உதாரணமாக, உன்னுடைய Knight-ஐ ஒரு Active Square-க்கு Develop பண்ணுகிறாய். அதே நேரத்தில் opponent-னுடைய Queen-ஐயும் attack பண்ணுகிறாய்.

இப்போ opponent என்ன பண்ண வேண்டும்?

அவருடைய Queen-ஐ move பண்ண வேண்டியிருக்கலாம்.

Opponent உன்னுடைய Threat-க்கு பதிலளிப்பதற்கு ஒரு Move செலவு பண்ணுகிறார். ஆனால் நீ உன்னுடைய Knight-ஐ வெற்றிகரமாக Develop பண்ணிவிட்டாய்.

இதனால் என்ன Advantages கிடைக்கும்?

- Piece Activity improve ஆகும்.
- நேரத்தைச் சேமிக்கலாம்.
- Development Advantage அதிகரிக்கும்.
- Opponent defend பண்ணுவதிலேயே busy-ஆக இருப்பார்.
- Opponent-னுடைய Castling delay ஆகலாம்.

Enemy King Centre-ல் இருக்கும்போது Development with Tempo மிகவும் பயனுள்ளதாக இருக்கும்.`,
    },
    10: {
      title: "Active and Passive Pieces",
      content: `இப்போ Active Piece மற்றும் Passive Piece இரண்டிற்கும் என்ன Difference என்று புரிந்துகொள்வோம்.

Active Piece என்றால் முக்கியமான Squares-ஐ control பண்ணுவது, Threats create பண்ணுவது, சுதந்திரமாக Move பண்ணுவது அல்லது மற்ற pieces-ஐ support பண்ணுவது போன்ற வேலைகளைச் செய்யக்கூடிய Piece.

Passive Piece என்றால் பயனுள்ள Movement மற்றும் Activity குறைவாக இருக்கும் Piece.

ஒரு Piece ஏன் Passive-ஆக இருக்கலாம்?

- மற்ற Pieces அல்லது Pawns அதை block பண்ணலாம்.
- Weak Pawn அல்லது Piece-ஐ defend பண்ண வேண்டியிருக்கலாம்.
- அந்த Piece Move பண்ணினால் opponent-க்கு Serious Threat create பண்ணுவதற்கு வாய்ப்பு கிடைக்கலாம்.
- Board-ல் முக்கியமான பகுதியிலிருந்து தொலைவில் இருக்கலாம்.

Opponent-னிடம் Queen, இரண்டு Rooks மற்றும் நிறைய Pieces இருக்கின்றன என்று வைத்துக்கொள்வோம்.

ஆனால் அந்த Pieces எதனாலும் King-ஐ effectively defend பண்ண முடியவில்லை.

Material இருக்கிறது என்பதற்காக மட்டும் அவருடைய King பாதுகாப்பாக இருக்குமா?

கண்டிப்பாகச் சொல்ல முடியாது.

Attack பண்ணும்போது opponent-னிடம் எத்தனை Pieces இருக்கின்றன என்று மட்டும் பார்க்கக் கூடாது.

அதில் எத்தனை Pieces உண்மையாக Defence-ல் participate பண்ண முடியும் என்று பார்க்க வேண்டும்.

Situational Pin

Situational Pin என்றால் ஒரு Piece முக்கியமான Defensive Responsibility காரணமாக ஒரு இடத்தில் கட்டுப்பட்டிருப்பது.

அந்த Piece-ஐ legally Move பண்ண முடியும். ஆனால் Move பண்ணினால் opponent-க்கு Serious Threat create பண்ண வாய்ப்பு கிடைக்கலாம்.

உதாரணமாக, opponent-னுடைய Queen, King-ஐ protect பண்ணும் ஒரு Pawn-ஐ defend பண்ணுகிறது.

Queen அந்த இடத்திலிருந்து Move ஆனால், நீ அந்த Pawn-ஐ capture பண்ணி Checkmate Threat create பண்ண முடியலாம்.

Queen மிகவும் Powerful Piece-ஆக இருந்தாலும், அதனுடைய Defensive Responsibility காரணமாக Activity restrict ஆகிறது.

இந்தச் சூழ்நிலையைப் பயன்படுத்தி நாம் Additional Threats create பண்ணலாம்.

Absolute Pin

Absolute Pin என்றால் ஒரு Piece Attacking Line-ஐ விட்டு Move ஆனால், அதனுடைய King Check-ல் மாட்டிக்கொள்ளும்.

அதனால் அந்த Piece-ஐ Attacking Line-ஐ விட்டு legally Move பண்ண முடியாது.

உதாரணமாக, உன்னுடைய Bishop, opponent-னுடைய Knight-ஐ King-க்கு எதிராக Pin பண்ணுகிறது.

இப்போ அந்த Knight Move ஆகி அதனுடைய King-ஐ Check-ல் விட முடியுமா?

முடியாது.

இந்த Restriction-ஐ பயன்படுத்தி, Pinned Knight legally Move பண்ணி defend செய்ய முடியாத Pieces அல்லது Squares-ஐ attack பண்ணலாம்.`,
    },
    11: {
      title: "King with No Escape Squares",
      content: `Enemy King-ஐ attack பண்ணும்போது King-னுடைய Escape Squares-ஐ கண்டிப்பாக observe பண்ண வேண்டும்.

Enemy King அதற்கு அருகில் இருக்கும் எந்த Square-க்கும் Move பண்ண முடியவில்லை என்று வைத்துக்கொள்வோம்.

ஏன் இப்படி நடக்கலாம்?

- அதனுடைய சொந்த Pieces Squares-ஐ block பண்ணலாம்.
- அதனுடைய சொந்த Pawns Squares-ஐ block பண்ணலாம்.
- நம்முடைய Pieces சுற்றியிருக்கும் Squares-ஐ control பண்ணலாம்.
- King, Board-னுடைய Edge-க்கு அருகில் Trap ஆகியிருக்கலாம்.

இது ஒரு Mating Combination இருப்பதற்கான முக்கியமான Signal.

ஆனால் King-க்கு Escape Squares இல்லையென்றால், அது ஏற்கனவே Checkmate-ஆ?

இல்லை!

மற்ற Defending Pieces இன்னும் King-ஐ protect பண்ண முடியும்.

அதனால் உனக்கு நீயே இந்தக் கேள்விகளைக் கேட்டுக்கொள்.

- என்னால் Check கொடுக்க முடியுமா?
- Opponent என்னுடைய Attacking Piece-ஐ capture பண்ண முடியுமா?
- Opponent Check-ஐ block பண்ண முடியுமா?
- முக்கியமான Defender-ஐ remove பண்ண முடியுமா?
- வேறு Attacking Line-ஐ Open பண்ண முடியுமா?

King Check-ல் இருந்து, King-ஐ Move பண்ணவோ, Attacking Piece-ஐ capture பண்ணவோ, Check-ஐ block பண்ணவோ எந்த Legal Move-ம் இல்லையென்றால் அதுதான் Checkmate.`,
    },
    12: {
      title: "Sacrifices Against an Exposed King",
      content: `Sacrifice என்றால் இன்னொரு Advantage கிடைப்பதற்காக வேண்டுமென்றே Material-ஐ விட்டுக்கொடுப்பது.

நாம் ஏன் வேண்டுமென்றே ஒரு Piece-ஐ கொடுக்க வேண்டும்?

சில சூழ்நிலைகளில் Material-ஐ கொடுப்பதன் மூலம் அதைவிட Strong-ஆன Attack-ஐ create பண்ண முடியும்.

Sacrifices-ஐ எதற்கெல்லாம் பயன்படுத்தலாம்?

- Attacking Files மற்றும் Diagonals-ஐ Open பண்ண.
- முக்கியமான Defenders-ஐ remove பண்ண.
- King-னுடைய Pawn Protection-ஐ destroy பண்ண.
- King-ஐ Unsafe Position-க்கு force பண்ண.
- Mating Combination create பண்ண.
- Tactical Combination வழியாக Material win பண்ண.

உதாரணமாக, உன்னுடைய Rook Enemy King-ஐ attack பண்ணத் தயாராக இருக்கிறது. ஆனால் ஒரு Defending Piece அந்த File-ஐ block பண்ணுகிறது.

Rook-ஐ Sacrifice பண்ணுவதால் அந்த Defender remove ஆகிறது என்றால், உன்னுடைய Queen மற்றும் Bishop Attack-ஐ continue பண்ண முடியலாம்.

ஆனால் Sacrifice பண்ணுவதற்கு முன்னாடி அந்த Attack உண்மையாக work ஆகுமா என்று check பண்ண வேண்டும்.

Offensive Superiority

Offensive Superiority என்றால் நம்முடைய Attacking Strength, opponent-னுடைய Effective Defensive Strength-ஐவிட அதிகமாக இருப்பது.

எந்தச் சூழ்நிலைகளில் Offensive Superiority இருக்கலாம்?

- நம்முடைய அதிகமான Pieces active-ஆக attack பண்ணும்போது.
- Opponent-னிடம் Effective Defenders குறைவாக இருக்கும்போது.
- Enemy King-க்கு Escape Squares குறைவாக இருக்கும்போது.
- Position Open-ஆக இருக்கும்போது.
- Opponent-னுடைய Pieces Passive-ஆக அல்லது Undeveloped-ஆக இருக்கும்போது.

இந்த Conditions இருந்தால் Sacrifices மற்றும் Tactical Combinations இருக்கின்றனவா என்று பார்க்க வேண்டும்.

ஆனால் Offensive Superiority இருக்கிறது என்பதால் எல்லா Sacrifices-ம் correct என்று அர்த்தம் இல்லை.

Opponent-னுடைய Possible Defensive Moves-ஐ calculate பண்ண வேண்டும்.`,
    },
    13: {
      title: "Calculation and Intuitive Sacrifice",
      content: `Material-ஐ Sacrifice பண்ணுவதற்கு முன்னாடி Possible Moves-ஐ calculate பண்ண வேண்டும்.

Calculation என்றால் ஒரு Move-ஐ Play பண்ணுவதற்கு முன்னாடியே Future Moves மற்றும் அதனுடைய Consequences-ஐ மனதில் கற்பனை செய்து பார்ப்பது.

எப்படி Calculate பண்ண வேண்டும்?

1. உன்னுடைய Possible Attacking Move-ஐ கண்டுபிடி.
2. Opponent-னுடைய Strongest Reply என்னவாக இருக்கும் என்று யோசி.
3. அதற்கு உன்னுடைய Next Move என்ன என்று கண்டுபிடி.
4. Attack வெற்றிகரமாக Continue ஆகுமா என்று check பண்ணு.
5. கடைசியில் Resulting Position-ஐ evaluate பண்ணு.

நீ எதிர்பார்க்கும் Move-ஐத்தான் opponent Play பண்ணுவார் என்று நினைக்கக் கூடாது.

Opponent-னுடைய Strongest Defence என்னவென்று calculate பண்ண வேண்டும்.

Intuitive Sacrifice

சில சூழ்நிலைகளில் Experienced Players-ஆல்கூட எல்லா Possible Continuations-ஐயும் முழுமையாக calculate பண்ண முடியாது.

ஆனால் அவர்களுக்குச் சில Positional Advantages புரிந்திருக்கும்.

- Enemy King exposed-ஆக இருக்கிறது.
- அவர்களுடைய Attacking Pieces மிகவும் active-ஆக இருக்கின்றன.
- Centre Open-ஆக இருக்கிறது.
- Opponent-னிடம் Strong Defensive Resources இல்லை.
- அதிகமான Attacking Opportunities இருக்கின்றன.

இந்த Advantages-ஐ அடிப்படையாக வைத்து அவர்கள் Material-ஐ Sacrifice பண்ண முடிவு செய்யலாம்.

இதைத்தான் Intuitive Sacrifice என்று சொல்கிறோம்.

Sacrifice பண்ணும் Material-க்கு போதுமான Compensation, Attacking Opportunities வழியாகக் கிடைக்கும் என்று அவர்கள் நம்புவார்கள்.

நீ Chess கற்றுக்கொண்டிருக்கும் Player என்பதால், முடிந்தவரை Sacrifice-ஐ accurately calculate பண்ண முயற்சி பண்ணு.

Enemy King Centre-ல் இருக்கிறது என்பதற்காக மட்டும் Sacrifice பண்ணக் கூடாது.`,
    },
    14: {
      title: "Tactical Motifs Used in the Attack",
      content: `இப்போ வெவ்வேறு Tactical Motifs எப்படி ஒரு Exposed King-ஐ attack பண்ண உதவுகின்றன என்று தெரிந்துகொள்வோம்.

Deflection

Deflection என்றால் Enemy Piece-ஐ ஒரு முக்கியமான Square-லிருந்தோ, Defensive Responsibility-லிருந்தோ Force பண்ணி remove செய்வது.

உன்னுடைய Knight ஒரு குறிப்பிட்ட Square-ல் Checkmate கொடுக்க முடியும் என்று வைத்துக்கொள்வோம்.

ஆனால் Enemy Rook அந்த Square-ஐ protect பண்ணுகிறது.

அந்த Rook-ஐ அங்கிருந்து Force பண்ணி remove செய்தால் என்ன நடக்கும்?

உன்னுடைய Knight-க்கு Checkmate கொடுக்க வாய்ப்பு கிடைக்கலாம்.

இப்படி முக்கியமான Defender-ஐ remove பண்ணுவதற்கு Deflection உதவும்.

Decoy

Decoy என்றால் Enemy Piece-ஐ ஒரு குறிப்பிட்ட Square-க்கு attract அல்லது force பண்ணுவது. அந்த Square-க்கு வந்தால் அந்த Piece ஒரு Tactical Combination-ல் மாட்டிக்கொள்ளும்.

உதாரணமாக, ஒரு Piece-ஐ Sacrifice பண்ணி Enemy King-ஐ ஒரு குறிப்பிட்ட Square-க்கு வரவைக்கலாம்.

அந்த Square-ல் நம்முடைய Queen மற்றும் Rook-ஐ பயன்படுத்தி Mating Attack create பண்ணலாம்.

Deflection மற்றும் Decoy இரண்டிற்கும் உள்ள Difference-ஐ நினைவில் வைத்துக்கொள்.

- Deflection என்பது முக்கியமான Defensive Responsibility-லிருந்து ஒரு Piece-ஐ remove பண்ணுவது.
- Decoy என்பது ஒரு Piece-ஐ குறிப்பிட்ட Square-க்கு attract பண்ணுவது.

Discovered Attack

உன்னுடைய Rook-க்கு முன்னாடி உன்னுடைய Bishop இருக்கிறது என்று வைத்துக்கொள்வோம்.

Bishop-ஐ Move பண்ணும்போது பின்னாடி இருக்கும் Rook, opponent-னுடைய Queen-ஐ attack பண்ணுகிறது.

இதைத்தான் Discovered Attack என்று சொல்கிறோம்.

Move பண்ணிய Bishop-ம் அதே நேரத்தில் இன்னொரு Threat-ஐ create பண்ணலாம்.

Discovered Check

Discovered Check என்றால் ஒரு Piece Move ஆகும்போது, அதற்குப் பின்னாடி இருக்கும் இன்னொரு Piece Enemy King-க்கு Check கொடுப்பது.

இது ஏன் Powerful-ஆக இருக்கிறது?

Opponent கண்டிப்பாக Check-க்கு respond பண்ண வேண்டும்.

ஆனால் Move பண்ணிய Piece அதே நேரத்தில் இன்னொரு Valuable Piece-ஐ attack பண்ணலாம்.

இதனால் Attack-ஐ continue பண்ணிக்கொண்டே Material-ம் win பண்ண வாய்ப்பு கிடைக்கும்.

Double Attack

Double Attack என்றால் ஒரே Move-ல் இரண்டு Threats create பண்ணுவது.

உதாரணமாக, உன்னுடைய Queen Enemy King-க்கு Check கொடுக்கிறது. அதே நேரத்தில் Undefended Rook-ஐயும் attack பண்ணுகிறது.

இப்போ opponent முதலில் எந்த Threat-க்கு respond பண்ண வேண்டும்?

Check-க்குத்தான்!

Opponent Check-க்கு respond பண்ணிய பிறகு, உனக்கு Rook-ஐ capture பண்ண வாய்ப்பு கிடைக்கலாம்.

Zwischenzug

Zwischenzug என்றால் எதிர்பார்க்காத ஒரு Intermediate Move.

Opponent உன்னுடைய ஒரு Piece-ஐ capture பண்ணிவிட்டார் என்று வைத்துக்கொள்வோம். நீ உடனடியாக Recapture பண்ணுவாய் என்று எதிர்பார்க்கிறார்.

ஆனால் Recapture பண்ணுவதற்கு முன்னாடி உன்னால் ஒரு பயனுள்ள Check கொடுக்க முடிகிறது.

Opponent அந்த Check-க்கு respond பண்ணிய பிறகு, நீ அந்த Piece-ஐ Recapture பண்ணலாம் அல்லது இன்னொரு Advantage gain பண்ணலாம்.

அந்த Intermediate Move ஒரு Check-ஆக இருந்தால், அதை Zwischencheck என்று சொல்கிறோம்.

இந்த Technique-ஐ பயன்படுத்தி Attack-ஐ maintain பண்ணலாம் அல்லது Additional Material win பண்ணலாம்.

Back Rank Mate

Back Rank Mate என்றால் Enemy King escape பண்ண முடியாமல் இருக்கும்போது, Rook அல்லது Queen பயன்படுத்தி Enemy-னுடைய Back Rank-ல் Checkmate கொடுப்பது.

Castling பண்ணாத King அதனுடைய Starting Rank-ல் இருந்தாலும் இந்த Mating Pattern-க்கு vulnerable-ஆக இருக்கலாம்.

என்ன Opportunities இருக்கின்றன என்று பார்க்க வேண்டும்.

- முக்கியமான Defenders-ஐ remove பண்ண முடியுமா?
- Escape Squares-ஐ control பண்ண முடியுமா?
- Rook அல்லது Queen-க்கு Back Rank-ஐ Open பண்ண முடியுமா?`,
    },
    15: {
      title: "Should We Exchange Queens During an Attack?",
      content: `உன்னுடைய Queen Enemy King-ஐ active-ஆக attack பண்ணிக்கொண்டிருக்கிறது என்று வைத்துக்கொள்வோம்.

Opponent Queen Exchange offer பண்ணுகிறார்.

உடனடியாக Exchange accept பண்ணிவிடலாமா?

அவசியமில்லை.

Queen ஒரு Powerful Attacking Piece. அதனால் Files, Ranks மற்றும் Diagonals-ஐ control பண்ண முடியும்.

Queens-ஐ Exchange பண்ணிவிட்டால் உன்னுடைய Attacking Strength குறையலாம். Opponent-னுடைய King பாதுகாப்பாக மாறலாம்.

Queen Exchange பண்ணுவதற்கு முன்னாடி இந்தக் கேள்விகளைக் கேட்டுக்கொள்.

- Enemy King இன்னும் Unsafe-ஆக இருக்கிறதா?
- என்னுடைய Queen active-ஆக attack பண்ணுகிறதா?
- Queen இல்லாமல் Attack-ஐ continue பண்ண முடியுமா?
- Queen Exchange, opponent-னுடைய King பாதுகாப்பாக இருப்பதற்கு உதவுமா?
- இந்த Exchange ஒரு Winning Position-க்கு lead பண்ணுமா?

தேவையில்லாமல் Queen Exchange பண்ணி Attack-ஐ weaken பண்ணக் கூடாது.

ஆனால் Queen Exchange பண்ணுவதன் மூலம் தெளிவான Winning Position கிடைக்கிறது என்றால், Exchange பண்ணுவதும் Correct Decision-ஆக இருக்கலாம்.`,
    },
    16: {
      title: "Prevent the King from Escaping and Converting an Advantage",
      content: `Prevent the King from Escaping

King-ஐ attack பண்ணும்போது Checks கொடுப்பதில் மட்டும் கவனம் செலுத்தக் கூடாது.

King-னுடைய Escape Squares-ஐயும் control பண்ண வேண்டும்.

Enemy King Queenside நோக்கி Move ஆகிறது என்று வைத்துக்கொள்வோம். அந்தப் பகுதியில் opponent-னுடைய அதிகமான Defending Pieces இருக்கின்றன.

King அந்த Pieces-க்கு அருகில் போய்விட்டால் என்ன நடக்கும்?

- அந்த Pieces King-ஐ protect பண்ணலாம்.
- நம்முடைய Attacking Pieces effectively வேலை செய்ய முடியாமல் போகலாம்.
- Opponent நம்முடைய Attack-ஐ stop பண்ணலாம்.
- Sacrifices மூலம் கிடைத்த Advantage-ஐ இழக்கலாம்.

அதனால் King எந்த Squares மற்றும் Files வழியாக escape ஆகலாம் என்று பார்த்து, அந்த Squares-ஐ control பண்ண முயற்சி செய்ய வேண்டும்.

உதாரணமாக, Rook பயன்படுத்தி ஒரு முக்கியமான File-ஐ control பண்ணினால் Enemy King பாதுகாப்பான பகுதிக்குப் போவதை prevent பண்ணலாம்.

சில சூழ்நிலைகளில் தேவையில்லாத Check கொடுப்பதைவிட, King-னுடைய Movement-ஐ restrict பண்ணும் Move Stronger-ஆக இருக்கலாம்.

Converting an Attacking Advantage

எல்லா Successful Attacks-ம் Checkmate-ல்தான் முடிய வேண்டுமா?

இல்லை!

சில சூழ்நிலைகளில் King-ஐ attack பண்ணுவதன் மூலம் Material win பண்ண முடியும்.

உதாரணமாக:

- King மற்றும் Queen மீது Double Attack create பண்ணலாம்.
- Discovered Attack பயன்படுத்தி Rook win பண்ணலாம்.
- Absolute Pin பயன்படுத்தி Defender-னுடைய Movement-ஐ restrict பண்ணலாம்.
- Sacrifice பண்ணிய Material-ஐவிட அதிகமான Material win பண்ணலாம்.

Forced Checkmate கண்டுபிடிக்க முடியவில்லை என்றால், Attacking Advantage-ஐ வேறு எப்படி Winning Position-ஆக convert பண்ண முடியும் என்று பார்க்க வேண்டும்.

ஏற்கனவே Winning Opportunity இருக்கும்போது தேவையில்லாமல் Material-ஐ Sacrifice பண்ணிக்கொண்டே இருக்கக் கூடாது.`,
    },
    17: {
      title: "Important Castling Rules",
      content: `Lesson முடிப்பதற்கு முன்னாடி சில முக்கியமான Castling Rules-ஐ revise பண்ணிக்கொள்வோம்.

King ஏற்கனவே Move பண்ணியிருந்தால் Castling பண்ண முடியுமா?

முடியாது. King Starting Square-க்கு திரும்பி வந்தாலும் Castling பண்ண முடியாது.

ஏற்கனவே Move பண்ணிய Rook-ஐ பயன்படுத்தி Castling பண்ண முடியுமா?

முடியாது. அந்த Rook Starting Square-க்கு திரும்பி வந்தாலும் பண்ண முடியாது.

King Check-ல் இருக்கும்போது Castling பண்ண முடியுமா?

முடியாது.

Enemy Piece attack பண்ணும் Square வழியாக King-ஐ Move பண்ணி Castling பண்ண முடியுமா?

முடியாது.

King-னுடைய Destination Square attack-ல் இருந்தால் Castling பண்ண முடியுமா?

முடியாது.

King-க்கும் Rook-க்கும் நடுவில் Pieces இருந்தால் Castling பண்ண முடியுமா?

முடியாது.

Rook attack-ல் இருந்தால் Castling பண்ண முடியுமா?

முடியும். ஆனால் மற்ற Castling Conditions அனைத்தும் சரியாக இருக்க வேண்டும்.

ஒரு Rook-னுடைய Castling Rights இழந்துவிட்டால், இன்னொரு Rook-னுடைய Castling Rights தானாக இழக்கப்படாது.

ஆனால் King Move பண்ணிவிட்டால் Kingside மற்றும் Queenside Castling Rights இரண்டுமே நிரந்தரமாக இழக்கப்படும்.`,
    },
    18: {
      title: "Final Revision",
      content: `இப்போ நீ ஒரு Game Play பண்ணிக்கொண்டிருக்கிறாய். Opponent-னுடைய King இன்னும் Centre-ல் இருப்பதை Notice பண்ணுகிறாய்.

நீ என்ன பண்ண வேண்டும்?

இந்த Thinking Process-ஐ Follow பண்ணு.

1. உன்னுடைய King Safety-ஐ check பண்ணு.
2. உன்னுடைய Development-ஐ opponent-னுடைய Development-உடன் compare பண்ணு.
3. Enemy King-ஐச் சுற்றி இருக்கும் Weaknesses-ஐ identify பண்ணு.
4. Castling-ஐ prevent பண்ணுவதற்கு Opportunities இருக்கின்றனவா என்று பார்.
5. Centre-ஐ Open பண்ண முயற்சி பண்ணு.
6. அதிகமான Pieces-ஐ Attack-க்குள் கொண்டுவா.
7. Passive Pieces மற்றும் முக்கியமான Defenders-ஐ identify பண்ணு.
8. King-னுடைய Escape Squares-ஐ control பண்ணு.
9. Checks, Captures மற்றும் Threats இருக்கின்றனவா என்று பார்.
10. Sacrifices மற்றும் Tactical Combinations-ஐ calculate பண்ணு.
11. Attack-ஐ Continue பண்ணு அல்லது Attacking Advantage-ஐ Winning Material Advantage-ஆக convert பண்ணு.

நன்றாக நினைவில் வைத்துக்கொள்.

King Left in the Centre நமக்கு Attack பண்ணுவதற்கு ஒரு Opportunity கொடுக்கிறது.

ஆனால் ஒரு Successful Attack பண்ணுவதற்கு Active Pieces, Piece Coordination, Correct Timing மற்றும் Accurate Calculation மிகவும் முக்கியம்.`,
    },
  },
  assessment: {
    q1: {
      question: "King Left in the Centre என்றால் என்ன?",
      options: {
        a: "King ஒரு Central Pawn-ஐ capture பண்ணியிருக்கிறது.",
        b: "Player சரியான நேரத்தில் Castling பண்ணவில்லை.",
        c: "King ஏற்கனவே Castling பண்ணியிருக்கிறது.",
        d: "King Centre-ஐ attack பண்ணுகிறது.",
      },
    },
    q2: {
      question: "Castling-னுடைய இரண்டு முக்கியமான நோக்கங்கள் என்ன?",
      options: {
        a: "King Safety மற்றும் Rook Development.",
        b: "Queen Development மற்றும் Material Advantage.",
        c: "Pawn Exchanges மற்றும் Attacks.",
        d: "Knight Development மற்றும் Promotion.",
      },
    },
    q3: {
      question: "Enemy King Castling பண்ணுவதை ஏன் prevent பண்ண வேண்டும்?",
      options: {
        a: "Pawns Move பண்ணுவதை stop பண்ண.",
        b: "Queen Exchange-ஐ force பண்ண.",
        c: "Enemy King-ஐ attack பண்ணுவதற்கு Vulnerable-ஆக வைத்திருக்க.",
        d: "எல்லா Captures-ஐயும் stop பண்ண.",
      },
    },
    q4: {
      question:
        "Enemy King Centre-ல் இருந்து, நம்முடைய Pieces Well Developed-ஆக இருந்தால் என்ன பண்ண வேண்டும்?",
      options: {
        a: "எல்லா Files-ஐயும் Close பண்ண வேண்டும்.",
        b: "Pieces-ஐ பின்னாடி Move பண்ண வேண்டும்.",
        c: "எல்லா Attacking Pieces-ஐயும் Exchange பண்ண வேண்டும்.",
        d: "Centre-ஐ Open பண்ணி Threats create பண்ண வேண்டும்.",
      },
    },
    q5: {
      question: "Files மற்றும் Diagonals-ஐ ஏன் Open பண்ண வேண்டும்?",
      options: {
        a: "Attacking Routes create பண்ண.",
        b: "நம்முடைய Pieces-ஐ Passive-ஆக மாற்ற.",
        c: "Opponent Castling பண்ண உதவ.",
        d: "Enemy Pawns-ஐ protect பண்ண.",
      },
    },
    q6: {
      question: "Development-ல் பின்னாடி இருந்தால் என்ன நடக்கலாம்?",
      options: {
        a: "Pieces தானாக Stronger-ஆக மாறும்.",
        b: "நாம் defend பண்ணத் தயாராகும் முன்னாடியே opponent attack பண்ணலாம்.",
        c: "King பாதுகாப்பாக மாறும்.",
        d: "தானாக Material gain பண்ணலாம்.",
      },
    },
    q7: {
      question: "இரண்டு Rooks மற்றும் ஒரு Pawn-னுடைய Material Value என்ன?",
      options: { a: "9 Points.", b: "10 Points.", c: "11 Points.", d: "12 Points." },
    },
    q8: {
      question: "Knight அல்லது Bishop-னுடைய Basic Material Value என்ன?",
      options: { a: "1 Point.", b: "2 Points.", c: "5 Points.", d: "3 Points." },
    },
    q9: {
      question: "Extra Material இருந்தால் எப்போதுமே Better Position என்று அர்த்தமா?",
      options: {
        a: "இல்லை. King Safety மற்றும் Piece Activity-யும் முக்கியம்.",
        b: "ஆமாம், எப்போதுமே.",
        c: "ஆமாம், Extra Pawn இருந்தால்.",
        d: "ஆமாம், Opening-ல்.",
      },
    },
    q10: {
      question: "Development with Tempo என்றால் என்ன?",
      options: {
        a: "ஒரே Piece-ஐ திரும்பத் திரும்ப Move பண்ணுவது.",
        b: "Piece-ஐ Develop பண்ணும் அதே நேரத்தில் Threat create பண்ணுவது.",
        c: "Piece-ஐ Inactive Square-க்கு Move பண்ணுவது.",
        d: "எல்லா Developed Pieces-ஐயும் Exchange பண்ணுவது.",
      },
    },
    q11: {
      question: "Passive Piece என்றால் என்ன?",
      options: {
        a: "அதிகமான Important Squares-ஐ control பண்ணும் Piece.",
        b: "Check கொடுக்கும் Piece.",
        c: "பயனுள்ள Movement மற்றும் Activity குறைவாக இருக்கும் Piece.",
        d: "Multiple Threats create பண்ணும் Piece.",
      },
    },
    q12: {
      question: "Situational Pin என்றால் என்ன?",
      options: {
        a: "Direct Check.",
        b: "Captured Piece.",
        c: "Illegal Piece Movement.",
        d: "முக்கியமான Defensive Responsibility காரணமாக Movement restrict ஆகியிருக்கும் Piece.",
      },
    },
    q13: {
      question: "Absolute Pin என்றால் என்ன?",
      options: {
        a: "Attacking Line-ஐ விட்டு Piece Move ஆனால், அதனுடைய King Check-ல் மாட்டிக்கொள்ளும் என்பதால் legally Move பண்ண முடியாத நிலை.",
        b: "ஒரு Piece இரண்டு Pawns-ஐ attack பண்ணுவது.",
        c: "ஒரு Piece இன்னொரு Piece-ஐ protect பண்ணுவது.",
        d: "ஒரு Piece Enemy Queen-ஐ attack பண்ணுவது.",
      },
    },
    q14: {
      question: "Possible Mating Combination இருப்பதற்கான முக்கியமான Signal எது?",
      options: {
        a: "Enemy King-க்கு அதிகமான Escape Squares இருக்கின்றன.",
        b: "Enemy King-க்கு Escape Squares இல்லை.",
        c: "Opponent Development-ஐ முடித்துவிட்டார்.",
        d: "Enemy Queen Centre-ஐ control பண்ணுகிறது.",
      },
    },
    q15: {
      question: "King-க்கு Escape Squares இல்லை என்றால் அது தானாக Checkmate ஆகிவிடுமா?",
      options: {
        a: "ஆமாம், எப்போதுமே.",
        b: "ஆமாம், Queen அருகில் இருந்தால்.",
        c: "இல்லை. King Check-ல் இருக்க வேண்டும். எந்த Legal Response-ம் இருக்கக் கூடாது.",
        d: "ஆமாம், King Centre-ல் இருந்தால்.",
      },
    },
    q16: {
      question: "Continuous Threats-ஐ ஏன் create பண்ண வேண்டும்?",
      options: {
        a: "Opponent Develop பண்ண உதவ.",
        b: "Enemy King escape பண்ண அனுமதிக்க.",
        c: "எல்லா Pieces-ஐயும் Exchange பண்ண.",
        d: "Opponent-ஐ defend பண்ணுவதிலேயே busy-ஆக வைத்து Castling-ஐ delay பண்ண.",
      },
    },
    q17: {
      question: "Offensive Superiority என்றால் என்ன?",
      options: {
        a: "Opponent-னுடைய Effective Defensive Strength-ஐவிட நம்முடைய Attacking Strength அதிகமாக இருப்பது.",
        b: "அதிகமான Pawns இருப்பது.",
        c: "அதிகமான Undeveloped Pieces இருப்பது.",
        d: "குறைவான Active Pieces இருப்பது.",
      },
    },
    q18: {
      question: "எப்போது Sacrifice பண்ணுவதற்கு Consider பண்ண வேண்டும்?",
      options: {
        a: "Material இழக்க வாய்ப்பு கிடைக்கும்போதெல்லாம்.",
        b: "Active Attacking Pieces, Vulnerable Enemy King மற்றும் Strong Attacking Opportunities இருக்கும்போது.",
        c: "Losing Position-ல் மட்டும்.",
        d: "Position எப்படி இருந்தாலும் Enemy King Centre-ல் இருக்கும்போது.",
      },
    },
    q19: {
      question: "Intuitive Sacrifice என்றால் என்ன?",
      options: {
        a: "தவறுதலாக ஒரு Piece-ஐ இழப்பது.",
        b: "எந்த Reason-ம் இல்லாமல் Sacrifice பண்ணுவது.",
        c: "எல்லா Continuations-ஐயும் முழுமையாக calculate பண்ண முடியாதபோது, Positional Understanding அடிப்படையில் Sacrifice பண்ணுவது.",
        d: "Equal Value Pieces-ஐ Exchange பண்ணுவது.",
      },
    },
    q20: {
      question: "Calculation என்றால் என்ன?",
      options: {
        a: "Captured Pieces-ஐ எண்ணுவது.",
        b: "Opening Names-ஐ Memorise பண்ணுவது.",
        c: "Chessboard Squares-ஐ எண்ணுவது.",
        d: "Move Play பண்ணுவதற்கு முன்னாடி Future Moves மற்றும் அதனுடைய Consequences-ஐ மனதில் கற்பனை செய்து பார்ப்பது.",
      },
    },
    q21: {
      question: "முக்கியமான Defensive Responsibility-லிருந்து Defender-ஐ remove பண்ணும் Tactical Motif எது?",
      options: { a: "Deflection.", b: "Decoy.", c: "Fork.", d: "Skewer." },
    },
    q22: {
      question: "Enemy Piece-ஐ குறிப்பிட்ட Square-க்கு attract பண்ணும் Tactical Motif எது?",
      options: {
        a: "Absolute Pin.",
        b: "Decoy.",
        c: "Discovered Attack.",
        d: "Perpetual Check.",
      },
    },
    q23: {
      question: "Discovered Attack என்றால் என்ன?",
      options: {
        a: "இரண்டு Knights பயன்படுத்தி attack பண்ணுவது.",
        b: "Queen பயன்படுத்தி Check கொடுப்பது.",
        c: "ஒரு Piece-ஐ Move பண்ணி பின்னாடி இருக்கும் இன்னொரு Piece-னுடைய Attack-ஐ reveal பண்ணுவது.",
        d: "ஒரு Pawn-ஐ capture பண்ணுவது.",
      },
    },
    q24: {
      question: "Discovered Check என்றால் என்ன?",
      options: {
        a: "தொடர்ந்து இரண்டு Checks கொடுப்பது.",
        b: "Queen மற்றும் Rook-ஐ attack பண்ணுவது.",
        c: "Check-ஐ block பண்ணுவது.",
        d: "ஒரு Piece-ஐ Move பண்ணி பின்னாடி இருக்கும் இன்னொரு Piece-னுடைய Check-ஐ reveal பண்ணுவது.",
      },
    },
    q25: {
      question:
        "உன்னுடைய Queen Check கொடுக்கும் அதே நேரத்தில் Undefended Rook-ஐ attack பண்ணுகிறது. இது என்ன Tactical Motif?",
      options: {
        a: "Double Attack.",
        b: "Deflection.",
        c: "Absolute Pin.",
        d: "Back Rank Mate.",
      },
    },
    q26: {
      question: "Zwischenzug என்றால் என்ன?",
      options: {
        a: "ஒரு வகையான Castling.",
        b: "எதிர்பார்க்காத Intermediate Move.",
        c: "Pawn Promotion.",
        d: "Pawn Structure.",
      },
    },
    q27: {
      question: "Zwischencheck என்றால் என்ன?",
      options: {
        a: "இரண்டு Pieces ஒரே நேரத்தில் கொடுக்கும் Check.",
        b: "Pawn கொடுக்கும் Check.",
        c: "Check கொடுக்கும் Intermediate Move.",
        d: "Stalemate-ல் முடியும் Check.",
      },
    },
    q28: {
      question: "Back Rank Mate என்றால் என்ன?",
      options: {
        a: "Knight பயன்படுத்தி மட்டும் கொடுக்கும் Checkmate.",
        b: "Centre-ல் கொடுக்கும் Checkmate.",
        c: "Promotion பயன்படுத்திக் கொடுக்கும் Checkmate.",
        d: "King escape பண்ண முடியாதபோது Enemy-னுடைய Back Rank-ல் கொடுக்கும் Checkmate.",
      },
    },
    q29: {
      question: "Strong Attack பண்ணும்போது தேவையில்லாத Queen Exchanges-ஐ ஏன் avoid பண்ண வேண்டும்?",
      options: {
        a: "நம்முடைய Attacking Power குறையலாம்.",
        b: "Queen Exchange Illegal.",
        c: "Queens ஒன்றையொன்று capture பண்ண முடியாது.",
        d: "Queen, King-ஐவிட முக்கியமானது.",
      },
    },
    q30: {
      question: "Enemy King அதனுடைய Defending Pieces-க்கு அருகில் escape ஆவதை ஏன் prevent பண்ண வேண்டும்?",
      options: {
        a: "Defenders-க்கு அருகில் Move பண்ணுவது Illegal.",
        b: "அந்த Defending Pieces King-ஐ protect பண்ணி Attack-ஐ stop பண்ணலாம்.",
        c: "King எப்போதுமே Centre-ல்தான் இருக்க வேண்டும்.",
        d: "Defending Pieces தானாக capture ஆகிவிடும்.",
      },
    },
    q31: {
      question: "Checkmate கொடுக்காமல் ஒரு Attack Successful-ஆக இருக்க முடியுமா?",
      options: {
        a: "முடியாது.",
        b: "முடியாது. Material win பண்ணுவது பயனில்லை.",
        c: "முடியும். Winning Material Advantage கிடைக்கலாம்.",
        d: "Endgame-ல் மட்டும் முடியும்.",
      },
    },
    q32: {
      question: "King Move பண்ணி Starting Square-க்குத் திரும்பி வந்த பிறகு Castling பண்ண முடியுமா?",
      options: {
        a: "முடியும், King பாதுகாப்பாக இருந்தால்.",
        b: "முடியும், Rook Move பண்ணவில்லை என்றால்.",
        c: "Queenside-ல் மட்டும் முடியும்.",
        d: "முடியாது.",
      },
    },
    q33: {
      question:
        "Rook Move பண்ணி Starting Square-க்குத் திரும்பி வந்த பிறகு அந்த Rook பயன்படுத்தி Castling பண்ண முடியுமா?",
      options: {
        a: "முடியாது.",
        b: "முடியும், King Move பண்ணவில்லை என்றால்.",
        c: "முடியும், Rook Protected-ஆக இருந்தால்.",
        d: "Opening-ல் முடியும்.",
      },
    },
    q34: {
      question: "King Check-ல் இருக்கும்போது Castling பண்ண முடியுமா?",
      options: {
        a: "Castling King-ஐ protect பண்ணும் என்றால் முடியும்.",
        b: "முடியாது.",
        c: "Queenside-ல் முடியும்.",
        d: "Knight Check-ஆக இருந்தால் முடியும்.",
      },
    },
    q35: {
      question: "Enemy Piece attack பண்ணும் Square வழியாக King-ஐ Move பண்ணி Castling பண்ண முடியுமா?",
      options: {
        a: "Destination Square பாதுகாப்பாக இருந்தால் முடியும்.",
        b: "Rook Protected-ஆக இருந்தால் முடியும்.",
        c: "முடியாது.",
        d: "Bishop Attack-ஆக இருந்தால் முடியும்.",
      },
    },
    q36: {
      question: "g1-square attack-ல் இருந்தால் White Kingside Castling பண்ண முடியுமா?",
      options: {
        a: "f1 பாதுகாப்பாக இருந்தால் முடியும்.",
        b: "King Move பண்ணவில்லை என்றால் முடியும்.",
        c: "Rook Protected-ஆக இருந்தால் முடியும்.",
        d: "முடியாது.",
      },
    },
    q37: {
      question:
        "Rook attack-ல் இருந்தாலும் மற்ற Castling Conditions அனைத்தும் சரியாக இருந்தால் Castling பண்ண முடியுமா?",
      options: {
        a: "முடியும்.",
        b: "முடியாது.",
        c: "Queenside-ல் மட்டும் முடியும்.",
        d: "Rook-ஐ protect பண்ணிய பிறகு மட்டும் முடியும்.",
      },
    },
    q38: {
      question: "Development Advantage இருக்கும்போது Centre-ல் இருக்கும் Enemy King-க்கு எதிரான சிறந்த Strategy என்ன?",
      options: {
        a: "Random Pawns-ஐ capture பண்ணி Active Pieces-ஐ Exchange பண்ணுவது.",
        b: "Castling-ஐ prevent பண்ணி, Centre-ஐ Open பண்ணி, Pieces-ஐ activate பண்ணி, Continuous Threats create பண்ணுவது.",
        c: "Centre-ஐ Close பண்ணி Pieces-ஐ பின்னாடி Move பண்ணுவது.",
        d: "Calculation இல்லாமல் Queen-ஐ Sacrifice பண்ணுவது.",
      },
    },
  },
};
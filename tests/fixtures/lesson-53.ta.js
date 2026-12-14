/* Test fixture — partial Tamil override for lesson-53 (controlled scenario).
 * Production Tamil content was not supplied; this fixture exists only to
 * validate multilingual resolution and whole-unit English fallback. */
export default {
  meta: { title: "நடுவில் நிற்கும் ராஜா" },
  teaching: {
    1: { title: "அறிமுகம்", content: "இன்று நாம் ஒரு முக்கியமான தாக்குதல் கருத்தை கற்றுக்கொள்கிறோம்." },
    // page 2 intentionally omitted → English fallback
  },
  assessment: {
    q1: {
      question: "நடுவில் நிற்கும் ராஜா என்றால் என்ன?",
      options: { a: "ராஜா ஒரு காயை உட்கொண்டது.", b: "வீரர் சரியான நேரத்தில் கோட்டை விடவில்லை.", c: "ராஜா ஏற்கனவே கோட்டை விட்டது.", d: "ராஜா நடுவைத் தாக்குகிறது." },
    },
    // q2 intentionally omitted → English fallback
  },
};
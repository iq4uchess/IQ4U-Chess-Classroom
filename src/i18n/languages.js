/* Global multilingual lesson system — centralized language registry.
 * Single source of truth for supported languages + shared Classroom UI strings.
 * Adding a language = append a descriptor + add UI_STRINGS[code] + translation modules.
 * No React / browser APIs here so it can be unit-tested with `node --test`.
 */

export const LANGUAGES = [
  {
    code: "en",
    label: "EN",
    nativeName: "English",
    enabled: true,
    isDefault: true,
    dir: "ltr",
    locale: "en-IN",
  },
  {
    code: "ta",
    label: "TAM",
    nativeName: "தமிழ்",
    enabled: true,
    isDefault: false,
    dir: "ltr",
    locale: "ta-IN",
  },
  // Future (keep disabled until content + UI strings exist):
  // { code: "hi", label: "HIN", nativeName: "हिन्दी", enabled: false, isDefault: false, dir: "ltr", locale: "hi-IN" },
];

export const DEFAULT_LANGUAGE =
  LANGUAGES.find((l) => l.isDefault && l.enabled)?.code || "en";

const LANGUAGE_CODES = new Set(LANGUAGES.map((l) => l.code));

export function getEnabledLanguages() {
  return LANGUAGES.filter((l) => l.enabled);
}

export function getLanguage(code) {
  return LANGUAGES.find((l) => l.code === code) || null;
}

export function isLanguageEnabled(code) {
  return !!getLanguage(code)?.enabled;
}

export function isValidLanguage(code) {
  return LANGUAGE_CODES.has(code);
}

/* Shared Classroom chrome strings. Keys must match across every language.
 * Missing keys fall back to English via getUiStrings(). */
export const UI_STRINGS = {
  en: {
    correct: "Correct",
    incorrect: "Incorrect",
    selectedSquares: "Selected Squares:",
    correctSquares: "Correct Squares:",
    none: "None",
    movePlayed: "Move played:",
    correctAnswer: "Correct Answer:",
    move: "Move:",
    useKeyboardArrows: "Use keyboard arrows: Left/Right.",
    prevMove: "Prev move",
    nextMove: "Next move",
    reset: "Reset",
    practice: "Practice",
    practiceAboutTitle: "Practice is about to begin",
    practiceAboutBody:
      "You are about to start the practice session. You cannot retry individual questions. Make sure you are ready.",
    cancel: "Cancel",
    startPractice: "Start Practice",
    questionProgress: "Question {current} of {total}",
    result: "Result",
    resultTitle: "🎉 Congratulations!",
    score: "Score:",
    status: "Status:",
    pass: "Pass",
    fail: "Fail",
    backToLessons: "Back to Lessons",
    finalScore: "Final Score:",
    page: "Page",
    go: "Go",
    goToPlaceholder: "Go to",
    language: "Language",
    fallbackBadge: "EN fallback",
    fallbackTitle: "Showing English because a complete translation is unavailable.",
    previous: "Previous",
    submit: "Submit",
    next: "Next",
    enterPasscodeTitle: "Enter Lesson Passcode",
    passcodeLockedBody: "This lesson is locked. Please enter the passcode to continue.",
    passcodePlaceholder: "Passcode",
    unlock: "Unlock",
    incorrectPasscode: "Incorrect passcode",
    pleaseUnlock: "Please unlock the lesson to view content.",
    loadingLesson: "Loading lesson...",
    lessonNotFound: "Lesson not found",
    couldNotOpen: "Could not open lesson ID:",
    pleaseLogin: "Please login to continue.",
  },
  ta: {
    correct: "சரி",
    incorrect: "தவறு",
    selectedSquares: "தேர்ந்தெடுத்த கட்டங்கள்:",
    correctSquares: "சரியான கட்டங்கள்:",
    none: "எதுவுமில்லை",
    movePlayed: "விளையாடிய நடவடிக்கை:",
    correctAnswer: "சரியான பதில்:",
    move: "நடவடிக்கை:",
    useKeyboardArrows: "விசைப்பலகை அம்புக்குறிகளைப் பயன்படுத்தவும்: இடது/வலது.",
    prevMove: "முந்தைய நடவடிக்கை",
    nextMove: "அடுத்த நடவடிக்கை",
    reset: "மீட்டமை",
    practice: "பயிற்சி",
    practiceAboutTitle: "பயிற்சி இப்போது தொடங்க உள்ளது",
    practiceAboutBody:
      "நீங்கள் பயிற்சி அமர்வைத் தொடங்க உள்ளீர்கள். தனித்தனி கேள்விகளை மீண்டும் முயற்சிக்க முடியாது. நீங்கள் தயாராக இருக்கிறீர்களா என்பதை உறுதிப்படுத்தவும்.",
    cancel: "ரத்து செய்",
    startPractice: "பயிற்சியைத் தொடங்கு",
    questionProgress: "கேள்வி {current} / {total}",
    result: "முடிவு",
    resultTitle: "🎉 வாழ்த்துகள்!",
    score: "மதிப்பெண்:",
    status: "நிலை:",
    pass: "தேர்ச்சி",
    fail: "தோல்வி",
    backToLessons: "பாடங்களுக்குத் திரும்பு",
    finalScore: "இறுதி மதிப்பெண்:",
    page: "பக்கம்",
    go: "செல்",
    goToPlaceholder: "செல்",
    language: "மொழி",
    fallbackBadge: "EN fallback",
    fallbackTitle: "முழுமையான மொழிபெயர்ப்பு இல்லாததால் ஆங்கிலம் காட்டப்படுகிறது.",
    previous: "முந்தைய",
    submit: "சமர்ப்பி",
    next: "அடுத்த",
    enterPasscodeTitle: "பாடக் கடவுச்சொல்லை உள்ளிடவும்",
    passcodeLockedBody: "இந்தப் பாடம் பூட்டப்பட்டுள்ளது. தொடர கடவுச்சொல்லை உள்ளிடவும்.",
    passcodePlaceholder: "கடவுச்சொல்",
    unlock: "திற",
    incorrectPasscode: "தவறான கடவுச்சொல்",
    pleaseUnlock: "பாட உள்ளடக்கத்தைப் பார்க்க திறக்கவும்.",
    loadingLesson: "பாடம் ஏற்றப்படுகிறது...",
    lessonNotFound: "பாடம் கிடைக்கவில்லை",
    couldNotOpen: "பாட ஐடியைத் திறக்க முடியவில்லை:",
    pleaseLogin: "தொடர உள்நுழையவும்.",
  },
};

export function getUiStrings(code) {
  const table = UI_STRINGS[code] || UI_STRINGS[DEFAULT_LANGUAGE] || {};
  const base = UI_STRINGS[DEFAULT_LANGUAGE] || {};
  return { ...base, ...table };
}

/* Registry structural validation — throws on developer error (duplicate codes,
 * invalid identifiers, missing/disabled/conflicting default). */
export function validateRegistry() {
  const errors = [];
  const seen = new Set();
  let defaultCount = 0;
  for (const lang of LANGUAGES) {
    if (!lang || typeof lang.code !== "string" || !/^[a-z]{2,3}$/.test(lang.code)) {
      errors.push(`Invalid language code: ${JSON.stringify(lang?.code)}`);
      continue;
    }
    if (seen.has(lang.code)) errors.push(`Duplicate language code: ${lang.code}`);
    seen.add(lang.code);
    if (lang.isDefault) {
      defaultCount += 1;
      if (!lang.enabled) errors.push(`Default language disabled: ${lang.code}`);
    }
  }
  if (defaultCount === 0) errors.push("Missing default language declaration");
  if (defaultCount > 1) errors.push("Conflicting default-language declarations");
  if (errors.length) {
    throw new Error(`Invalid language registry:\n- ${errors.join("\n- ")}`);
  }
  return true;
}

validateRegistry();
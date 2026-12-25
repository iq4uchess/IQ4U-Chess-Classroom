import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { lessonManifest } from "../lessons/manifest.js";
import { validateLessonForLevel } from "../utils/lessonAccess.js";

export default function Level() {
  const { levelId } = useParams();
  const navigate = useNavigate();
  const { user, loading, canAccessLesson } = useAuth();
  const access = user ? canAccessLesson(levelId) : { allowed: false, reason: "not-logged-in" };

  /* ================= LEVEL FILTER RULES (LOCKED) ================= */
  const LEVEL_FILTERS = {
    "beginner-1": (l) => l.meta.order >= 1 && l.meta.order <= 12,
    "beginner-2": (l) => l.meta.order >= 13 && l.meta.order <= 45,
    "intermediate-1": (l) => l.meta.order >= 50 && l.meta.order <= 85,
    "intermediate-2": () => false, // intentionally empty
    "advanced": (l) => l.meta.order >= 100 && l.meta.order <= 135
  };

  /* ================= RESOLVE LESSONS FOR LEVEL ================= */
  const lessonsWithMeta = lessonManifest
    .filter((lesson) => lesson && typeof lesson === "object")
    .map((lesson) => ({
      ...lesson,
      meta: lesson.meta && typeof lesson.meta === "object" ? lesson.meta : lesson
    }));

  const lessonsForLevel = lessonsWithMeta
    .filter((lesson) => LEVEL_FILTERS[levelId]?.(lesson))
    .sort((a, b) => a.meta.order - b.meta.order)
    .map((lesson) => ({
      id: lesson.meta.id || `lesson-${lesson.meta.order}`,
      title: lesson.meta.title,
      passcode: lesson.meta.passcode,
      load: lesson.load
    }));

  /* ================= HANDLERS ================= */
  const handleLessonClick = async (lesson) => {
    if (!lesson.id) {
      alert("This lesson is missing an ID. Please contact admin.");
      return;
    }
    if (!validateLessonForLevel(lesson.id, levelId)) {
      alert("This lesson does not belong to the requested level.");
      return;
    }
    const access = canAccessLesson(levelId);
    if (!access.allowed) {
      alert("You are not authorized to open lessons in this level.");
      return;
    }

    const lessonData = (await lesson.load()).default;
    if (lessonData.meta.passcode) {
      const input = window.prompt("Enter passcode for this lesson:");
      if (input === null) return;
      if (input !== lessonData.meta.passcode) {
        alert("Incorrect passcode");
        return;
      }
    }
    navigate(`/classroom/${levelId}/${lesson.id}`);
  };

  /* ================= RENDER ================= */
  return (
    <div className="page">
      {/* ===== HEADER ===== */}
      <div
        style={{
          height: "80px",
          background: "linear-gradient(90deg, #4facfe, #00f2fe)",
          borderRadius: "12px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          color: "#fff",
          fontSize: "24px",
          fontWeight: "600"
        }}
      >
        {levelId.replace("-", " ").toUpperCase()}
      </div>

      {/* ===== AUTH GUARD ===== */}
      {!loading && !user && (
        <div
          className="card"
          style={{ marginTop: "24px", textAlign: "center" }}
        >
          <p>Please login to continue.</p>
        </div>
      )}
      {user && loading === false && !access.allowed && (
        <div className="card" style={{ marginTop: "24px", textAlign: "center" }}>
          <p>
            {access.reason === "permission-denied"
              ? "You are not authorized to access lessons in this level."
              : access.reason === "account-not-active"
                ? "Your account is not active."
                : "Lesson access is not available for your account."}
          </p>
        </div>
      )}

      {/* ===== EMPTY STATE ===== */}
      {user && access.allowed && lessonsForLevel.length === 0 && (
        <div
          className="card"
          style={{ marginTop: "24px", textAlign: "center" }}
        >
          <p>Lessons for this level will be added soon.</p>
        </div>
      )}

      {/* ===== LESSON LIST ===== */}
      {user && access.allowed && lessonsForLevel.length > 0 && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "16px",
            marginTop: "24px"
          }}
        >
          {lessonsForLevel.map((lesson, index) => (
            <div
              key={lesson.id}
              className="card"
              style={{
                cursor: "pointer",
                background: "linear-gradient(90deg, #84fab0, #8fd3f4)",
                color: "#fff"
              }}
              onClick={() => handleLessonClick(lesson)}
            >
              {index + 1}. {lesson.title}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { login, logout } from "../auth/authService";
import { getUserProgress, db } from "../services/firebase";
import { ref, get } from "firebase/database";
import { lessonTitleById } from "../lessons/metadata";
import logoImage from "../assets/android-chrome-512x512.png";

export default function Dashboard() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading } = useAuth();

  /* ================= UI STATE ================= */
  const [showLogin, setShowLogin] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");

  /* ================= ROLE ================= */
  const [roleChecked, setRoleChecked] = useState(false);

  /* ================= PROGRESS ================= */
  const [progress, setProgress] = useState({});
  const [loadingProgress, setLoadingProgress] = useState(true);
  const mergeProgress = (remoteProgress, localProgress) => {
    const merged = { ...(remoteProgress || {}) };
    Object.entries(localProgress || {}).forEach(([levelId, localLessons]) => {
      if (!merged[levelId] || typeof merged[levelId] !== "object") {
        merged[levelId] = {};
      }
      Object.entries(localLessons || {}).forEach(([lessonId, localEntry]) => {
        merged[levelId][lessonId] = {
          ...(merged[levelId][lessonId] || {}),
          ...(localEntry || {})
        };
      });
    });
    return merged;
  };

  /* ================= ROLE REDIRECT ================= */
  useEffect(() => {
    if (loading) return;

    if (!user) {
      setRoleChecked(true);
      return;
    }

    const TEACHER_UIDS = new Set([
      "XIcVG0Na0xXKUN5OYQNdk9p2xIB3",
      "1Iwx1WFcebX0QKTROGCKpKGbTfz2",
      "EKdPGwr8qLcuiCeytE7Ut0wXPlD2"
    ]);

    let teacherViewAllowed = false;
    try {
      const qs = new URLSearchParams(location.search || "");
      teacherViewAllowed = qs.get("teacherView") === "1";
    } catch {}

    const checkRole = async () => {
      const isHardcodedTeacher = TEACHER_UIDS.has(user.uid);
      let role = "student";

      if (!isHardcodedTeacher) {
        const snap = await get(ref(db, `profiles/${user.uid}/role`));
        role = snap.exists() ? snap.val() : "student";
      }

      if ((isHardcodedTeacher || role === "teacher") && !teacherViewAllowed) {
        navigate("/admin", { replace: true });
        return;
      }

      setRoleChecked(true);
    };

    checkRole();
  }, [user, loading, navigate, location.search]);

  /* ================= PROGRESS LOAD ================= */
  useEffect(() => {
    if (!roleChecked) return;

    if (!user) {
      setProgress({});
      setLoadingProgress(false);
      return;
    }

    setLoadingProgress(true);
    getUserProgress(user.uid)
      .then((data) => {
        let localCache = {};
        try {
          const raw = localStorage.getItem(`iq4u_progress_cache_${user.uid}`);
          localCache = raw ? JSON.parse(raw) : {};
        } catch {
          localCache = {};
        }
        setProgress(mergeProgress(data || {}, localCache));
      })
      .catch(() => {
        let localCache = {};
        try {
          const raw = localStorage.getItem(`iq4u_progress_cache_${user.uid}`);
          localCache = raw ? JSON.parse(raw) : {};
        } catch {
          localCache = {};
        }
        setProgress(localCache || {});
      })
      .finally(() => {
        setLoadingProgress(false);
      });
  }, [user, roleChecked]);

  const assessmentProgress = Object.fromEntries(
    Object.entries(progress || {}).map(([levelId, levelLessons]) => {
      const assessedLessons = Object.fromEntries(
        Object.entries(levelLessons || {}).filter(
          ([, lessonData]) =>
            typeof lessonData?.score === "number" ||
            typeof lessonData?.completed === "boolean"
        )
      );
      return [levelId, assessedLessons];
    })
  );

  const hasAssessmentResults = Object.values(assessmentProgress).some(
    (levelLessons) => Object.keys(levelLessons || {}).length > 0
  );

  /* ================= ACTIONS ================= */
  const handleLogin = async () => {
    setAuthError("");
    try {
      await login(email, password);
      setEmail("");
      setPassword("");
      setShowLogin(false);
    } catch {
      setAuthError("Invalid email or password");
    }
  };

  const handleLogout = async () => {
    await logout();
    setShowLogin(false);
  };

  const handleProtectedClick = (cb) => {
    if (!user) {
      setShowLogin(true);
      return;
    }
    cb();
  };

  /* ================= GUARD ================= */
  if (loading || !roleChecked) {
    return (
      <div className="page">
        <div className="card" style={{ textAlign: "center" }}>
          <p>Loading...</p>
        </div>
      </div>
    );
  }

  /* ================= RENDER ================= */
  return (
    <div className="page">
      {/* ===== HEADER / AUTH ===== */}
      <div className="header">
        {!user && showLogin && (
          <>
            <input
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <input
              type="password"
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button className="btn" onClick={handleLogin}>
              Login
            </button>
            {authError && <span>{authError}</span>}
          </>
        )}

        {!user && !showLogin && (
          <button className="btn" onClick={() => setShowLogin(true)}>
            Login
          </button>
        )}

        {user && (
          <button className="btn" onClick={handleLogout}>
            Logout
          </button>
        )}
      </div>

      {/* ===== MAIN ===== */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: "24px",
          marginTop: "24px"
        }}
      >
        {/* ===== BRANDING ===== */}
        <div className="card" style={{ textAlign: "center" }}>
          <img
            src={logoImage}
            alt="Logo"
            style={{ width: "200px", marginBottom: "16px" }}
          />
          <h2>IQ 4U Academy – Class Room</h2>
          <p>
            Learn chess step by step with guided lessons and interactive
            practice.
          </p>
        </div>

        {/* ===== LEVELS & PRACTICE ===== */}
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {[ 
            { label: "Beginner Level 1", route: "/level/beginner-1" },
            { label: "Beginner Level 2", route: "/level/beginner-2" },
            { label: "Intermediate Level 1", route: "/level/intermediate-1" },
            { label: "Intermediate Level 2", route: "/level/intermediate-2" },
            { label: "Advanced Level", route: "/level/advanced" }
          ].map((level) => (
            <div
              key={level.route}
              className="card"
              style={{
                height: "65px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                background: "linear-gradient(90deg, #84fab0, #8fd3f4)",
                color: "#fff",
                fontWeight: "600"
              }}
              onClick={() =>
                handleProtectedClick(() => navigate(level.route))
              }
            >
              {level.label}
            </div>
          ))}

          <div style={{ marginTop: "24px", fontWeight: "600" }}>
            Practice & Explore
          </div>

          {[
            { label: "Play", route: "/play" },
            { label: "Tactics Trainer", route: "/tactics" },
            { label: "Opening Repertoire", route: "/openings" },
            { label: "Games", route: "/games" }
          ].map((item) => (
            <div
              key={item.route}
              className="card"
              style={{
                height: "55px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                background: "linear-gradient(90deg, #fbc2eb, #a6c1ee)",
                color: "#fff",
                fontWeight: "600"
              }}
              onClick={() =>
                handleProtectedClick(() => navigate(item.route))
              }
            >
              {item.label}
            </div>
          ))}
        </div>
      </div>

      {/* ===== PROGRESS ===== */}
      <div
        className="card"
        style={{ marginTop: "32px", borderTop: "4px solid #e0e0e0" }}
      >
        <h3>Student Progress</h3>

        {loadingProgress && <p>Loading...</p>}

        {!loadingProgress && !hasAssessmentResults && (
          <p>No assessment results yet.</p>
        )}

        {!loadingProgress &&
          hasAssessmentResults &&
          Object.entries(assessmentProgress)
            .filter(([, lessons]) => Object.keys(lessons || {}).length > 0)
            .map(([levelId, lessons]) => (
            <div key={levelId}>
              <strong>{levelId}</strong>
              <ul>
                {Object.entries(lessons).map(([lessonId, lesson]) => (
                  <li key={lessonId}>
                    {lesson.lessonTitle || lessonTitleById[lessonId] || lessonId} - Score:{" "}
                    {lesson.score ?? 0}% - {lesson.completed ? "Passed" : "Failed"}
                  </li>
                ))}
              </ul>
            </div>
          ))}
      </div>
    </div>
  );
}

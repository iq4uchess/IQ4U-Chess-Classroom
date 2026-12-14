import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { login, logout } from "../auth/authService";
import { getUserProgress } from "../services/firebase";
import { completeMyAccountReactivation } from "../services/authorizationClient.js";
import { lessonTitleById } from "../lessons/metadata";
import logoImage from "../assets/android-chrome-512x512.png";

export default function Dashboard() {
  const navigate = useNavigate();
  const { user, loading, roles, accountStatus, authorizationReady, authorizationError, canAccessLesson } = useAuth();

  /* ================= UI STATE ================= */
  const [showLogin, setShowLogin] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [reactivationBusy, setReactivationBusy] = useState(false);
  const [reactivationMessage, setReactivationMessage] = useState("");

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

  /* ================= AUTHORIZATION READY ================= */
  useEffect(() => {
    if (loading || !authorizationReady) return;
    setRoleChecked(true);
  }, [user, loading, authorizationReady, accountStatus, roles]);

  /* ================= PROGRESS LOAD ================= */
  useEffect(() => {
    if (!roleChecked || accountStatus !== "active") return;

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
  }, [user, roleChecked, accountStatus]);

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
    const hasDashboardRole = roles?.student || roles?.teacher || roles?.platformAdmin;
    if (!user || accountStatus !== "active" || !hasDashboardRole) {
      setShowLogin(true);
      return;
    }
    cb();
  };

  const handleReactivate = async () => {
    if (!user || accountStatus !== "disabled") return;
    setReactivationBusy(true);
    setReactivationMessage("");
    try {
      await user.getIdToken(true);
      await completeMyAccountReactivation(user.uid);
      setReactivationMessage("Account reactivated. Reloading authorization status…");
      window.location.reload();
    } catch (err) {
      setReactivationMessage(err?.message || "Reactivation could not be completed. Sign in again after the account is enabled.");
    } finally {
      setReactivationBusy(false);
    }
  };

  /* ================= GUARD ================= */
  if (loading || !authorizationReady || !roleChecked) {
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
        {user && accountStatus === "active" && (roles?.teacher || roles?.platformAdmin) && (
          <button className="btn" onClick={() => navigate("/admin")} style={{ marginLeft: 8 }}>
            Teacher Panel
          </button>
        )}
      </div>

      {/* ===== MAIN ===== */}
      {user && accountStatus !== "active" && (
        <div className="card" role="status" style={{ marginTop: "16px" }}>
          {accountStatus === "disabled" ? (
            <>
              <strong>This account is disabled.</strong>
              <p>After the Platform Admin enables your Firebase Auth account, sign in again and complete reactivation here.</p>
              <button className="btn" disabled={reactivationBusy} onClick={handleReactivate}>
                {reactivationBusy ? "Reactivating…" : "Complete account reactivation"}
              </button>
              {reactivationMessage && <p>{reactivationMessage}</p>}
            </>
          ) : (
            <>
              <strong>Account authorization is not active.</strong>
              <p>{authorizationError ? "Authorization could not be loaded. Protected features are unavailable." : "Ask the Platform Admin to complete account provisioning."}</p>
            </>
          )}
        </div>
      )}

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
          ]
            .filter((level) => {
              const isTeacher = roles?.teacher === true && roles?.platformAdmin !== true;
              return isTeacher ? canAccessLesson(level.route).allowed : true;
            })
            .map((level) => (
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

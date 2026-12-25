import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Routes, Route, useLocation, useNavigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import { LanguageProvider } from "./i18n/LanguageProvider";
import { setPresencePage } from "./services/firebase";
import { consumeLichessOAuthCallback } from "./engine/matchLab/lichessBotClient.js";

const Dashboard = lazy(() => import("./pages/dashboard.jsx"));
const Level = lazy(() => import("./pages/level.jsx"));
const Classroom = lazy(() => import("./pages/classroom.jsx"));
const Play = lazy(() => import("./pages/play.jsx"));
const PlayOnline = lazy(() => import("./pages/playOnline.jsx"));
const Tactics = lazy(() => import("./pages/tactics.jsx"));
const Openings = lazy(() => import("./pages/openings.jsx"));
const Games = lazy(() => import("./pages/games.jsx"));
const Admin = lazy(() => import("./pages/admin.jsx"));
const AuthorizationAdmin = lazy(() => import("./pages/authorizationAdmin.jsx"));

function TeacherAdminRoute() {
  const { user, roles, accountStatus, loading, authorizationReady } = useAuth();
  if (loading || !authorizationReady) return <div className="page"><div className="card">Loading…</div></div>;
  if (!user || accountStatus !== "active" || (!roles?.teacher && !roles?.platformAdmin)) return <Navigate to="/" replace />;
  return <Admin />;
}

function PlatformAdminRoute() {
  const { user, roles, accountStatus, loading, authorizationReady } = useAuth();
  if (loading || !authorizationReady) return <div className="page"><div className="card">Loading…</div></div>;
  if (!user || accountStatus !== "active" || !roles?.platformAdmin) return <Navigate to="/" replace />;
  return <AuthorizationAdmin />;
}

function PresencePageReporter() {
  const { user, accountStatus, authorizationReady } = useAuth();
  const location = useLocation();
  useEffect(() => {
    if (!authorizationReady || accountStatus !== "active" || !user?.uid) return;
    setPresencePage(user.uid, location.pathname).catch(() => {});
  }, [user?.uid, accountStatus, authorizationReady, location.pathname]);
  return null;
}

function LichessOAuthCallback() {
  const navigate = useNavigate();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const search = window.location.search;
    if (!search.includes("code=") && !search.includes("error=")) return undefined;
    let active = true;
    consumeLichessOAuthCallback({ search, navigate: () => navigate("/games", { replace: true }) })
      .then((account) => { if (active && account) setMessage(`Connected Lichess Bot: ${account.username}`); })
      .catch((callbackError) => { if (active) setError(callbackError?.message || "Lichess authorization failed."); });
    return () => { active = false; };
  }, [navigate]);

  if (!message && !error) return null;
  return <div role={error ? "alert" : "status"} style={{ position: "fixed", zIndex: 10000, top: 12, left: "50%", transform: "translateX(-50%)", maxWidth: "calc(100vw - 24px)", padding: "10px 14px", borderRadius: 8, color: error ? "#7f1d1d" : "#14532d", background: error ? "#fee2e2" : "#dcfce7", boxShadow: "0 4px 16px #0002" }}>{error || message}</div>;
}

export default function App() {
  return (
    <AuthProvider>
      <PresencePageReporter />
      <LichessOAuthCallback />
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/level/:levelId" element={<Level />} />
          <Route
            path="/classroom/:levelId/:lessonId"
            element={
              <LanguageProvider>
                <Classroom />
              </LanguageProvider>
            }
          />

          {/* ===== NEW PAGES ===== */}
          <Route path="/play" element={<Play />} />
          <Route path="/play-online" element={<PlayOnline />} />
          <Route path="/tactics" element={<Tactics />} />
          <Route path="/openings" element={<Openings />} />
          <Route path="/games" element={<Games />} />
          <Route path="/admin" element={<TeacherAdminRoute />} />
          <Route path="/authorization-admin" element={<PlatformAdminRoute />} />
        </Routes>
      </Suspense>
    </AuthProvider>
  );
}

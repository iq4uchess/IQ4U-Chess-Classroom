import { lazy, Suspense, useEffect } from "react";
import { Navigate, Routes, Route, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import { setPresencePage } from "./services/firebase";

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

export default function App() {
  return (
    <AuthProvider>
      <PresencePageReporter />
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/level/:levelId" element={<Level />} />
          <Route
            path="/classroom/:levelId/:lessonId"
            element={<Classroom />}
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

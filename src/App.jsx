import { lazy, Suspense } from "react";
import { Routes, Route } from "react-router-dom";
import { AuthProvider } from "./auth/AuthProvider";

const Dashboard = lazy(() => import("./pages/dashboard.jsx"));
const Level = lazy(() => import("./pages/level.jsx"));
const Classroom = lazy(() => import("./pages/classroom.jsx"));
const Play = lazy(() => import("./pages/play.jsx"));
const PlayOnline = lazy(() => import("./pages/playOnline.jsx"));
const Tactics = lazy(() => import("./pages/tactics.jsx"));
const Openings = lazy(() => import("./pages/openings.jsx"));
const Games = lazy(() => import("./pages/games.jsx"));
const Admin = lazy(() => import("./pages/admin.jsx"));

export default function App() {
  return (
    <AuthProvider>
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
          <Route path="/admin" element={<Admin />} />
        </Routes>
      </Suspense>
    </AuthProvider>
  );
}

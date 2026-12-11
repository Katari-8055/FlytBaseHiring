import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { CockpitPage } from './pages/CockpitPage';
import { JoinPage } from './pages/JoinPage';
import { ReviewPage } from './pages/ReviewPage';
import { useIncidentStore } from './incident/incident.store';

/** The operator's own screen. Someone who came in by invite link only ever sees their incident. */
function Home() {
  const session = useIncidentStore((s) => s.session);
  if (session && !session.ownerKey) return <Navigate to={`/join/${session.inviteToken}`} replace />;
  return <CockpitPage />;
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/join/:token" element={<JoinPage />} />
        <Route path="/review/:token" element={<ReviewPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

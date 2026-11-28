import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout, type NavItem } from './components/Layout';
import { CloseDay } from './pages/CloseDay';
import { History } from './pages/History';
import { Home } from './pages/Home';
import { Settings } from './pages/Settings';
import { SyncIssues } from './pages/SyncIssues';
import { Transact } from './pages/Transact';

const NAV: NavItem[] = [
  { to: '/', label: 'Home' },
  { to: '/transact/CASH_IN', label: 'Cash in' },
  { to: '/transact/CASH_OUT', label: 'Cash out' },
  { to: '/history', label: 'History' },
  { to: '/close', label: 'Close day' },
  { to: '/sync', label: 'Sync' },
  { to: '/settings', label: 'Settings' },
];

export function App() {
  return (
    <Layout title="Agent Float" nav={NAV}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/transact/:type" element={<Transact />} />
        <Route path="/history" element={<History />} />
        <Route path="/close" element={<CloseDay />} />
        <Route path="/sync" element={<SyncIssues />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}

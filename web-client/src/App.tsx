import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { Layout } from './components/Layout';
import { useAuth } from './lib/auth';
import { CardPage } from './pages/CardPage';
import { DashboardPage } from './pages/DashboardPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { InvestmentsPage } from './pages/InvestmentsPage';
import { LoginPage } from './pages/LoginPage';
import { PayPage } from './pages/PayPage';
import { PixPage } from './pages/PixPage';
import { ProfilePage } from './pages/ProfilePage';
import { ReceiptPage } from './pages/ReceiptPage';
import { RegisterPage } from './pages/RegisterPage';
import { ScheduledPage } from './pages/ScheduledPage';
import { StatementPage } from './pages/StatementPage';
import { TransferPage } from './pages/TransferPage';

function Private({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? <Layout>{children}</Layout> : <Navigate to="/login" replace />;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? <Navigate to="/" replace /> : children;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
      <Route path="/cadastro" element={<PublicOnly><RegisterPage /></PublicOnly>} />
      <Route path="/recuperar-senha" element={<PublicOnly><ForgotPasswordPage /></PublicOnly>} />
      <Route path="/" element={<Private><DashboardPage /></Private>} />
      <Route path="/extrato" element={<Private><StatementPage /></Private>} />
      <Route path="/comprovante/:id" element={<Private><ReceiptPage /></Private>} />
      <Route path="/transferir" element={<Private><TransferPage /></Private>} />
      <Route path="/agendamentos" element={<Private><ScheduledPage /></Private>} />
      <Route path="/cartao" element={<Private><CardPage /></Private>} />
      <Route path="/pix" element={<Private><PixPage /></Private>} />
      <Route path="/pagar" element={<Private><PayPage /></Private>} />
      <Route path="/investimentos" element={<Private><InvestmentsPage /></Private>} />
      <Route path="/perfil" element={<Private><ProfilePage /></Private>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

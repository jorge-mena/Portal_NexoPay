import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router';
import { AuthProvider } from './context/AuthContext';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { MainLayout } from './components/layout/MainLayout';
import { LoginPage } from './pages/auth/LoginPage';

// Admin Views
import { MerchantsView } from './pages/admin/MerchantsView';
import { ReconciliationView } from './pages/admin/ReconciliationView';
import { HealthView } from './pages/admin/HealthView';

// Merchant Views
import { DashboardView } from './pages/merchant/DashboardView';
import { PaymentsView } from './pages/merchant/PaymentsView';
import { RefundsView } from './pages/merchant/RefundsView';
import { PayoutsView } from './pages/merchant/PayoutsView';
import { WebhooksView } from './pages/merchant/WebhooksView';
import { DevToolsView } from './pages/merchant/DevToolsView';

export const App: React.FC = () => {
  return (
    <Router>
      <AuthProvider>
        <Routes>
          {/* Ruta pública de login */}
          <Route path="/login" element={<LoginPage />} />

          {/* Rutas Protegidas y Enrutamiento Condicional por Rol */}
          {/* 1. Módulo para Administradores de Plataforma (PLATFORM_ADMIN) */}
          <Route element={<ProtectedRoute allowedRoles={['PLATFORM_ADMIN']} />}>
            <Route element={<MainLayout />}>
              <Route path="/admin/merchants" element={<MerchantsView />} />
              <Route path="/admin/reconciliation" element={<ReconciliationView />} />
              <Route path="/admin/health" element={<HealthView />} />
              <Route path="/admin/*" element={<Navigate to="/admin/merchants" replace />} />
            </Route>
          </Route>

          {/* 2. Módulo para Administradores del Comercio (MERCHANT_ADMIN) */}
          <Route element={<ProtectedRoute allowedRoles={['MERCHANT_ADMIN']} />}>
            <Route element={<MainLayout />}>
              <Route path="/merchant/dashboard" element={<DashboardView />} />
              <Route path="/merchant/payments" element={<PaymentsView />} />
              <Route path="/merchant/refunds" element={<RefundsView />} />
              <Route path="/merchant/payouts" element={<PayoutsView />} />
              <Route path="/merchant/webhooks" element={<WebhooksView />} />
              <Route path="/merchant/dev-tools" element={<DevToolsView />} />
              <Route path="/merchant/*" element={<Navigate to="/merchant/dashboard" replace />} />
            </Route>
          </Route>

          {/* Fallback de raíz: redirige a evaluación de sesión en ProtectedRoute o LoginPage */}
          <Route path="/" element={<Navigate to="/login" replace />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </AuthProvider>
    </Router>
  );
};

export default App;

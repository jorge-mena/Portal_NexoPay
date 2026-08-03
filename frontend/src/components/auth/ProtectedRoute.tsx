import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import type { DashboardRole } from '../../types/auth.types';
import { Loader2, ShieldCheck } from 'lucide-react';

interface ProtectedRouteProps {
  allowedRoles?: DashboardRole[];
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ allowedRoles }) => {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  // Mientras se hidrata la sesión o se reintenta el refresh por 401
  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-screen w-screen bg-background text-slate-200">
        <div className="relative flex items-center justify-center p-6 rounded-2xl bg-surface border border-border shadow-2xl shadow-primary/10 space-y-4 flex-col max-w-sm text-center">
          <div className="relative">
            <div className="w-14 h-14 rounded-full border-4 border-primary/20 animate-pulse" />
            <Loader2 className="w-10 h-10 animate-spin text-primary absolute top-2 left-2" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-white">Verificando sesión segura</h3>
            <p className="text-xs text-slate-400">Validando cookies httpOnly y revocación por Token Versioning...</p>
          </div>
          <div className="pt-2 border-t border-border/60 w-full flex items-center justify-center space-x-1.5 text-[11px] text-emerald-400">
            <ShieldCheck className="w-4 h-4" />
            <span>Conexión Encriptada de Grado Bancario</span>
          </div>
        </div>
      </div>
    );
  }

  // Si no existe sesión válida o falló el intento de refresh
  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // Enforcement de UX para separar vistas por rol (la seguridad real está en los Guards de NestJS)
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    const defaultRedirect =
      user.role === 'PLATFORM_ADMIN' ? '/admin/merchants' : '/merchant/dashboard';
    return <Navigate to={defaultRedirect} replace />;
  }

  return <Outlet />;
};

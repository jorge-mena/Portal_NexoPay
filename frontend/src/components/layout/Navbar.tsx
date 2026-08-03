import React from 'react';
import { useAuth } from '../../context/AuthContext';
import { LogOut, KeyRound, ShieldCheck, UserCircle } from 'lucide-react';

interface NavbarProps {
  onOpenChangePassword: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ onOpenChangePassword }) => {
  const { user, logout } = useAuth();

  if (!user) return null;

  return (
    <header className="h-16 border-b border-border/70 bg-surface/40 backdrop-blur-md px-8 flex items-center justify-between z-20 shrink-0">
      {/* Estado de Seguridad de Sesión */}
      <div className="flex items-center space-x-3">
        <div className="flex items-center space-x-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-medium">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span>Sesión httpOnly Activa (Token Versioning)</span>
        </div>
      </div>

      {/* Menú y Acciones de Usuario */}
      <div className="flex items-center space-x-4">
        <button
          onClick={onOpenChangePassword}
          className="flex items-center space-x-2 px-3.5 py-2 rounded-xl bg-card hover:bg-white/10 border border-border text-xs font-medium text-slate-200 hover:text-white transition-all shadow-sm"
          title="Cambiar contraseña y revocar sesiones obsoletas"
        >
          <KeyRound className="w-4 h-4 text-primary-light" />
          <span>Cambiar Contraseña</span>
        </button>

        <div className="h-6 w-[1px] bg-border/80" />

        <div className="flex items-center space-x-3">
          <div className="text-right hidden sm:block">
            <div className="text-xs font-semibold text-slate-200">{user.email}</div>
            <div className="text-[10px] uppercase tracking-wide text-slate-400 font-mono">
              {user.role === 'PLATFORM_ADMIN' ? 'Administrador de Plataforma' : 'Operador de Comercio'}
            </div>
          </div>
          <div className="w-9 h-9 rounded-xl bg-primary/10 border border-primary/30 flex items-center justify-center text-primary-light shadow-inner">
            <UserCircle className="w-6 h-6" />
          </div>
        </div>

        <button
          onClick={logout}
          className="p-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 hover:text-rose-200 transition-colors shadow-sm"
          title="Cerrar sesión de forma segura"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};

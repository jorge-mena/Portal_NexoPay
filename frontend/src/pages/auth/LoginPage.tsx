import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import { Lock, Mail, Layers, ShieldCheck, ArrowRight, Loader2, AlertCircle } from 'lucide-react';

export const LoginPage: React.FC = () => {
  const { login, user, error, clearError, isLoading: authLoading } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const from = (location.state as any)?.from?.pathname;

  useEffect(() => {
    // Si ya existe sesión activa, redirigir al dashboard correspondiente
    if (user && !authLoading) {
      if (from) {
        navigate(from, { replace: true });
      } else {
        const defaultRoute = user.role === 'PLATFORM_ADMIN' ? '/admin/merchants' : '/merchant/dashboard';
        navigate(defaultRoute, { replace: true });
      }
    }
  }, [user, authLoading, navigate, from]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearError();
    setIsSubmitting(true);

    try {
      await login(email, password);
      // La navegación es disparada automáticamente por el useEffect al actualizarse `user`
    } catch {
      // El error es capturado e inyectado en el AuthContext
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-screen relative flex items-center justify-center bg-background overflow-hidden p-4">
      {/* Luces decorativas de fondo (Orbs) */}
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-primary/20 rounded-full blur-[120px] pointer-events-none animate-pulse" />
      <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-emerald-500/15 rounded-full blur-[120px] pointer-events-none" />

      <div className="w-full max-w-md z-10">
        {/* Tarjeta Glassmórfica Principal */}
        <div className="border bg-surface/80 backdrop-blur-xl border-border rounded-2xl shadow-2xl shadow-primary/10 overflow-hidden">
          {/* Header */}
          <div className="p-8 pb-6 text-center space-y-3 border-b border-border/60 bg-gradient-to-b from-white/[0.03] to-transparent">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-tr from-primary to-emerald-400 flex items-center justify-center text-white shadow-lg shadow-primary/25 ring-1 ring-white/20">
              <Layers className="w-8 h-8" />
            </div>
            <div className="space-y-1">
              <h1 className="text-2xl font-bold tracking-tight text-white flex items-center justify-center gap-2">
                <span>NexoPay</span>
                <span className="text-xs uppercase font-mono px-2 py-0.5 rounded-full bg-primary/20 text-primary-light border border-primary/40">
                  Dashboard
                </span>
              </h1>
              <p className="text-xs text-slate-400">
                Plataforma de Pagos, Retiros y Conciliación Contable
              </p>
            </div>
          </div>

          {/* Formulario */}
          <form onSubmit={handleSubmit} className="p-8 space-y-5">
            {error && (
              <div className="flex items-start space-x-3 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs animate-fadeIn">
                <AlertCircle className="w-5 h-5 shrink-0 text-rose-400 mt-0.5" />
                <div className="space-y-0.5">
                  <span className="font-semibold block text-rose-200">Error de Autenticación</span>
                  <span>{error}</span>
                </div>
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center space-x-1.5">
                  <Mail className="w-3.5 h-3.5 text-primary-light" />
                  <span>Correo Electrónico</span>
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@nexopay.platform"
                  className="w-full px-4 py-3 bg-background/80 border border-border rounded-xl text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary transition-all font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5 flex items-center space-x-1.5">
                  <Lock className="w-3.5 h-3.5 text-primary-light" />
                  <span>Contraseña</span>
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••••••"
                  className="w-full px-4 py-3 bg-background/80 border border-border rounded-xl text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary transition-all"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3.5 rounded-xl bg-gradient-to-r from-primary to-indigo-600 hover:from-primary-hover hover:to-indigo-700 text-white font-semibold text-sm shadow-lg shadow-primary/25 hover:shadow-primary/40 flex items-center justify-center space-x-2 transition-all disabled:opacity-50 group"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Validando Sesión...</span>
                </>
              ) : (
                <>
                  <span>Ingresar a la Consola</span>
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                </>
              )}
            </button>
          </form>

          {/* Footer de Seguridad */}
          <div className="px-8 py-5 bg-card/60 border-t border-border/60 flex items-start space-x-3 text-[11px] text-slate-400">
            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <span className="text-slate-200 font-medium block flex items-center gap-1.5">
                <span>Aislamiento PCI DSS & Token Versioning</span>
                <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              </span>
              <p className="leading-relaxed text-slate-400/90">
                Sus credenciales nunca persisten en localStorage ni en scripts. Las sesiones se protegen mediante cookies <code>httpOnly</code> firmadas criptográficamente.
              </p>
            </div>
          </div>
        </div>

        {/* Footer externo */}
        <p className="text-center text-xs text-slate-500 mt-6 font-mono">
          NexoPay Architecture © 2026 — Advanced Security
        </p>
      </div>
    </div>
  );
};

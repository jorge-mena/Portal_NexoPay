import React from 'react';
import { NavLink, useLocation } from 'react-router';
import { useAuth } from '../../context/AuthContext';
import {
  Building2,
  Scale,
  Activity,
  Wallet,
  CreditCard,
  RotateCcw,
  ArrowUpRight,
  Webhook,
  Layers,
  ShieldAlert,
  Terminal,
} from 'lucide-react';

interface NavItem {
  title: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
}

export const Sidebar: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();

  if (!user) return null;

  const isPlatformAdmin = user.role === 'PLATFORM_ADMIN';

  // Opciones condicionales según rol (UX enforcement)
  const platformNavItems: NavItem[] = [
    {
      title: 'Comercios & Vault',
      path: '/admin/merchants',
      icon: Building2,
      description: 'Gestión de tenants e integración PCI',
    },
    {
      title: 'Conciliación Nocturna',
      path: '/admin/reconciliation',
      icon: Scale,
      description: 'Auditoría contable y balances de masa monetaria',
    },
    {
      title: 'Salud del Sistema',
      path: '/admin/health',
      icon: Activity,
      description: 'Monitoreo de outbox, webhooks y k8s probes',
    },
  ];

  const merchantNavItems: NavItem[] = [
    {
      title: 'Balance & Resumen',
      path: '/merchant/dashboard',
      icon: Wallet,
      description: 'Saldos disponibles, retenidos y pendientes',
    },
    {
      title: 'Pagos & Cobros',
      path: '/merchant/payments',
      icon: CreditCard,
      description: 'Historial de PaymentIntents y cobros con tarjeta',
    },
    {
      title: 'Reembolsos',
      path: '/merchant/refunds',
      icon: RotateCcw,
      description: 'Gestión de devoluciones a tarjetahabientes',
    },
    {
      title: 'Retiros (Payouts)',
      path: '/merchant/payouts',
      icon: ArrowUpRight,
      description: 'Transferencias a cuentas bancarias externas',
    },
    {
      title: 'Webhooks & Eventos',
      path: '/merchant/webhooks',
      icon: Webhook,
      description: 'Endpoints de notificación asíncrona de eventos',
    },
    {
      title: 'Herramientas / DevTools',
      path: '/merchant/dev-tools',
      icon: Terminal,
      description: 'Sandbox, simuladores y apertura de Checkout Público',
    },
  ];

  const currentNavItems = isPlatformAdmin ? platformNavItems : merchantNavItems;

  return (
    <aside className="w-72 border-r border-border/70 bg-surface/50 backdrop-blur-md flex flex-col shrink-0">
      {/* Brand Header */}
      <div className="p-6 border-b border-border/70 flex items-center space-x-3.5">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-primary to-emerald-400 flex items-center justify-center text-white shadow-lg shadow-primary/20 ring-1 ring-white/20">
          <Layers className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-lg font-bold text-white tracking-tight flex items-center gap-1.5">
            <span>NexoPay</span>
            <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-primary/20 text-primary-light ring-1 ring-primary/40">
              PRO
            </span>
          </h1>
          <p className="text-[11px] text-slate-400 font-medium">Payment Gateway Engine</p>
        </div>
      </div>

      {/* Role Tag & Workspace */}
      <div className="p-4 mx-3 mt-4 rounded-xl border border-border bg-card/60">
        <div className="flex items-center justify-between">
          <span className="text-[11px] uppercase tracking-wider font-semibold text-slate-400">Entorno Activo</span>
          {isPlatformAdmin ? (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/40 flex items-center gap-1">
              <ShieldAlert className="w-3 h-3 text-indigo-400" />
              PLATFORM
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40">
              MERCHANT
            </span>
          )}
        </div>
        <p className="mt-2 text-xs font-mono text-slate-200 truncate" title={user.email}>
          {user.email}
        </p>
        {user.merchantId && (
          <p className="mt-0.5 text-[11px] font-mono text-slate-400 truncate" title={`ID: ${user.merchantId}`}>
            ID: {user.merchantId}
          </p>
        )}
      </div>

      {/* Navigation List */}
      <nav className="flex-1 px-3 py-4 space-y-1.5 overflow-y-auto">
        <div className="px-3 pb-2 text-[11px] uppercase tracking-wider font-semibold text-slate-500">
          {isPlatformAdmin ? 'Administración de Consola' : 'Operaciones del Comercio'}
        </div>
        {currentNavItems.map((item) => {
          const Icon = item.icon;
          const isActive = location.pathname.startsWith(item.path);

          return (
            <NavLink
              key={item.path}
              to={item.path}
              className={`group relative flex items-center space-x-3.5 px-3.5 py-3 rounded-xl transition-all ${
                isActive
                  ? 'bg-gradient-to-r from-primary/20 to-transparent border-l-4 border-primary text-white shadow-md shadow-primary/5 font-semibold'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04] border-l-4 border-transparent'
              }`}
            >
              <div
                className={`p-2 rounded-lg transition-colors ${
                  isActive
                    ? 'bg-primary/20 text-primary-light shadow-inner'
                    : 'bg-background/80 text-slate-400 group-hover:text-slate-200 group-hover:bg-white/10'
                }`}
              >
                <Icon className="w-5 h-5" />
              </div>
              <div className="overflow-hidden">
                <div className="text-sm tracking-tight truncate">{item.title}</div>
                <div className="text-[11px] text-slate-500 group-hover:text-slate-400 truncate font-normal">
                  {item.description}
                </div>
              </div>
            </NavLink>
          );
        })}
      </nav>

      {/* Footer Info */}
      <div className="p-4 mx-3 mb-4 rounded-xl bg-gradient-to-b from-card/30 to-background border border-border/60 text-[11px] text-slate-500 space-y-1">
        <div className="flex justify-between items-center text-slate-400 font-mono">
          <span>PCI DSS Level 1</span>
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
        </div>
        <div className="truncate">Token Versioning: Resiliente</div>
      </div>
    </aside>
  );
};

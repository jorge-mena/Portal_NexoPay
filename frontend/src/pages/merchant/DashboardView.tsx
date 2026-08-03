import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import { useNavigate } from 'react-router';
import {
  Wallet,
  Clock,
  ArrowUpRight,
  ArrowDownLeft,
  RotateCcw,
  Sliders,
  Loader2,
  AlertCircle,
  RefreshCw,
  TrendingUp,
  ArrowRight,
  ShieldCheck,
  Calendar,
} from 'lucide-react';

interface BalanceSummary {
  currency: string;
  availableBalance: string;
  pendingBalance: string;
  updatedAt: string;
}

interface BalanceTransaction {
  id: string;
  object: string;
  type: string; // 'charge' | 'refund' | 'payout' | 'adjustment'
  amount: number;
  fee: number;
  net: number;
  currency: string;
  balanceAfter: number;
  paymentIntentId?: string | null;
  refundId?: string | null;
  payoutId?: string | null;
  description?: string | null;
  createdAt: string;
}

export const DashboardView: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  
  const [balance, setBalance] = useState<BalanceSummary | null>(null);
  const [transactions, setTransactions] = useState<BalanceTransaction[]>([]);
  const [isLoadingBalance, setIsLoadingBalance] = useState<boolean>(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [filterType, setFilterType] = useState<string>('');

  const fetchDashboardData = async () => {
    if (!user || user.role !== 'MERCHANT_ADMIN') return;
    setError(null);
    setIsLoadingBalance(true);
    setIsLoadingHistory(true);

    try {
      // 1. Consultar balance en vivo
      const balRes = await api.get('/balance');
      setBalance(balRes.data);
    } catch (err: any) {
      // Si el balance aún no existe o hay error leve, mantener por defecto
    } finally {
      setIsLoadingBalance(false);
    }

    try {
      // 2. Consultar historial de transacciones en balance
      const historyRes = await api.get('/balance/history', {
        params: {
          limit: 15,
          offset: 0,
          type: filterType || undefined,
        },
      });
      if (historyRes.data && Array.isArray(historyRes.data.data)) {
        setTransactions(historyRes.data.data);
      }
    } catch (err: any) {
      setError('No se pudo cargar el historial financiero en tiempo real.');
    } finally {
      setIsLoadingHistory(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, [user, filterType]);

  const getTransactionBadge = (type: string) => {
    switch (type.toLowerCase()) {
      case 'charge':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-xs font-semibold uppercase tracking-wider">
            <ArrowDownLeft className="w-3.5 h-3.5" />
            <span>CHARGE (Cobro)</span>
          </span>
        );
      case 'refund':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-400 border border-rose-500/30 text-xs font-semibold uppercase tracking-wider">
            <RotateCcw className="w-3.5 h-3.5" />
            <span>REFUND (Reembolso)</span>
          </span>
        );
      case 'payout':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-indigo-500/10 text-indigo-400 border border-indigo-500/30 text-xs font-semibold uppercase tracking-wider">
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>PAYOUT (Liquidación)</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/30 text-xs font-semibold uppercase tracking-wider">
            <Sliders className="w-3.5 h-3.5" />
            <span>ADJUSTMENT (Ajuste)</span>
          </span>
        );
    }
  };

  const formatCurrency = (amount: number, currency = 'USD') => {
    const isNegative = amount < 0;
    const abs = Math.abs(amount);
    const prefix = isNegative ? '-$' : '$';
    return `${prefix}${abs.toFixed(2)} ${currency.toUpperCase()}`;
  };

  const formatDate = (isoString: string) => {
    const date = new Date(isoString);
    return date.toLocaleString('es-ES', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Banner Superior de Resumen y Merchant Identifiers */}
      <div className="p-8 rounded-3xl bg-gradient-to-r from-surface via-card to-indigo-950/30 border border-border shadow-2xl relative overflow-hidden">
        <div className="absolute -right-12 -bottom-12 w-80 h-80 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2.5">
            <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-primary/15 border border-primary/30 text-indigo-300 text-xs font-mono shadow-inner">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Merchant Account ID: {user?.merchantId ?? 'Sesión Administrativa'}</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
              Balance y Estado Financiero
            </h1>
            <p className="text-sm text-slate-300 max-w-2xl leading-relaxed">
              Monitoreo contable en tiempo real del comercio. Consulta de fondos liquidados disponibles para transferencia y masa monetaria retenida en periodo de gracia anti-fraude.
            </p>
          </div>

          <div className="flex items-center space-x-3 self-start lg:self-auto">
            <button
              onClick={fetchDashboardData}
              disabled={isLoadingBalance || isLoadingHistory}
              className="p-3 rounded-2xl bg-card hover:bg-card/80 border border-border text-slate-300 transition-colors shadow-lg disabled:opacity-50"
              title="Refrescar saldos y movimientos"
            >
              <RefreshCw className={`w-5 h-5 ${isLoadingBalance ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={() => navigate('/merchant/payouts')}
              className="flex items-center justify-center space-x-2 px-6 py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white font-bold text-sm shadow-xl shadow-emerald-500/25 transition-all transform hover:-translate-y-0.5 active:translate-y-0"
            >
              <ArrowUpRight className="w-5 h-5" />
              <span>Solicitar Retiro (Payout)</span>
            </button>
          </div>
        </div>
      </div>

      {/* Tarjetas de Balance: Disponible y Pendiente */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Available Balance Card */}
        <div className="p-7 rounded-3xl bg-surface border border-border/80 shadow-xl relative overflow-hidden group hover:border-emerald-500/50 transition-all duration-300">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase font-mono tracking-wider text-slate-400 font-bold">
              Saldo Disponible (Liquidado)
            </span>
            <div className="p-3 rounded-2xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shadow-inner group-hover:scale-105 transition-transform">
              <Wallet className="w-6 h-6" />
            </div>
          </div>
          <div className="mt-5 flex items-baseline space-x-2">
            {isLoadingBalance ? (
              <div className="flex items-center space-x-2.5 text-slate-400 text-lg py-1">
                <Loader2 className="w-6 h-6 animate-spin text-emerald-400" />
                <span className="text-sm font-medium">Sincronizando con Postgres...</span>
              </div>
            ) : (
              <>
                <span className="text-4xl font-black text-white font-mono tracking-tight">
                  {balance ? `$${Number(balance.availableBalance).toFixed(2)}` : '$0.00'}
                </span>
                <span className="text-sm font-bold text-emerald-400 font-mono">
                  {balance?.currency ?? 'USD'}
                </span>
              </>
            )}
          </div>
          <p className="mt-3 text-xs text-slate-400 flex items-center gap-2 pt-3 border-t border-border/60">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>Fondos verificados y disponibles para transferencia inmediata.</span>
          </p>
        </div>

        {/* Pending Balance Card */}
        <div className="p-7 rounded-3xl bg-surface border border-border/80 shadow-xl relative overflow-hidden group hover:border-amber-500/50 transition-all duration-300">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase font-mono tracking-wider text-slate-400 font-bold">
              Saldo Pendiente (En Ventana T+2)
            </span>
            <div className="p-3 rounded-2xl bg-amber-500/10 text-amber-400 border border-amber-500/20 shadow-inner group-hover:scale-105 transition-transform">
              <Clock className="w-6 h-6" />
            </div>
          </div>
          <div className="mt-5 flex items-baseline space-x-2">
            {isLoadingBalance ? (
              <div className="flex items-center space-x-2.5 text-slate-400 text-lg py-1">
                <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
                <span className="text-sm font-medium">Sincronizando con Postgres...</span>
              </div>
            ) : (
              <>
                <span className="text-4xl font-black text-white font-mono tracking-tight">
                  {balance ? `$${Number(balance.pendingBalance).toFixed(2)}` : '$0.00'}
                </span>
                <span className="text-sm font-bold text-amber-400 font-mono">
                  {balance?.currency ?? 'USD'}
                </span>
              </>
            )}
          </div>
          <p className="mt-3 text-xs text-slate-400 flex items-center gap-2 pt-3 border-t border-border/60">
            <span className="w-2 h-2 rounded-full bg-amber-500" />
            <span>Cobros recientes en proceso de liquidación o garantía de chargebacks.</span>
          </p>
        </div>
      </div>

      {/* Sección de Historial del Balance */}
      <div className="space-y-4 pt-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/30 text-indigo-400">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white tracking-tight">Historial de Movimientos (Asientos)</h2>
              <p className="text-xs text-slate-400">Registro inmutable del libro mayor para cada operación de su cuenta</p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <span className="text-xs text-slate-400 font-medium">Filtrar por tipo:</span>
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="px-3.5 py-2 rounded-xl bg-card border border-border text-xs text-white font-medium focus:outline-none focus:border-indigo-500 transition-colors cursor-pointer"
            >
              <option value="">Todos los movimientos</option>
              <option value="CHARGE">Cobros (CHARGE)</option>
              <option value="REFUND">Reembolsos (REFUND)</option>
              <option value="PAYOUT">Liquidaciones (PAYOUT)</option>
              <option value="ADJUSTMENT">Ajustes (ADJUSTMENT)</option>
            </select>
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center space-x-3 font-medium">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Tabla de Movimientos */}
        <div className="rounded-3xl bg-surface border border-border/80 shadow-2xl overflow-hidden">
          {isLoadingHistory ? (
            <div className="py-20 text-center text-slate-400 space-y-3">
              <Loader2 className="w-10 h-10 animate-spin mx-auto text-indigo-500" />
              <p className="text-sm font-medium">Cargando transacciones en el libro mayor del comercio...</p>
            </div>
          ) : transactions.length === 0 ? (
            <div className="py-20 text-center text-slate-400 space-y-4">
              <div className="w-16 h-16 mx-auto rounded-full bg-card border border-border flex items-center justify-center text-slate-500">
                <Sliders className="w-8 h-8" />
              </div>
              <div>
                <p className="text-base font-semibold text-white">No se encontraron movimientos financieros</p>
                <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                  Aún no se han registrado cobros ni reembolsos para su comercio en este filtro de búsqueda.
                </p>
              </div>
              <button
                onClick={() => navigate('/merchant/payments')}
                className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-indigo-600/20 text-indigo-400 border border-indigo-500/30 hover:bg-indigo-600/30 text-xs font-semibold transition-all"
              >
                <span>Ver módulo de Pagos</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border/80 bg-card/60 text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-4 px-6">Tipo</th>
                    <th className="py-4 px-6">Monto Bruto</th>
                    <th className="py-4 px-6">Comisión / Fee</th>
                    <th className="py-4 px-6 text-right">Neto Contable</th>
                    <th className="py-4 px-6">Saldo Posterior</th>
                    <th className="py-4 px-6">Fecha y Hora</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40">
                  {transactions.map((tx) => {
                    const isPositiveNet = tx.net >= 0;
                    return (
                      <tr
                        key={tx.id}
                        className="hover:bg-card/40 transition-colors group"
                      >
                        <td className="py-4 px-6">
                          <div className="space-y-1">
                            {getTransactionBadge(tx.type)}
                            <p className="text-[10px] font-mono text-slate-400 pl-1 truncate max-w-[200px]" title={tx.id}>
                              ID: {tx.id.slice(0, 8)}...{tx.id.slice(-6)}
                            </p>
                          </div>
                        </td>
                        <td className="py-4 px-6 font-mono text-white text-sm font-semibold">
                          {formatCurrency(tx.amount, tx.currency)}
                        </td>
                        <td className="py-4 px-6 font-mono text-slate-400 text-xs">
                          {tx.fee !== 0 ? formatCurrency(tx.fee, tx.currency) : '$0.00'}
                        </td>
                        <td className="py-4 px-6 text-right font-mono font-bold text-sm">
                          <span className={`inline-block px-2.5 py-1 rounded-lg border ${
                            isPositiveNet 
                              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' 
                              : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                          }`}>
                            {isPositiveNet ? '+' : ''}{formatCurrency(tx.net, tx.currency)}
                          </span>
                        </td>
                        <td className="py-4 px-6 font-mono text-slate-300 text-xs font-semibold">
                          ${tx.balanceAfter.toFixed(2)} {tx.currency.toUpperCase()}
                        </td>
                        <td className="py-4 px-6 text-slate-400 text-[11px] font-medium">
                          <div className="flex items-center space-x-1.5">
                            <Calendar className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                            <span>{formatDate(tx.createdAt)}</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

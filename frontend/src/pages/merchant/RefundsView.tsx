import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import { useNavigate } from 'react-router';
import {
  RotateCcw,
  Loader2,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Clock,
  ArrowUpRight,
  RefreshCw,
  Calendar,
  ShieldCheck,
  Tag,
} from 'lucide-react';

interface RefundItem {
  id: string;
  object: string;
  paymentIntentId: string;
  amount: number;
  currency: string;
  status: string;
  reason?: string;
  createdAt: string;
  updatedAt: string;
}

export const RefundsView: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [refunds, setRefunds] = useState<RefundItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const fetchRefunds = async () => {
    if (!user || user.role !== 'MERCHANT_ADMIN') return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await api.get('/refunds');
      if (Array.isArray(res.data)) {
        setRefunds(res.data);
      }
    } catch (err: any) {
      setError('No se pudieron obtener los registros de reembolsos.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchRefunds();
  }, [user]);

  const getStatusBadge = (status: string) => {
    switch (status.toLowerCase()) {
      case 'succeeded':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[11px] font-bold uppercase tracking-wide">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
            <span>Succeeded (Acreditado)</span>
          </span>
        );
      case 'pending':
      case 'processing':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/40 text-[11px] font-bold uppercase tracking-wide animate-pulse">
            <Clock className="w-3.5 h-3.5 shrink-0 text-amber-400" />
            <span>En Proceso</span>
          </span>
        );
      case 'failed':
      case 'canceled':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/30 text-[11px] font-bold uppercase tracking-wide">
            <XCircle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
            <span>{status}</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-slate-500/10 text-slate-400 border border-slate-500/30 text-[11px] font-bold uppercase tracking-wide">
            <span>{status}</span>
          </span>
        );
    }
  };

  const getReasonLabel = (reason?: string) => {
    if (!reason) return <span className="text-slate-500 italic text-xs">Sin especificar</span>;
    switch (reason) {
      case 'requested_by_customer':
        return 'Solicitado por el cliente';
      case 'duplicate':
        return 'Cobro duplicado';
      case 'fraudulent':
        return 'Sospecha o prevención de fraude';
      default:
        return reason;
    }
  };

  const formatCurrency = (amount: number, currency = 'usd') => {
    return `$${Number(amount).toFixed(2)} ${currency.toUpperCase()}`;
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
      {/* Banner de Cabecera */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6 p-8 rounded-3xl bg-gradient-to-r from-surface via-card to-rose-950/20 border border-border shadow-2xl relative overflow-hidden">
        <div className="flex items-center space-x-5 relative z-10">
          <div className="p-4 rounded-2xl bg-rose-500/10 text-rose-400 border border-rose-500/30 shadow-inner">
            <RotateCcw className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <div className="inline-flex items-center space-x-2 px-2.5 py-0.5 rounded-md bg-rose-500/10 text-rose-300 text-[10px] font-mono font-bold uppercase tracking-wider border border-rose-500/20">
              <span>Conciliación T+0</span>
            </div>
            <h1 className="text-3xl font-extrabold text-white tracking-tight">
              Historial de Reembolsos (Refunds)
            </h1>
            <p className="text-sm text-slate-400 max-w-2xl">
              Registro contable de devoluciones ejecutadas por el comercio hacia tarjetahabientes. Cada asiento está enlazado directamente al PaymentIntent de origen en el libro mayor.
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-3 self-start lg:self-auto">
          <button
            onClick={fetchRefunds}
            disabled={isLoading}
            className="inline-flex items-center justify-center space-x-2 px-5 py-3 rounded-2xl bg-card hover:bg-card/80 text-slate-200 border border-border transition-all shadow-md font-semibold text-sm disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 text-rose-400 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Actualizar Listado</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center space-x-3 font-medium">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Tabla Principal de Reembolsos */}
      <div className="rounded-3xl bg-surface border border-border/80 shadow-2xl overflow-hidden">
        {isLoading ? (
          <div className="py-24 text-center text-slate-400 space-y-3">
            <Loader2 className="w-10 h-10 animate-spin mx-auto text-rose-500" />
            <p className="text-sm font-medium">Consultando registros de reembolso del libro mayor...</p>
          </div>
        ) : refunds.length === 0 ? (
          <div className="py-20 text-center text-slate-400 space-y-4">
            <div className="w-16 h-16 mx-auto rounded-full bg-card border border-border flex items-center justify-center text-slate-500">
              <RotateCcw className="w-8 h-8" />
            </div>
            <div>
              <p className="text-base font-semibold text-white">No se han emitido reembolsos</p>
              <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                Las devoluciones procesadas desde el módulo de Pagos o mediante llamadas a la API de servidor aparecerán aquí en tiempo real.
              </p>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-border/80 bg-card/60 text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                  <th className="py-4 px-6">Refund ID</th>
                  <th className="py-4 px-6">PaymentIntent Origen</th>
                  <th className="py-4 px-6">Monto Devuelto</th>
                  <th className="py-4 px-6">Motivo / Razón</th>
                  <th className="py-4 px-6">Estado</th>
                  <th className="py-4 px-6">Fecha y Hora</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {refunds.map((ref) => {
                  return (
                    <tr key={ref.id} className="hover:bg-card/50 transition-colors group">
                      <td className="py-4 px-6 font-mono text-white text-xs font-semibold">
                        <span className="truncate max-w-[160px] text-rose-300 block" title={ref.id}>
                          {ref.id}
                        </span>
                      </td>
                      <td className="py-4 px-6">
                        <button
                          onClick={() => navigate('/merchant/payments')}
                          className="inline-flex items-center space-x-1.5 px-3 py-1 rounded-xl bg-indigo-600/10 hover:bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 text-xs font-mono transition-all group-hover:border-indigo-400/50"
                          title="Ir al módulo de Pagos para ver el detalle de este PaymentIntent"
                        >
                          <span className="truncate max-w-[150px]">{ref.paymentIntentId}</span>
                          <ArrowUpRight className="w-3.5 h-3.5 shrink-0 text-indigo-400" />
                        </button>
                      </td>
                      <td className="py-4 px-6 font-mono font-extrabold text-sm text-rose-400">
                        -{formatCurrency(ref.amount, ref.currency)}
                      </td>
                      <td className="py-4 px-6 text-slate-300 font-medium">
                        <div className="flex items-center space-x-1.5">
                          <Tag className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          <span>{getReasonLabel(ref.reason)}</span>
                        </div>
                      </td>
                      <td className="py-4 px-6">
                        {getStatusBadge(ref.status)}
                      </td>
                      <td className="py-4 px-6 text-slate-400 text-[11px] font-medium">
                        <div className="flex items-center space-x-1.5">
                          <Calendar className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                          <span>{formatDate(ref.createdAt)}</span>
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

      {/* Nota Explicativa de Negocio sobre Comisiones en Reembolsos */}
      <div className="p-5 rounded-2xl bg-card border border-border/80 flex items-start space-x-3 text-xs text-slate-400">
        <ShieldCheck className="w-5 h-5 text-indigo-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold text-white uppercase font-mono tracking-wider text-[11px]">
            Política del Libro Mayor en Reembolsos
          </p>
          <p className="leading-relaxed text-[11px]">
            Al emitir un reembolso al cliente, el monto devuelto es debitado en su totalidad del <strong>Saldo Disponible</strong> o <strong>Pendiente</strong> del comercio. Conformando el estándar financiero, la tarifa original por procesamiento de cobro no es reembolsable ni modificada.
          </p>
        </div>
      </div>
    </div>
  );
};

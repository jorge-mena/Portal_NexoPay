import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import {
  ArrowUpRight,
  Wallet,
  Loader2,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  Calendar,
  Building2,
  Check,
  Zap,
  Info,
} from 'lucide-react';

interface Balance {
  availableBalance: number;
  pendingBalance: number;
  currency: string;
}

interface PayoutItem {
  id: string;
  object: string;
  merchantId: string;
  amount: number;
  currency: string;
  status: string;
  destinationDescription: string;
  failureReason?: string;
  createdAt: string;
  updatedAt: string;
}

export const PayoutsView: React.FC = () => {
  const { user } = useAuth();

  const [balance, setBalance] = useState<Balance | null>(null);
  const [payouts, setPayouts] = useState<PayoutItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Estados para el Modal de Payout (protegido por idempotencia en frontend)
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [amountInput, setAmountInput] = useState<string>('');
  const [destination, setDestination] = useState<string>('Cuenta Bancaria Principal - IBAN ES**9482');
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalSuccess, setModalSuccess] = useState<string | null>(null);

  const fetchData = async () => {
    if (!user || user.role !== 'MERCHANT_ADMIN') return;
    setIsLoading(true);
    setError(null);
    try {
      const [balanceRes, payoutsRes] = await Promise.all([
        api.get('/balance'),
        api.get('/payouts'),
      ]);
      if (balanceRes.data) setBalance(balanceRes.data);
      if (Array.isArray(payoutsRes.data)) setPayouts(payoutsRes.data);
    } catch (err: any) {
      setError('No se pudo cargar la información de saldos ni retiros bancarios.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user]);

  // Acción: Abrir Modal y generar UUID de idempotencia para la sesión
  const initPayoutModal = () => {
    setAmountInput(''); // Vacío implica retiro total
    setDestination('Cuenta Bancaria Principal - IBAN ES**9482');
    setIdempotencyKey(crypto.randomUUID()); // UUID único para esta sesión de solicitud de retiro
    setModalError(null);
    setModalSuccess(null);
    setIsModalOpen(true);
  };

  const handlePayoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Prevención estricta de doble envío/doble clic antes de ir al backend
    if (isSubmitting || !!modalSuccess) return;
    setIsSubmitting(true);
    setModalError(null);
    setModalSuccess(null);

    try {
      const payload: any = {
        destinationDescription: destination,
      };
      if (amountInput.trim() !== '') {
        const parsedAmount = parseFloat(amountInput);
        if (isNaN(parsedAmount) || parsedAmount < 0.5) {
          throw new Error('El monto mínimo para un retiro específico es 0.50.');
        }
        payload.amount = parsedAmount;
      }

      // Solicitud de retiro con cabecera de idempotencia
      await api.post('/payouts', payload, {
        headers: { 'x-idempotency-key': idempotencyKey },
      });

      setModalSuccess('¡Retiro solicitado exitosamente! Débito aplicado sobre saldo disponible en tiempo real.');
      // NUNCA optimista: consultamos el balance y la lista reales al backend para reflejar estado verídico en BD
      fetchData();

      setTimeout(() => {
        setIsModalOpen(false);
        setModalSuccess(null);
      }, 2500);
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || 'Error al procesar la solicitud de retiro.';
      setModalError(Array.isArray(msg) ? msg.join(', ') : msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const getStatusBadge = (status: string, failureReason?: string) => {
    switch (status.toLowerCase()) {
      case 'paid':
      case 'succeeded':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[11px] font-bold uppercase tracking-wide">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
            <span>Paid (Transferido)</span>
          </span>
        );
      case 'pending':
      case 'in_transit':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/40 text-[11px] font-bold uppercase tracking-wide animate-pulse">
            <Clock className="w-3.5 h-3.5 shrink-0 text-amber-400" />
            <span>Pending (En Tránsito)</span>
          </span>
        );
      case 'failed':
      case 'canceled':
        return (
          <div className="flex flex-col space-y-1">
            <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/30 text-[11px] font-bold uppercase tracking-wide w-fit">
              <XCircle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
              <span>Failed (Revertido a Saldo)</span>
            </span>
            {failureReason && (
              <span className="text-[10px] font-mono text-rose-300/80 pl-1">
                Motivo: {failureReason}
              </span>
            )}
          </div>
        );
      default:
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-slate-500/10 text-slate-400 border border-slate-500/30 text-[11px] font-bold uppercase tracking-wide">
            <span>{status}</span>
          </span>
        );
    }
  };

  const formatCurrency = (val: number, curr = 'usd') => {
    return `$${Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${curr.toUpperCase()}`;
  };

  const formatDate = (isoString: string) => {
    return new Date(isoString).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Cabecera y Resumen del Módulo */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6 p-8 rounded-3xl bg-gradient-to-r from-surface via-card to-emerald-950/20 border border-border shadow-2xl relative overflow-hidden">
        <div className="flex items-center space-x-5 relative z-10">
          <div className="p-4 rounded-2xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 shadow-inner">
            <ArrowUpRight className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <div className="inline-flex items-center space-x-2 px-2.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-300 text-[10px] font-mono font-bold uppercase tracking-wider border border-emerald-500/20">
              <span>Liquidaciones & Payouts</span>
            </div>
            <h1 className="text-3xl font-extrabold text-white tracking-tight">
              Retiros a Cuenta Bancaria
            </h1>
            <p className="text-sm text-slate-400 max-w-2xl">
              Transferencia de fondos liquidados desde su saldo disponible en el libro mayor hacia cuentas bancarias externas o instituciones receptoras.
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-3 self-start lg:self-auto">
          <button
            onClick={fetchData}
            disabled={isLoading}
            className="p-3 rounded-2xl bg-card hover:bg-card/80 text-slate-300 border border-border transition-all shadow-md"
            title="Refrescar saldos y retiros"
          >
            <RefreshCw className={`w-5 h-5 text-emerald-400 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={initPayoutModal}
            disabled={isLoading || !balance || balance.availableBalance <= 0}
            className="inline-flex items-center space-x-2.5 px-6 py-3.5 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-sm uppercase tracking-wider shadow-xl shadow-emerald-500/20 transition-all hover:scale-[1.02] active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ArrowUpRight className="w-5 h-5 text-white stroke-[2.5]" />
            <span>Solicitar Retiro</span>
          </button>
        </div>
      </div>

      {/* Badge muy visible para facilitar pruebas y demostración de fallos de liquidación */}
      <div className="p-5 rounded-2xl bg-amber-500/10 border-2 border-dashed border-amber-500/40 text-amber-300 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shadow-lg">
        <div className="flex items-center space-x-3.5">
          <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-400 shrink-0">
            <Zap className="w-6 h-6 animate-bounce" />
          </div>
          <div className="space-y-0.5">
            <p className="text-xs font-mono font-black tracking-wider uppercase text-amber-400">
              ⚡ Modo Test: Simulador de Fallo Bancario y Reversión Atómica
            </p>
            <p className="text-xs text-amber-200/90 leading-relaxed">
              Al solicitar un retiro con el monto exacto de <strong>$99.99</strong>, el consumidor de Kafka simulará un rechazo de institución bancaria receptora (<code>SIMULATED_BANK_ACCOUNT_INVALID</code>) y revertirá atómicamente el importe de vuelta a su saldo disponible con un asiento contable <code>ADJUSTMENT</code>.
            </p>
          </div>
        </div>
        <button
          onClick={() => {
            initPayoutModal();
            setAmountInput('99.99');
          }}
          className="px-4 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/50 font-mono font-bold text-xs uppercase transition-all shrink-0 self-start sm:self-auto"
        >
          Probar con $99.99
        </button>
      </div>

      {/* Tarjeta de Saldo Disponible */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="p-6 rounded-3xl bg-surface border border-border/80 shadow-xl relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between z-10">
            <span className="text-xs font-bold font-mono text-slate-400 uppercase tracking-wider">
              Balance Disponible para Retiro
            </span>
            <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <Wallet className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-6 z-10">
            {isLoading && !balance ? (
              <div className="h-10 w-36 bg-card animate-pulse rounded-lg" />
            ) : (
              <h2 className="text-4xl font-extrabold text-white font-mono tracking-tight">
                {balance ? formatCurrency(balance.availableBalance, balance.currency) : '$0.00 USD'}
              </h2>
            )}
            <p className="text-xs text-slate-400 mt-2">
              Fondos liquidados y listos para ser transferidos a su cuenta bancaria.
            </p>
          </div>
          <div className="absolute -bottom-6 -right-6 w-36 h-36 bg-emerald-500/5 rounded-full blur-2xl pointer-events-none" />
        </div>

        <div className="p-6 rounded-3xl bg-surface border border-border/80 shadow-xl relative overflow-hidden flex flex-col justify-between">
          <div className="flex items-center justify-between z-10">
            <span className="text-xs font-bold font-mono text-slate-400 uppercase tracking-wider">
              Saldo Pendiente (No Retirable)
            </span>
            <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
              <Clock className="w-5 h-5" />
            </div>
          </div>
          <div className="mt-6 z-10">
            {isLoading && !balance ? (
              <div className="h-10 w-36 bg-card animate-pulse rounded-lg" />
            ) : (
              <h2 className="text-4xl font-extrabold text-slate-300 font-mono tracking-tight">
                {balance ? formatCurrency(balance.pendingBalance, balance.currency) : '$0.00 USD'}
              </h2>
            )}
            <p className="text-xs text-slate-400 mt-2">
              Cobros en curso o por liberar según política de conciliación.
            </p>
          </div>
          <div className="absolute -bottom-6 -right-6 w-36 h-36 bg-amber-500/5 rounded-full blur-2xl pointer-events-none" />
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center space-x-3 font-medium">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Tabla de Payouts */}
      <div className="rounded-3xl bg-surface border border-border/80 shadow-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-border/70 bg-card/40 flex items-center justify-between">
          <h3 className="text-base font-bold text-white tracking-tight flex items-center space-x-2">
            <Building2 className="w-5 h-5 text-emerald-400" />
            <span>Historial de Retiros Solicitados</span>
          </h3>
          <span className="text-xs font-mono text-slate-400">Total: {payouts.length} retiros</span>
        </div>

        {isLoading ? (
          <div className="py-24 text-center text-slate-400 space-y-3">
            <Loader2 className="w-10 h-10 animate-spin mx-auto text-emerald-500" />
            <p className="text-sm font-medium">Cargando transferencias e historial bancario...</p>
          </div>
        ) : payouts.length === 0 ? (
          <div className="py-20 text-center text-slate-400 space-y-4">
            <div className="w-16 h-16 mx-auto rounded-full bg-card border border-border flex items-center justify-center text-slate-500">
              <ArrowUpRight className="w-8 h-8" />
            </div>
            <div>
              <p className="text-base font-semibold text-white">Sin retiros registrados</p>
              <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                Solicite retiros manuales para enviar su saldo disponible hacia su institución financiera externa.
              </p>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-border/80 bg-card/60 text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                  <th className="py-4 px-6">Payout ID</th>
                  <th className="py-4 px-6">Destino / Cuenta Bancaria</th>
                  <th className="py-4 px-6">Monto Retirado</th>
                  <th className="py-4 px-6">Estado de Transferencia</th>
                  <th className="py-4 px-6">Fecha y Hora</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {payouts.map((pay) => (
                  <tr key={pay.id} className="hover:bg-card/50 transition-colors">
                    <td className="py-4 px-6 font-mono text-white text-xs font-semibold">
                      <span className="truncate max-w-[160px] text-emerald-300 block" title={pay.id}>
                        {pay.id}
                      </span>
                    </td>
                    <td className="py-4 px-6 text-slate-200 font-medium">
                      <div className="flex items-center space-x-2">
                        <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
                        <span>{pay.destinationDescription}</span>
                      </div>
                    </td>
                    <td className="py-4 px-6 font-mono font-extrabold text-sm text-white">
                      {formatCurrency(pay.amount, pay.currency)}
                    </td>
                    <td className="py-4 px-6">
                      {getStatusBadge(pay.status, pay.failureReason)}
                    </td>
                    <td className="py-4 px-6 text-slate-400 text-[11px] font-medium">
                      <div className="flex items-center space-x-1.5">
                        <Calendar className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                        <span>{formatDate(pay.createdAt)}</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL DE SOLICITUD DE RETIRO */}
      {isModalOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
          <div className="w-full max-w-md bg-surface border border-border rounded-3xl shadow-2xl overflow-hidden p-6 space-y-5 animate-scaleUp">
            <div className="flex items-center space-x-3">
              <div className="p-3 rounded-2xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                <ArrowUpRight className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">Solicitar Retiro (Payout)</h3>
                <p className="text-xs text-slate-400">Transferencia al sistema bancario externo</p>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Su saldo retirable actual es de <strong>{balance ? formatCurrency(balance.availableBalance, balance.currency) : '$0.00'}</strong>. Si deja el campo de monto vacío, se procesará el <strong>retiro del 100%</strong> de los fondos disponibles.
            </p>

            {modalError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center space-x-2 font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}
            {modalSuccess && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center space-x-2 font-bold">
                <Check className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>{modalSuccess}</span>
              </div>
            )}

            <form onSubmit={handlePayoutSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 font-mono uppercase flex justify-between">
                  <span>Monto a Retirar (Opcional):</span>
                  <span className="text-slate-500 text-[10px] font-normal">Vacío = Retiro Total</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-3 text-slate-400 font-mono font-bold">$</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.5"
                    max={balance?.availableBalance || 0}
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    disabled={isSubmitting}
                    placeholder={`Retiro total (${balance ? balance.availableBalance : 0})`}
                    className="w-full pl-8 pr-4 py-2.5 rounded-xl bg-card border border-border text-white font-mono text-sm focus:outline-none focus:border-emerald-500 transition-colors placeholder:text-slate-600"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 font-mono uppercase">
                  Cuenta Destino (Simulada):
                </label>
                <input
                  type="text"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  disabled={isSubmitting}
                  required
                  className="w-full px-4 py-2.5 rounded-xl bg-card border border-border text-slate-200 text-xs font-medium focus:outline-none focus:border-emerald-500 transition-colors"
                />
              </div>

              <div className="p-3 rounded-xl bg-card/60 border border-border/50 text-slate-400 text-[11px] flex items-center space-x-2">
                <Info className="w-4 h-4 text-indigo-400 shrink-0" />
                <span>Tip: Use el monto <strong>99.99</strong> para simular en tiempo real un rechazo bancario y reingreso de fondos.</span>
              </div>

              <div className="flex items-center space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={isSubmitting}
                  className="flex-1 py-2.5 rounded-xl bg-card hover:bg-card/80 text-slate-300 border border-border text-xs font-semibold transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !!modalSuccess}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-emerald-500/25 transition-all disabled:opacity-50 flex items-center justify-center space-x-2"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Transfiriendo...</span>
                    </>
                  ) : (
                    <span>Confirmar Retiro</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

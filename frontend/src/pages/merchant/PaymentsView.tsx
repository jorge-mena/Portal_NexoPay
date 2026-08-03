import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import {
  CreditCard,
  Filter,
  Loader2,
  CheckCircle2,
  XCircle,
  Clock,
  RotateCcw,
  DollarSign,
  AlertCircle,
  Eye,
  Check,
  X,
  Lock,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  Calendar,
} from 'lucide-react';

interface PaymentMethodInfo {
  id: string;
  brand?: string;
  last4?: string;
  expMonth?: number;
  expYear?: number;
}

interface PaymentIntent {
  id: string;
  object: string;
  amount: number;
  currency: string;
  status: string;
  captureMethod: string;
  customerId?: string;
  paymentMethodId?: string;
  paymentMethod?: PaymentMethodInfo | null;
  statementDescriptor?: string;
  failureReason?: string;
  cancellationReason?: string;
  createdAt: string;
  updatedAt: string;
  // Nota de seguridad: client_secret es intencionalmente omitido en consultas GET
}

export const PaymentsView: React.FC = () => {
  const { user } = useAuth();

  // Estados del Listado Paginado
  const [paymentIntents, setPaymentIntents] = useState<PaymentIntent[]>([]);
  const [totalItems, setTotalItems] = useState<number>(0);
  const [limit] = useState<number>(10);
  const [offset, setOffset] = useState<number>(0);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Estados para Drawer/Modal de Detalle
  const [selectedIntent, setSelectedIntent] = useState<PaymentIntent | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState<boolean>(false);

  // Estados para Modal de Captura (incluye protección de Idempotencia en frontend)
  const [isCaptureModalOpen, setIsCaptureModalOpen] = useState<boolean>(false);
  const [captureAmount, setCaptureAmount] = useState<string>('');
  const [captureIdempotencyKey, setCaptureIdempotencyKey] = useState<string>('');
  const [isCapturing, setIsCapturing] = useState<boolean>(false);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [captureSuccess, setCaptureSuccess] = useState<string | null>(null);

  // Estados para Modal de Reembolso (incluye protección de Idempotencia en frontend)
  const [isRefundModalOpen, setIsRefundModalOpen] = useState<boolean>(false);
  const [refundAmount, setRefundAmount] = useState<string>('');
  const [refundReason, setRefundReason] = useState<string>('requested_by_customer');
  const [refundIdempotencyKey, setRefundIdempotencyKey] = useState<string>('');
  const [isRefunding, setIsRefunding] = useState<boolean>(false);
  const [refundError, setRefundError] = useState<string | null>(null);
  const [refundSuccess, setRefundSuccess] = useState<string | null>(null);

  const fetchPayments = async (currentOffset = offset, currentStatus = statusFilter) => {
    if (!user || user.role !== 'MERCHANT_ADMIN') return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await api.get('/payment_intents', {
        params: {
          limit,
          offset: currentOffset,
          status: currentStatus || undefined,
        },
      });
      if (res.data && Array.isArray(res.data.data)) {
        setPaymentIntents(res.data.data);
        setTotalItems(res.data.total || 0);
      }
    } catch (err: any) {
      setError('No se pudieron consultar los PaymentIntents. Verifique su sesión o intente nuevamente.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchPayments(offset, statusFilter);
  }, [offset, statusFilter, user]);

  const handlePageChange = (newOffset: number) => {
    if (newOffset >= 0 && newOffset < totalItems) {
      setOffset(newOffset);
    }
  };

  const handleStatusFilterChange = (val: string) => {
    setStatusFilter(val);
    setOffset(0); // Reiniciar al primer elemento
  };

  const openDetailDrawer = async (intentId: string) => {
    setIsLoadingDetail(true);
    setError(null);
    try {
      const res = await api.get(`/payment_intents/${intentId}`);
      setSelectedIntent(res.data);
    } catch (err: any) {
      setError('No se pudo cargar el detalle puntual del PaymentIntent.');
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const closeDetailDrawer = () => {
    setSelectedIntent(null);
    setIsCaptureModalOpen(false);
    setIsRefundModalOpen(false);
  };

  // Acción: Abrir Modal de Captura y generar UUID de idempotencia para esta sesión de modal
  const initCaptureModal = () => {
    if (!selectedIntent) return;
    setCaptureAmount(selectedIntent.amount.toString());
    setCaptureIdempotencyKey(crypto.randomUUID()); // UUID único para esta sesión operacional de captura
    setCaptureError(null);
    setCaptureSuccess(null);
    setIsCaptureModalOpen(true);
  };

  const handleCaptureSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Prevención estricta de doble envío/doble clic antes de ir al backend
    if (!selectedIntent || isCapturing || !!captureSuccess) return;
    setIsCapturing(true);
    setCaptureError(null);
    setCaptureSuccess(null);

    try {
      const parsedAmount = parseFloat(captureAmount);
      if (isNaN(parsedAmount) || parsedAmount <= 0) {
        throw new Error('Por favor ingrese un monto de captura válido.');
      }

      // Enviamos el header de idempotencia, reutilizando el UUID si el usuario reitera el intento en esta sesión del modal
      const res = await api.post(
        `/payment_intents/${selectedIntent.id}/capture`,
        { amountToCapture: parsedAmount },
        { headers: { 'x-idempotency-key': captureIdempotencyKey } }
      );

      setCaptureSuccess('¡Cobro capturado exitosamente y asomando en su saldo disponible!');
      // NUNCA optimista: actualizamos con la respuesta real confirmada por el backend en el POST
      setSelectedIntent(res.data);
      fetchPayments(); // Refrescamos tabla en segundo plano desde el backend real

      setTimeout(() => {
        setIsCaptureModalOpen(false);
        setCaptureSuccess(null);
      }, 2500);
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || 'Error al capturar el cobro.';
      setCaptureError(Array.isArray(msg) ? msg.join(', ') : msg);
    } finally {
      setIsCapturing(false);
    }
  };

  // Acción: Abrir Modal de Reembolso y generar UUID de idempotencia para esta sesión del modal
  const initRefundModal = () => {
    if (!selectedIntent) return;
    setRefundAmount(selectedIntent.amount.toString());
    setRefundReason('requested_by_customer');
    setRefundIdempotencyKey(crypto.randomUUID()); // UUID único para esta sesión operacional de reembolso
    setRefundError(null);
    setRefundSuccess(null);
    setIsRefundModalOpen(true);
  };

  const handleRefundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Prevención estricta de doble envío/doble clic antes de ir al backend
    if (!selectedIntent || isRefunding || !!refundSuccess) return;
    setIsRefunding(true);
    setRefundError(null);
    setRefundSuccess(null);

    try {
      const parsedAmount = parseFloat(refundAmount);
      if (isNaN(parsedAmount) || parsedAmount < 0.5) {
        throw new Error('El monto mínimo para un reembolso es 0.50');
      }

      // Enviamos el header con el UUID autogenerado de la sesión del modal
      await api.post(
        '/refunds',
        {
          paymentIntentId: selectedIntent.id,
          amount: parsedAmount,
          reason: refundReason,
        },
        { headers: { 'x-idempotency-key': refundIdempotencyKey } }
      );

      setRefundSuccess('¡Reembolso procesado en el libro mayor y acreditado al tarjetahabiente!');
      // NUNCA optimista: consultamos explícitamente a GET /payment_intents/:id para reflejar el estado confirmado en BD
      const refreshDetail = await api.get(`/payment_intents/${selectedIntent.id}`);
      setSelectedIntent(refreshDetail.data);
      fetchPayments(); // Refrescamos tabla en segundo plano desde el backend real

      setTimeout(() => {
        setIsRefundModalOpen(false);
        setRefundSuccess(null);
      }, 2500);
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || 'Error al procesar el reembolso.';
      setRefundError(Array.isArray(msg) ? msg.join(', ') : msg);
    } finally {
      setIsRefunding(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status.toLowerCase()) {
      case 'succeeded':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[11px] font-bold uppercase tracking-wide">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
            <span>Succeeded</span>
          </span>
        );
      case 'requires_capture':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/40 text-[11px] font-bold uppercase tracking-wide animate-pulse">
            <Clock className="w-3.5 h-3.5 shrink-0 text-amber-400" />
            <span>Requires Capture (Pending)</span>
          </span>
        );
      case 'processing':
      case 'requires_confirmation':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-indigo-500/10 text-indigo-300 border border-indigo-500/30 text-[11px] font-bold uppercase tracking-wide">
            <RefreshCw className="w-3.5 h-3.5 shrink-0 text-indigo-400 animate-spin" />
            <span>{status.replace('_', ' ')}</span>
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
            <span>{status.replace(/_/g, ' ')}</span>
          </span>
        );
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
      {/* Banner del Módulo de Pagos */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6 p-8 rounded-3xl bg-gradient-to-r from-surface via-card to-indigo-950/30 border border-border shadow-2xl relative overflow-hidden">
        <div className="flex items-center space-x-5 relative z-10">
          <div className="p-4 rounded-2xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/30 shadow-inner">
            <CreditCard className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center space-x-2">
              <span className="px-2.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-400 text-[10px] font-mono font-bold uppercase tracking-wider border border-emerald-500/20">
                Live Transaction Vault
              </span>
            </div>
            <h1 className="text-3xl font-extrabold text-white tracking-tight">
              Historial de Cobros y PaymentIntents
            </h1>
            <p className="text-sm text-slate-400 max-w-2xl">
              Auditoría en tiempo real de cobros procesados en el ecosistema NexoPay. Consulte estados, ejecute capturas de autorizaciones pendientes y emita reembolsos con conciliación automática al libro mayor.
            </p>
          </div>
        </div>

        <button
          onClick={() => fetchPayments(offset, statusFilter)}
          disabled={isLoading}
          className="inline-flex items-center justify-center space-x-2 px-5 py-3 rounded-2xl bg-card hover:bg-card/80 text-slate-200 border border-border transition-all shadow-md self-start lg:self-auto font-semibold text-sm disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 text-indigo-400 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Refrescar Cobros</span>
        </button>
      </div>

      {/* Controles y Filtros */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl bg-surface border border-border/80 shadow-lg">
        <div className="flex items-center space-x-2 text-slate-300">
          <Filter className="w-4 h-4 text-indigo-400" />
          <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Filtrar por Estado del Cobro:</span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {[
            { label: 'Todos los Pagos', value: '' },
            { label: 'Succeeded (Exitosos)', value: 'SUCCEEDED' },
            { label: 'Requires Capture', value: 'REQUIRES_CAPTURE' },
            { label: 'Requires Payment Method', value: 'REQUIRES_PAYMENT_METHOD' },
            { label: 'Processing', value: 'PROCESSING' },
            { label: 'Canceled / Failed', value: 'CANCELED' },
          ].map((btn) => {
            const isSelected = statusFilter === btn.value;
            return (
              <button
                key={btn.value}
                onClick={() => handleStatusFilterChange(btn.value)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all shadow-sm ${
                  isSelected
                    ? 'bg-gradient-to-r from-indigo-500 to-indigo-600 text-white shadow-indigo-500/25 border border-indigo-400/30'
                    : 'bg-card hover:bg-card/80 text-slate-400 border border-border/60 hover:text-white'
                }`}
              >
                {btn.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center space-x-3 font-medium">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Tabla Principal de Pagos */}
      <div className="rounded-3xl bg-surface border border-border/80 shadow-2xl overflow-hidden">
        {isLoading ? (
          <div className="py-24 text-center text-slate-400 space-y-3">
            <Loader2 className="w-10 h-10 animate-spin mx-auto text-indigo-500" />
            <p className="text-sm font-medium">Consultando transacciones cifradas y registros del Vault...</p>
          </div>
        ) : paymentIntents.length === 0 ? (
          <div className="py-20 text-center text-slate-400 space-y-4">
            <div className="w-16 h-16 mx-auto rounded-full bg-card border border-border flex items-center justify-center text-slate-500">
              <CreditCard className="w-8 h-8" />
            </div>
            <div>
              <p className="text-base font-semibold text-white">No se encontraron cobros registrados</p>
              <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                No existen PaymentIntents para este comercio bajo el criterio de filtrado seleccionado.
              </p>
            </div>
          </div>
        ) : (
          <div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border/80 bg-card/60 text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-4 px-6">Payment Intent ID</th>
                    <th className="py-4 px-6">Estado</th>
                    <th className="py-4 px-6">Monto Autorizado</th>
                    <th className="py-4 px-6">Método de Captura</th>
                    <th className="py-4 px-6">Tarjeta (Vault Token)</th>
                    <th className="py-4 px-6">Fecha de Creación</th>
                    <th className="py-4 px-6 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40">
                  {paymentIntents.map((intent) => {
                    const brand = intent.paymentMethod?.brand || 'TARJETA';
                    const last4 = intent.paymentMethod?.last4 || '••••';
                    return (
                      <tr
                        key={intent.id}
                        className="hover:bg-card/50 transition-colors cursor-pointer group"
                        onClick={() => openDetailDrawer(intent.id)}
                      >
                        <td className="py-4 px-6 font-mono text-white text-xs font-semibold">
                          <div className="flex items-center space-x-2">
                            <span className="truncate max-w-[180px] text-indigo-300" title={intent.id}>
                              {intent.id}
                            </span>
                          </div>
                        </td>
                        <td className="py-4 px-6">
                          {getStatusBadge(intent.status)}
                        </td>
                        <td className="py-4 px-6 font-mono font-extrabold text-sm text-white">
                          {formatCurrency(intent.amount, intent.currency)}
                        </td>
                        <td className="py-4 px-6 font-mono uppercase text-slate-300 text-xs font-medium">
                          <span className="px-2 py-0.5 rounded bg-slate-800 border border-slate-700">
                            {intent.captureMethod}
                          </span>
                        </td>
                        <td className="py-4 px-6">
                          {intent.paymentMethod ? (
                            <div className="inline-flex items-center space-x-2 px-2.5 py-1 rounded-lg bg-card border border-border/80 text-slate-200 font-mono text-xs">
                              <CreditCard className="w-3.5 h-3.5 text-indigo-400" />
                              <span className="uppercase font-bold">{brand}</span>
                              <span>•••• {last4}</span>
                            </div>
                          ) : (
                            <span className="text-slate-500 font-mono text-xs italic">Pendiente de Tarjeta</span>
                          )}
                        </td>
                        <td className="py-4 px-6 text-slate-400 text-[11px] font-medium">
                          <div className="flex items-center space-x-1.5">
                            <Calendar className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                            <span>{formatDate(intent.createdAt)}</span>
                          </div>
                        </td>
                        <td className="py-4 px-6 text-right" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={() => openDetailDrawer(intent.id)}
                            className="p-2 rounded-xl bg-indigo-600/10 text-indigo-400 hover:bg-indigo-600/20 border border-indigo-500/20 transition-colors group-hover:scale-105"
                            title="Ver Detalle y Operar"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Paginación Limit/Offset */}
            <div className="px-6 py-4 border-t border-border/80 bg-card/40 flex flex-col sm:flex-row items-center justify-between gap-4">
              <span className="text-xs text-slate-400 font-medium">
                Mostrando del <strong className="text-white">{offset + 1}</strong> al{' '}
                <strong className="text-white">{Math.min(offset + limit, totalItems)}</strong> de un total de{' '}
                <strong className="text-white">{totalItems}</strong> cobros
              </span>

              <div className="flex items-center space-x-2">
                <button
                  onClick={() => handlePageChange(offset - limit)}
                  disabled={offset === 0}
                  className="inline-flex items-center space-x-1 px-3.5 py-1.5 rounded-xl bg-card border border-border text-xs text-slate-300 font-medium hover:bg-surface disabled:opacity-40 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Anterior</span>
                </button>
                <button
                  onClick={() => handlePageChange(offset + limit)}
                  disabled={offset + limit >= totalItems}
                  className="inline-flex items-center space-x-1 px-3.5 py-1.5 rounded-xl bg-card border border-border text-xs text-slate-300 font-medium hover:bg-surface disabled:opacity-40 transition-colors"
                >
                  <span>Siguiente</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* MODAL / DRAWER DE DETALLE DEL PAYMENT INTENT */}
      {selectedIntent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-fadeIn">
          <div className="w-full max-w-2xl bg-gradient-to-b from-surface to-card border border-border/80 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header del Modal */}
            <div className="p-6 border-b border-border flex items-center justify-between bg-card/50">
              <div className="flex items-center space-x-3">
                <div className="p-3 rounded-2xl bg-indigo-500/15 text-indigo-400 border border-indigo-500/30">
                  <DollarSign className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-white tracking-tight">Detalle del PaymentIntent</h2>
                  <p className="text-xs font-mono text-slate-400">ID: {selectedIntent.id}</p>
                </div>
              </div>
              <button
                onClick={closeDetailDrawer}
                className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-surface border border-transparent hover:border-border transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Contenido Scrollable */}
            <div className="p-6 space-y-6 overflow-y-auto">
              {isLoadingDetail ? (
                <div className="py-12 text-center text-slate-400 space-y-2">
                  <Loader2 className="w-8 h-8 animate-spin mx-auto text-indigo-500" />
                  <p className="text-xs">Sincronizando estado en vivo desde el motor de pagos...</p>
                </div>
              ) : (
                <>
                  {/* Bloque de Estado y Montos */}
                  <div className="p-5 rounded-2xl bg-surface border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <span className="text-[11px] font-mono text-slate-400 uppercase tracking-wider block">Estado Actual</span>
                      <div>{getStatusBadge(selectedIntent.status)}</div>
                    </div>
                    <div className="text-right sm:text-left space-y-1">
                      <span className="text-[11px] font-mono text-slate-400 uppercase tracking-wider block">Monto Total</span>
                      <span className="text-3xl font-extrabold text-white font-mono">
                        {formatCurrency(selectedIntent.amount, selectedIntent.currency)}
                      </span>
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-mono text-slate-400 uppercase tracking-wider block">Tipo de Captura</span>
                      <span className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 font-mono text-xs font-bold text-indigo-300 uppercase block w-fit">
                        {selectedIntent.captureMethod}
                      </span>
                    </div>
                  </div>

                  {/* Banner de Garantía y Exclusión de client_secret */}
                  <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-start space-x-3 text-emerald-300 text-xs font-medium">
                    <Lock className="w-5 h-5 shrink-0 text-emerald-400 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-bold text-white flex items-center gap-1.5">
                        <span>Seguridad Criptográfica NexoPay Verificable:</span>
                      </p>
                      <p className="text-slate-300 leading-relaxed text-[11px]">
                        El secreto de autorización del cliente (<code>client_secret</code>) está excluido sistemáticamente por el backend para consultas individuales, listados o webhooks. Nunca se expondrá ni retransmitirá en este canal de servidor.
                      </p>
                    </div>
                  </div>

                  {/* Información del Tarjetahabiente y PaymentMethod */}
                  <div className="space-y-3">
                    <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider font-mono flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-indigo-400" />
                      <span>Token del Método de Pago (Vault Token Info)</span>
                    </h3>
                    {selectedIntent.paymentMethod ? (
                      <div className="p-4 rounded-2xl bg-card border border-border space-y-3 font-mono text-xs">
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <span className="text-slate-500 text-[10px] uppercase block">Marca Tarjeta</span>
                            <span className="text-white font-bold text-sm uppercase">{selectedIntent.paymentMethod.brand || 'Card'}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 text-[10px] uppercase block">Últimos 4 Dígitos</span>
                            <span className="text-white font-bold text-sm">•••• {selectedIntent.paymentMethod.last4 || '0000'}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 text-[10px] uppercase block">Vencimiento (MM/YYYY)</span>
                            <span className="text-slate-200 font-semibold">
                              {selectedIntent.paymentMethod.expMonth ? String(selectedIntent.paymentMethod.expMonth).padStart(2, '0') : '--'} / {selectedIntent.paymentMethod.expYear || '----'}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 text-[10px] uppercase block">Token ID</span>
                            <span className="text-slate-400 text-[11px] truncate block" title={selectedIntent.paymentMethod.id}>
                              {selectedIntent.paymentMethod.id}
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="p-4 rounded-2xl bg-card/60 border border-border/60 text-slate-400 text-xs text-center italic">
                        No se ha asociado un método de pago a este PaymentIntent aún.
                      </div>
                    )}
                  </div>

                  {/* Datos Adicionales */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3.5 rounded-xl bg-surface border border-border font-mono">
                      <span className="text-slate-500 text-[10px] uppercase block mb-1">Fecha Creación</span>
                      <span className="text-slate-300 font-semibold">{formatDate(selectedIntent.createdAt)}</span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-surface border border-border font-mono">
                      <span className="text-slate-500 text-[10px] uppercase block mb-1">Última Actualización</span>
                      <span className="text-slate-300 font-semibold">{formatDate(selectedIntent.updatedAt)}</span>
                    </div>
                  </div>

                  {/* Acciones Operativas según Estado del Cobro */}
                  <div className="pt-4 border-t border-border/80 space-y-3">
                    <h4 className="text-xs font-bold text-white uppercase tracking-wider font-mono">Acciones de Operación Financiera</h4>
                    
                    <div className="flex items-center gap-3">
                      {/* Botón Reembolsar si está SUCCEEDED */}
                      {selectedIntent.status.toLowerCase() === 'succeeded' ? (
                        <button
                          onClick={initRefundModal}
                          className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-rose-500 to-rose-600 hover:from-rose-600 hover:to-rose-700 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-rose-500/25 transition-all flex items-center justify-center space-x-2"
                        >
                          <RotateCcw className="w-4 h-4" />
                          <span>Emitir Reembolso (Refund)</span>
                        </button>
                      ) : null}

                      {/* Botón Capturar si está REQUIRES_CAPTURE */}
                      {selectedIntent.status.toLowerCase() === 'requires_capture' ? (
                        <button
                          onClick={initCaptureModal}
                          className="flex-1 py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-emerald-500/25 transition-all flex items-center justify-center space-x-2"
                        >
                          <ArrowUpRight className="w-4 h-4" />
                          <span>Capturar Fondos Autorizados</span>
                        </button>
                      ) : null}

                      {selectedIntent.status.toLowerCase() !== 'succeeded' && selectedIntent.status.toLowerCase() !== 'requires_capture' && (
                        <p className="text-xs text-slate-500 italic">
                          No hay acciones operativas manuales disponibles para un cobro en estado <strong>{selectedIntent.status}</strong>.
                        </p>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-border bg-card/40 flex justify-end">
              <button
                onClick={closeDetailDrawer}
                className="px-5 py-2 rounded-xl bg-surface hover:bg-surface/80 text-slate-300 border border-border text-xs font-bold transition-colors"
              >
                Cerrar Detalle
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE CAPTURA MANUAL */}
      {isCaptureModalOpen && selectedIntent && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
          <div className="w-full max-w-md bg-surface border border-border rounded-3xl shadow-2xl overflow-hidden p-6 space-y-5 animate-scaleUp">
            <div className="flex items-center space-x-3">
              <div className="p-3 rounded-2xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                <ArrowUpRight className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">Captura Manual de Cobro</h3>
                <p className="text-xs text-slate-400">Fondos autorizados en espera (Requires Capture)</p>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              El cliente autorizó hasta <strong>{formatCurrency(selectedIntent.amount, selectedIntent.currency)}</strong>. Puede capturar el monto total o realizar una captura parcial inferior según sea necesario.
            </p>

            {captureError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center space-x-2 font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{captureError}</span>
              </div>
            )}
            {captureSuccess && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center space-x-2 font-bold">
                <Check className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>{captureSuccess}</span>
              </div>
            )}

            <form onSubmit={handleCaptureSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 font-mono uppercase">
                  Monto a Capturar ({selectedIntent.currency.toUpperCase()}):
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-3 text-slate-400 font-mono font-bold">$</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.5"
                    max={selectedIntent.amount}
                    value={captureAmount}
                    onChange={(e) => setCaptureAmount(e.target.value)}
                    disabled={isCapturing}
                    required
                    className="w-full pl-8 pr-4 py-2.5 rounded-xl bg-card border border-border text-white font-mono text-sm focus:outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
              </div>

              <div className="flex items-center space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCaptureModalOpen(false)}
                  disabled={isCapturing}
                  className="flex-1 py-2.5 rounded-xl bg-card hover:bg-card/80 text-slate-300 border border-border text-xs font-semibold transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isCapturing || !!captureSuccess}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-emerald-500/25 transition-all disabled:opacity-50 flex items-center justify-center space-x-2"
                >
                  {isCapturing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Capturando...</span>
                    </>
                  ) : (
                    <span>Confirmar Captura</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DE REEMBOLSO */}
      {isRefundModalOpen && selectedIntent && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
          <div className="w-full max-w-md bg-surface border border-border rounded-3xl shadow-2xl overflow-hidden p-6 space-y-5 animate-scaleUp">
            <div className="flex items-center space-x-3">
              <div className="p-3 rounded-2xl bg-rose-500/15 text-rose-400 border border-rose-500/30">
                <RotateCcw className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">Emitir Reembolso de Cobro</h3>
                <p className="text-xs text-slate-400">Pago liquidado ({selectedIntent.id.slice(0, 8)}...)</p>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              El cobro exitoso actual es de <strong>{formatCurrency(selectedIntent.amount, selectedIntent.currency)}</strong>. El monto será debitado de su saldo y retornado a la tarjeta •••• {selectedIntent.paymentMethod?.last4 || 'del cliente'}.
            </p>

            {refundError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center space-x-2 font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{refundError}</span>
              </div>
            )}
            {refundSuccess && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center space-x-2 font-bold">
                <Check className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>{refundSuccess}</span>
              </div>
            )}

            <form onSubmit={handleRefundSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 font-mono uppercase">
                  Monto a Reembolsar ({selectedIntent.currency.toUpperCase()}):
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-3 text-slate-400 font-mono font-bold">$</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.5"
                    max={selectedIntent.amount}
                    value={refundAmount}
                    onChange={(e) => setRefundAmount(e.target.value)}
                    disabled={isRefunding}
                    required
                    className="w-full pl-8 pr-4 py-2.5 rounded-xl bg-card border border-border text-white font-mono text-sm focus:outline-none focus:border-rose-500 transition-colors"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 font-mono uppercase">
                  Motivo o Razón Operativa:
                </label>
                <select
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  disabled={isRefunding}
                  className="w-full px-4 py-2.5 rounded-xl bg-card border border-border text-white text-xs font-medium focus:outline-none focus:border-rose-500 transition-colors cursor-pointer"
                >
                  <option value="requested_by_customer">Solicitado por el cliente</option>
                  <option value="duplicate">Cobro duplicado en el comercio</option>
                  <option value="fraudulent">Sospecha o confirmación de fraude</option>
                  <option value="other">Otro motivo contable</option>
                </select>
              </div>

              <div className="flex items-center space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsRefundModalOpen(false)}
                  disabled={isRefunding}
                  className="flex-1 py-2.5 rounded-xl bg-card hover:bg-card/80 text-slate-300 border border-border text-xs font-semibold transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isRefunding || !!refundSuccess}
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-rose-600/30 transition-all disabled:opacity-50 flex items-center justify-center space-x-2"
                >
                  {isRefunding ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Emitiendo...</span>
                    </>
                  ) : (
                    <span>Confirmar Reembolso</span>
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

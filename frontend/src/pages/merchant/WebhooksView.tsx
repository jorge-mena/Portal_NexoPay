import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import {
  Webhook,
  Loader2,
  AlertCircle,
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  Plus,
  Link,
  Key,
  Calendar,
  Activity,
  Server,
  Terminal,
  Zap,
  RotateCcw,
} from 'lucide-react';

interface WebhookEndpointItem {
  id: string;
  url: string;
  secret: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface WebhookLogItem {
  id: string;
  endpointId: string;
  eventId: string;
  eventType: string;
  payload: any;
  status: 'PENDING' | 'DELIVERED' | 'FAILED_PERMANENTLY';
  attemptCount: number;
  nextRetryAt: string;
  lastResponseCode?: number | null;
  requestDurationMs?: number | null;
  lastError?: string | null;
  createdAt: string;
}

export const WebhooksView: React.FC = () => {
  const { user } = useAuth();

  const [endpoints, setEndpoints] = useState<WebhookEndpointItem[]>([]);
  const [logs, setLogs] = useState<WebhookLogItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Estados para Modal/Form de Registro (bloqueo de doble clic y UUID por consistencia UX)
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [urlInput, setUrlInput] = useState<string>('https://api.miproyecto.com/webhooks/nexopay');
  const [secretInput, setSecretInput] = useState<string>('whsec_live_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16));
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalSuccess, setModalSuccess] = useState<string | null>(null);

  // Pestaña activa del módulo: 'endpoints' o 'logs'
  const [activeTab, setActiveTab] = useState<'endpoints' | 'logs'>('endpoints');
  const [selectedLog, setSelectedLog] = useState<WebhookLogItem | null>(null);

  const fetchData = async () => {
    if (!user || user.role !== 'MERCHANT_ADMIN') return;
    setIsLoading(true);
    setError(null);
    try {
      const [endpointsRes, logsRes] = await Promise.all([
        api.get('/webhooks/endpoints'),
        api.get('/webhooks/logs'),
      ]);
      if (Array.isArray(endpointsRes.data)) setEndpoints(endpointsRes.data);
      if (Array.isArray(logsRes.data)) setLogs(logsRes.data);
    } catch (err: any) {
      setError('No se pudieron consultar los endpoints o bitácoras de Webhooks.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user]);

  // Acción: Abrir Modal y generar UUID por consistencia y prevención anti-reintento accidental
  const initRegisterModal = () => {
    setUrlInput('https://api.miproyecto.com/webhooks/nexopay');
    setSecretInput('whsec_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16));
    setIdempotencyKey(crypto.randomUUID());
    setModalError(null);
    setModalSuccess(null);
    setIsModalOpen(true);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Prevención estricta de doble envío/doble clic antes de disparar el request
    if (isSubmitting || !!modalSuccess) return;
    setIsSubmitting(true);
    setModalError(null);
    setModalSuccess(null);

    try {
      if (!urlInput.startsWith('http://') && !urlInput.startsWith('https://')) {
        throw new Error('La URL debe comenzar con http:// o https://');
      }

      const res = await api.post(
        '/webhooks/endpoints',
        { url: urlInput, secret: secretInput },
        { headers: { 'x-idempotency-key': idempotencyKey } }
      );

      const returnedSecret = res.data?.secret || secretInput;
      setModalSuccess(`¡Endpoint creado! Secreto HMAC (entregado ÚNICA VEZ por seguridad): ${returnedSecret}`);
      // NUNCA optimista: volvemos a consultar del backend los endpoints confirmados (con secreto ya enmascarado)
      fetchData();

      setTimeout(() => {
        setIsModalOpen(false);
        setModalSuccess(null);
      }, 5000);
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || 'Error al registrar el webhook.';
      setModalError(Array.isArray(msg) ? msg.join(', ') : msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const getLogStatusBadge = (status: string, code?: number | null) => {
    switch (status) {
      case 'DELIVERED':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[11px] font-bold uppercase tracking-wide">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
            <span>Delivered ({code || '200'})</span>
          </span>
        );
      case 'PENDING':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/40 text-[11px] font-bold uppercase tracking-wide animate-pulse">
            <Clock className="w-3.5 h-3.5 shrink-0 text-amber-400" />
            <span>Retrying / Backoff</span>
          </span>
        );
      case 'FAILED_PERMANENTLY':
        return (
          <span className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/30 text-[11px] font-bold uppercase tracking-wide">
            <XCircle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
            <span>Failed Permanently ({code || 'ERR'})</span>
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

  const formatDate = (isoString?: string) => {
    if (!isoString) return 'N/A';
    return new Date(isoString).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'medium' });
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Cabecera Principal */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6 p-8 rounded-3xl bg-gradient-to-r from-surface via-card to-indigo-950/30 border border-border shadow-2xl relative overflow-hidden">
        <div className="flex items-center space-x-5 relative z-10">
          <div className="p-4 rounded-2xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/30 shadow-inner">
            <Webhook className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <div className="inline-flex items-center space-x-2 px-2.5 py-0.5 rounded-md bg-indigo-500/10 text-indigo-300 text-[10px] font-mono font-bold uppercase tracking-wider border border-indigo-500/20">
              <span>Event Delivery & HMAC Signatures</span>
            </div>
            <h1 className="text-3xl font-extrabold text-white tracking-tight">
              Webhooks & Bitácoras de Despacho
            </h1>
            <p className="text-sm text-slate-400 max-w-2xl">
              Reciba notificaciones HTTP asíncronas para eventos de pago, capturas y reversiones en su infraestructura en tiempo real, respaldadas por política de reintentos con backoff exponencial.
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-3 self-start lg:self-auto">
          <button
            onClick={fetchData}
            disabled={isLoading}
            className="p-3 rounded-2xl bg-card hover:bg-card/80 text-slate-300 border border-border transition-all shadow-md"
            title="Actualizar endpoints y logs"
          >
            <RefreshCw className={`w-5 h-5 text-indigo-400 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
          <button
            onClick={initRegisterModal}
            disabled={isLoading}
            className="inline-flex items-center space-x-2 px-6 py-3.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm uppercase tracking-wider shadow-xl shadow-indigo-500/20 transition-all hover:scale-[1.02] active:scale-[0.98]"
          >
            <Plus className="w-5 h-5 text-white stroke-[2.5]" />
            <span>Registrar Endpoint</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center space-x-3 font-medium">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Navegación por Pestañas */}
      <div className="flex items-center space-x-3 border-b border-border/70 pb-2">
        <button
          onClick={() => setActiveTab('endpoints')}
          className={`px-5 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider transition-all flex items-center space-x-2 ${
            activeTab === 'endpoints'
              ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-500/25 border border-indigo-400/50'
              : 'bg-card text-slate-400 hover:text-slate-200 border border-border/60'
          }`}
        >
          <Server className="w-4 h-4" />
          <span>Endpoints Configurados ({endpoints.length})</span>
        </button>
        <button
          onClick={() => setActiveTab('logs')}
          className={`px-5 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider transition-all flex items-center space-x-2 ${
            activeTab === 'logs'
              ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-500/25 border border-indigo-400/50'
              : 'bg-card text-slate-400 hover:text-slate-200 border border-border/60'
          }`}
        >
          <Activity className="w-4 h-4 text-emerald-400 animate-pulse" />
          <span>Visor de Delivery Logs & Backoff ({logs.length})</span>
        </button>
      </div>

      {/* PESTAÑA 1: ENDPOINTS REGISTRADOS */}
      {activeTab === 'endpoints' && (
        <div className="rounded-3xl bg-surface border border-border/80 shadow-2xl overflow-hidden animate-fadeIn">
          {isLoading ? (
            <div className="py-24 text-center text-slate-400 space-y-3">
              <Loader2 className="w-10 h-10 animate-spin mx-auto text-indigo-500" />
              <p className="text-sm font-medium">Consultando endpoints registrados...</p>
            </div>
          ) : endpoints.length === 0 ? (
            <div className="py-20 text-center text-slate-400 space-y-4">
              <div className="w-16 h-16 mx-auto rounded-full bg-card border border-border flex items-center justify-center text-slate-500">
                <Link className="w-8 h-8" />
              </div>
              <div>
                <p className="text-base font-semibold text-white">Sin Endpoints Registrados</p>
                <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                  Agregue una URL para comenzar a recibir eventos firmados de forma segura con HMAC en su servidor.
                </p>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-border/80 bg-card/60 text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-4 px-6">URL del Endpoint</th>
                    <th className="py-4 px-6">Estado</th>
                    <th className="py-4 px-6">Secreto HMAC (Firma)</th>
                    <th className="py-4 px-6">Fecha de Alta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40">
                  {endpoints.map((ep) => (
                    <tr key={ep.id} className="hover:bg-card/50 transition-colors">
                      <td className="py-4 px-6 text-indigo-300 font-mono text-xs font-semibold max-w-sm truncate" title={ep.url}>
                        <div className="flex items-center space-x-2">
                          <Link className="w-4 h-4 text-slate-400 shrink-0" />
                          <span>{ep.url}</span>
                        </div>
                      </td>
                      <td className="py-4 px-6">
                        {ep.isActive ? (
                          <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 font-bold text-[11px] uppercase">
                            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                            <span>Activo</span>
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full bg-slate-500/10 text-slate-400 text-[11px] font-bold">Inactivo</span>
                        )}
                      </td>
                      <td className="py-4 px-6 font-mono text-slate-300">
                        <div className="inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-card/80 border border-border text-xs" title="Secreto enmascarado por seguridad. Solo se entrega una vez en la creación.">
                          <Key className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span className="font-mono text-slate-400">{ep.secret || 'whsec_••••••••••••••••••••••••'}</span>
                        </div>
                      </td>
                      <td className="py-4 px-6 text-slate-400 text-[11px] font-medium">
                        <div className="flex items-center space-x-1.5">
                          <Calendar className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                          <span>{formatDate(ep.createdAt)}</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* PESTAÑA 2: VISOR DE DELIVERY LOGS Y BACKOFF EXPONENCIAL */}
      {activeTab === 'logs' && (
        <div className="space-y-6 animate-fadeIn">
          {/* Banner explicativo del algoritmo de backoff */}
          <div className="p-5 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center space-x-3.5">
              <div className="p-2.5 rounded-xl bg-indigo-500/20 text-indigo-400 shrink-0">
                <Zap className="w-6 h-6 animate-pulse text-amber-400" />
              </div>
              <div>
                <h4 className="text-xs font-mono font-extrabold text-white uppercase tracking-wider">
                  Motor de Despacho con Backoff Exponencial y Jitter
                </h4>
                <p className="text-xs text-slate-300 mt-1 max-w-3xl leading-relaxed">
                  Ante errores de red o códigos HTTP 4xx/5xx de su servidor, NexoPay reintenta automáticamente el despacho aumentando exponencialmente los intervalos (10s, 30s, 2m, 10m, 1h...) hasta un límite de 5 intentos antes de marcar el evento como <code>FAILED_PERMANENTLY</code>.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-3xl bg-surface border border-border/80 shadow-2xl overflow-hidden">
            {isLoading ? (
              <div className="py-24 text-center text-slate-400 space-y-3">
                <Loader2 className="w-10 h-10 animate-spin mx-auto text-indigo-500" />
                <p className="text-sm font-medium">Cargando bitácora del motor de despachos...</p>
              </div>
            ) : logs.length === 0 ? (
              <div className="py-20 text-center text-slate-400 space-y-4">
                <div className="w-16 h-16 mx-auto rounded-full bg-card border border-border flex items-center justify-center text-slate-500">
                  <Activity className="w-8 h-8" />
                </div>
                <div>
                  <p className="text-base font-semibold text-white">Sin Bitácoras de Despacho Registradas</p>
                  <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                    A medida que ocurran eventos en sus cobros y retiros, verá aquí cada intento de entrega con sus métricas HTTP y temporización de backoff.
                  </p>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-border/80 bg-card/60 text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                      <th className="py-4 px-6">Tipo de Evento</th>
                      <th className="py-4 px-6">Estado Despacho</th>
                      <th className="py-4 px-6">Intentos Realizados</th>
                      <th className="py-4 px-6">Próximo Reintento / Backoff</th>
                      <th className="py-4 px-6">HTTP Status & Latencia</th>
                      <th className="py-4 px-6 text-right">Payload & Detalle</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {logs.map((log) => (
                      <tr key={log.id} className="hover:bg-card/50 transition-colors">
                        <td className="py-4 px-6">
                          <span className="font-mono text-indigo-300 font-bold px-2.5 py-1 rounded-lg bg-indigo-500/10 border border-indigo-500/20 text-xs">
                            {log.eventType}
                          </span>
                          <p className="text-[10px] font-mono text-slate-500 mt-1">ID: {log.eventId.slice(0, 12)}...</p>
                        </td>
                        <td className="py-4 px-6">
                          {getLogStatusBadge(log.status, log.lastResponseCode)}
                        </td>
                        <td className="py-4 px-6">
                          <div className="flex items-center space-x-2 font-mono font-bold text-slate-200">
                            <RotateCcw className="w-4 h-4 text-amber-400 shrink-0" />
                            <span>Intento {log.attemptCount} / 5</span>
                          </div>
                          {log.lastError && (
                            <p className="text-[10px] font-mono text-rose-400 mt-1 max-w-[200px] truncate" title={log.lastError}>
                              Err: {log.lastError}
                            </p>
                          )}
                        </td>
                        <td className="py-4 px-6 text-slate-300 font-mono text-[11px]">
                          {log.status === 'DELIVERED' || log.status === 'FAILED_PERMANENTLY' ? (
                            <span className="text-slate-500 italic font-sans text-xs">Sin reintentos pendientes</span>
                          ) : (
                            <div className="flex items-center space-x-1.5 text-amber-300 font-bold">
                              <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0 animate-spin" />
                              <span>{formatDate(log.nextRetryAt)}</span>
                            </div>
                          )}
                        </td>
                        <td className="py-4 px-6">
                          <div className="flex items-center space-x-2 font-mono text-xs">
                            {log.lastResponseCode ? (
                              <span className={`px-2 py-0.5 rounded font-bold ${log.lastResponseCode >= 200 && log.lastResponseCode < 300 ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}`}>
                                HTTP {log.lastResponseCode}
                              </span>
                            ) : (
                              <span className="text-slate-500 italic font-sans">N/A</span>
                            )}
                            {log.requestDurationMs && (
                              <span className="text-slate-400 text-[11px]">{log.requestDurationMs}ms</span>
                            )}
                          </div>
                        </td>
                        <td className="py-4 px-6 text-right">
                          <button
                            onClick={() => setSelectedLog(log)}
                            className="px-3 py-1.5 rounded-xl bg-card hover:bg-card/80 text-indigo-300 border border-border text-xs font-semibold font-mono transition-all inline-flex items-center space-x-1.5"
                          >
                            <Terminal className="w-3.5 h-3.5 text-indigo-400" />
                            <span>Ver Payload</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL PARA REGISTRO DE ENDPOINT */}
      {isModalOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
          <div className="w-full max-w-lg bg-surface border border-border rounded-3xl shadow-2xl overflow-hidden p-6 space-y-5 animate-scaleUp">
            <div className="flex items-center space-x-3">
              <div className="p-3 rounded-2xl bg-indigo-500/15 text-indigo-400 border border-indigo-500/30">
                <Plus className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">Registrar Nuevo Webhook Endpoint</h3>
                <p className="text-xs text-slate-400">Notificaciones HTTP en tiempo real firmadas</p>
              </div>
            </div>

            {modalError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center space-x-2 font-medium">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{modalError}</span>
              </div>
            )}
            {modalSuccess && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center space-x-2 font-bold">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>{modalSuccess}</span>
              </div>
            )}

            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 font-mono uppercase">
                  URL de Destino (debe ser HTTP/HTTPS y accesible):
                </label>
                <input
                  type="url"
                  required
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="https://api.tudominio.com/webhooks"
                  className="w-full px-4 py-2.5 rounded-xl bg-card border border-border text-white text-xs font-mono focus:outline-none focus:border-indigo-500 transition-colors"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 font-mono uppercase">
                  Secreto HMAC (Generado o Personalizado):
                </label>
                <input
                  type="text"
                  required
                  value={secretInput}
                  onChange={(e) => setSecretInput(e.target.value)}
                  disabled={isSubmitting}
                  className="w-full px-4 py-2.5 rounded-xl bg-card border border-border text-amber-300 font-mono text-xs focus:outline-none focus:border-indigo-500 transition-colors select-all"
                />
              </div>

              <div className="flex items-center space-x-3 pt-3">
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
                  className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-indigo-600/30 transition-all disabled:opacity-50 flex items-center justify-center space-x-2"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Registrando...</span>
                    </>
                  ) : (
                    <span>Confirmar Registro</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DE VISOR DE PAYLOAD EN BITÁCORA */}
      {selectedLog && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
          <div className="w-full max-w-2xl bg-surface border border-border rounded-3xl shadow-2xl overflow-hidden p-6 space-y-5 animate-scaleUp max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-border/60 pb-4">
              <div className="flex items-center space-x-3">
                <div className="p-3 rounded-2xl bg-indigo-500/15 text-indigo-400 border border-indigo-500/30">
                  <Terminal className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Payload Despachado por Webhook</h3>
                  <p className="text-xs text-slate-400 font-mono">Evento: {selectedLog.eventType}</p>
                </div>
              </div>
              <button
                onClick={() => setSelectedLog(null)}
                className="p-2 rounded-xl bg-card hover:bg-card/80 text-slate-400 hover:text-white transition-colors"
              >
                ✕
              </button>
            </div>

            <div className="overflow-y-auto flex-1 space-y-4 pr-1">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs">
                <div className="p-3 rounded-xl bg-card border border-border/60">
                  <span className="text-[10px] text-slate-400 block">Intentos:</span>
                  <strong className="text-white text-sm">{selectedLog.attemptCount} / 5</strong>
                </div>
                <div className="p-3 rounded-xl bg-card border border-border/60">
                  <span className="text-[10px] text-slate-400 block">HTTP Code:</span>
                  <strong className="text-emerald-400 text-sm">{selectedLog.lastResponseCode || 'N/A'}</strong>
                </div>
                <div className="p-3 rounded-xl bg-card border border-border/60">
                  <span className="text-[10px] text-slate-400 block">Latencia:</span>
                  <strong className="text-indigo-300 text-sm">{selectedLog.requestDurationMs || 0}ms</strong>
                </div>
                <div className="p-3 rounded-xl bg-card border border-border/60">
                  <span className="text-[10px] text-slate-400 block">Status:</span>
                  <strong className="text-amber-300 text-sm">{selectedLog.status}</strong>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-mono font-bold text-slate-400 uppercase">Cuerpo JSON del Evento:</label>
                <pre className="p-4 rounded-2xl bg-slate-950 border border-border/80 text-indigo-300 font-mono text-xs overflow-x-auto select-all leading-relaxed shadow-inner">
                  {JSON.stringify(selectedLog.payload, null, 2)}
                </pre>
              </div>
            </div>

            <div className="pt-2 border-t border-border/60 flex justify-end">
              <button
                onClick={() => setSelectedLog(null)}
                className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs uppercase tracking-wider transition-all shadow-lg shadow-indigo-600/25"
              >
                Cerrar Visor
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

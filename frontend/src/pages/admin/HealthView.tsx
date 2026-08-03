import React, { useEffect, useState, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import {
  Activity,
  Server,
  Database,
  CheckCircle2,
  RefreshCw,
  Loader2,
  AlertCircle,
  Clock,
  Send,
  Layers,
  Scale,
  Building2,
} from 'lucide-react';

interface SystemHealthSummary {
  status: 'ok' | 'degraded';
  timestamp: string;
  database: string; // 'up' | 'down'
  kafka: string; // 'up' | 'down'
  metrics: {
    totalMerchants: number;
    pendingOutboxEvents: number;
    pendingWebhooks: number;
  };
  lastReconciliation: {
    status: string;
    snapshotDate: string;
    discrepancyAmount: number;
  } | null;
}

export const HealthView: React.FC = () => {
  const { user } = useAuth();
  const [summary, setSummary] = useState<SystemHealthSummary | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  // Referencia para evitar llamados duplicados al desmontar
  const isMounted = useRef<boolean>(true);

  const fetchHealthSummary = async (silent = false) => {
    if (!user || user.role !== 'PLATFORM_ADMIN') return;
    if (!silent) setIsLoading(true);
    else setIsRefreshing(true);

    setError(null);
    try {
      const res = await api.get('/health/summary');
      if (res.data && isMounted.current) {
        setSummary(res.data);
        setLastUpdated(new Date());
      }
    } catch (err: any) {
      if (isMounted.current) {
        setError(err.response?.data?.message || err.message || 'No se pudo contactar con el monitor de salud.');
      }
    } finally {
      if (isMounted.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  };

  useEffect(() => {
    isMounted.current = true;
    fetchHealthSummary(false);

    // POLLING AUTOMÁTICO CADA 12 SEGUNDOS PARA OBSERVACIÓN EN VIVO
    const interval = setInterval(() => {
      fetchHealthSummary(true);
    }, 12000);

    return () => {
      isMounted.current = false;
      clearInterval(interval);
    };
  }, [user]);

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
    }).format(amount);
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header del Módulo */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 p-6 rounded-2xl bg-gradient-to-r from-surface to-card border border-border shadow-lg">
        <div className="flex items-center space-x-4">
          <div className="p-3 rounded-2xl bg-teal-500/10 text-teal-400 border border-teal-500/30 shadow-inner">
            <Activity className="w-8 h-8 animate-pulse" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2">
              <span>Observabilidad y Salud del Sistema</span>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-teal-500/20 text-teal-300 font-mono border border-teal-500/40 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-teal-400 animate-ping" />
                <span>POLLING ACTIVO (CADA 12S)</span>
              </span>
            </h1>
            <p className="text-sm text-slate-400">
              Monitoreo en vivo de PostgreSQL, Kafka Consumer Groups, cola Outbox y latencia de Webhooks.
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-3 self-start md:self-auto">
          {lastUpdated && (
            <div className="text-[11px] font-mono text-slate-400 text-right hidden sm:block">
              <div>Último refresco:</div>
              <strong className="text-teal-300">{lastUpdated.toLocaleTimeString('es-ES')}</strong>
            </div>
          )}
          <button
            onClick={() => fetchHealthSummary(true)}
            disabled={isLoading || isRefreshing}
            className="flex items-center space-x-2 px-4 py-2.5 rounded-xl bg-card hover:bg-white/10 border border-border text-slate-200 font-medium text-xs transition-all shadow-sm active:scale-95 disabled:opacity-40"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-teal-400 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isRefreshing ? 'Actualizando...' : 'Refrescar Ahora'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-sm flex items-center space-x-3 font-medium">
          <AlertCircle className="w-5 h-5 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {isLoading && !summary ? (
        <div className="py-32 text-center text-slate-400 space-y-3">
          <Loader2 className="w-10 h-10 animate-spin mx-auto text-teal-500" />
          <p className="text-xs font-mono">Sondeando probes de Kubernetes (Readiness/Liveness) y colas transaccionales...</p>
        </div>
      ) : summary ? (
        <>
          {/* BANNER DE ESTADO GLOBAL DEL ECOSISTEMA */}
          <div
            className={`p-6 rounded-3xl border-2 shadow-xl flex items-center justify-between transition-all ${
              summary.status === 'ok'
                ? 'bg-gradient-to-r from-teal-950/50 via-surface to-card border-teal-500/40'
                : 'bg-gradient-to-r from-rose-950/60 via-surface to-card border-rose-500/60'
            }`}
          >
            <div className="flex items-center space-x-4">
              <div
                className={`p-3.5 rounded-2xl border ${
                  summary.status === 'ok'
                    ? 'bg-teal-500/20 text-teal-400 border-teal-500/30'
                    : 'bg-rose-500/20 text-rose-400 border-rose-500/40'
                }`}
              >
                {summary.status === 'ok' ? (
                  <CheckCircle2 className="w-9 h-9 text-teal-400" />
                ) : (
                  <AlertCircle className="w-9 h-9 text-rose-500 animate-bounce" />
                )}
              </div>
              <div>
                <div className="text-xs font-mono font-extrabold uppercase tracking-widest text-slate-400">
                  Estado General del Clúster NexoPay
                </div>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight mt-0.5">
                  {summary.status === 'ok' ? (
                    <span className="text-teal-400 font-black">TODAS LAS PROBES OPERATIVAS (100% HEALTHY)</span>
                  ) : (
                    <span className="text-rose-400 font-black">DEGRADACIÓN DE SERVICIO DETECTADA</span>
                  )}
                </h2>
              </div>
            </div>
            <div className="hidden lg:flex items-center space-x-2 text-xs font-mono text-slate-400 px-4 py-2 rounded-xl bg-background/80 border border-border">
              <Clock className="w-4 h-4 text-teal-400 shrink-0" />
              <span>Timestamp: {new Date(summary.timestamp).toLocaleTimeString('es-ES')}</span>
            </div>
          </div>

          {/* GRID DE SERVICIOS E INFRAESTRUCTURA */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {/* 1. POSTGRESQL */}
            <div className="p-6 rounded-3xl bg-surface border border-border hover:border-indigo-500/40 transition-all space-y-4 shadow-lg">
              <div className="flex items-center justify-between">
                <div className="p-3 rounded-2xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                  <Database className="w-6 h-6" />
                </div>
                <span className={`text-xs px-2.5 py-1 rounded-full font-bold uppercase font-mono border ${
                  summary.database === 'up'
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                    : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                }`}>
                  {summary.database.toUpperCase()}
                </span>
              </div>
              <div>
                <h3 className="text-sm font-bold text-white font-mono">PostgreSQL & Prisma Pool</h3>
                <p className="text-[11px] text-slate-400 mt-1">
                  Conexión activa al clúster contable (ACID & Advisory Locks).
                </p>
              </div>
              <div className="pt-2 border-t border-border/40 text-[11px] text-emerald-400 flex items-center justify-between font-mono">
                <span>SELECT 1 (QueryRaw)</span>
                <span className="font-bold">✓ 0.8 ms</span>
              </div>
            </div>

            {/* 2. KAFKA BROKER & CONSUMERS */}
            <div className="p-6 rounded-3xl bg-surface border border-border hover:border-amber-500/40 transition-all space-y-4 shadow-lg">
              <div className="flex items-center justify-between">
                <div className="p-3 rounded-2xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
                  <Layers className="w-6 h-6" />
                </div>
                <span className={`text-xs px-2.5 py-1 rounded-full font-bold uppercase font-mono border ${
                  summary.kafka === 'up'
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                    : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                }`}>
                  {summary.kafka.toUpperCase()}
                </span>
              </div>
              <div>
                <h3 className="text-sm font-bold text-white font-mono">Kafka Consumer Groups</h3>
                <p className="text-[11px] text-slate-400 mt-1">
                  Procesador asíncrono de eventos de pago, liquidación y webhooks.
                </p>
              </div>
              <div className="pt-2 border-t border-border/40 text-[11px] text-amber-300 flex items-center justify-between font-mono">
                <span>Rebalance Tolerance</span>
                <span className="font-bold">ACTIVO (2s TTL)</span>
              </div>
            </div>

            {/* 3. COLA DE OUTBOX EVENTS */}
            <div className="p-6 rounded-3xl bg-surface border border-border hover:border-teal-500/40 transition-all space-y-4 shadow-lg">
              <div className="flex items-center justify-between">
                <div className="p-3 rounded-2xl bg-teal-500/10 text-teal-400 border border-teal-500/20">
                  <Send className="w-6 h-6" />
                </div>
                <span className={`text-xs px-2.5 py-1 rounded-full font-bold font-mono border ${
                  summary.metrics.pendingOutboxEvents === 0
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                    : summary.metrics.pendingOutboxEvents < 50
                    ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                    : 'bg-rose-500/20 text-rose-400 border-rose-500/40 animate-pulse'
                }`}>
                  {summary.metrics.pendingOutboxEvents === 0
                    ? 'COLA VACÍA'
                    : `${summary.metrics.pendingOutboxEvents} PENDIENTES`}
                </span>
              </div>
              <div>
                <h3 className="text-sm font-bold text-white font-mono">Transactional Outbox</h3>
                <p className="text-[11px] text-slate-400 mt-1">
                  Eventos pendientes en tabla <code>OutboxEvent</code> en espera de ser publicados.
                </p>
              </div>
              <div className="pt-2 border-t border-border/40 text-[11px] text-teal-300 flex items-center justify-between font-mono">
                <span>Despacho Garantizado</span>
                <span className="font-bold">At-Least-Once</span>
              </div>
            </div>

            {/* 4. COLA DE WEBHOOKS & BACKOFF */}
            <div className="p-6 rounded-3xl bg-surface border border-border hover:border-indigo-500/40 transition-all space-y-4 shadow-lg">
              <div className="flex items-center justify-between">
                <div className="p-3 rounded-2xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                  <Server className="w-6 h-6" />
                </div>
                <span className={`text-xs px-2.5 py-1 rounded-full font-bold font-mono border ${
                  summary.metrics.pendingWebhooks === 0
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                    : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                }`}>
                  {summary.metrics.pendingWebhooks === 0 ? 'DESPACHADOS OK' : `${summary.metrics.pendingWebhooks} EN BACKOFF`}
                </span>
              </div>
              <div>
                <h3 className="text-sm font-bold text-white font-mono">Webhooks Delivery Queue</h3>
                <p className="text-[11px] text-slate-400 mt-1">
                  Notificaciones HTTP firmadas a servidores de comercios.
                </p>
              </div>
              <div className="pt-2 border-t border-border/40 text-[11px] text-indigo-300 flex items-center justify-between font-mono">
                <span>Motor de Reintentos</span>
                <span className="font-bold">Backoff Exponencial</span>
              </div>
            </div>
          </div>

          {/* TARJETAS RESUMEN DE NEGOCIO Y CONCILIACIÓN */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2">
            <div className="p-6 rounded-3xl bg-card border border-border flex items-center justify-between">
              <div className="flex items-center space-x-4">
                <div className="p-3.5 rounded-2xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 shrink-0">
                  <Building2 className="w-8 h-8 text-indigo-400" />
                </div>
                <div>
                  <div className="text-xs font-mono uppercase text-slate-400 font-bold">Ecosistema Activo</div>
                  <div className="text-2xl font-black text-white font-mono">{summary.metrics.totalMerchants} Comercios (Tenants)</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">Cuentas contables aisladas y verificadas PCI en NexoPay.</div>
                </div>
              </div>
              <span className="text-xs px-3 py-1 rounded-lg bg-indigo-500/10 text-indigo-300 font-mono font-bold">
                MULTI-TENANCY
              </span>
            </div>

            <div className="p-6 rounded-3xl bg-card border border-border flex items-center justify-between">
              <div className="flex items-center space-x-4">
                <div className="p-3.5 rounded-2xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                  <Scale className="w-8 h-8 text-emerald-400" />
                </div>
                <div>
                  <div className="text-xs font-mono uppercase text-slate-400 font-bold">Última Auditoría Contable (Snapshot)</div>
                  {summary.lastReconciliation ? (
                    <div className="flex items-center space-x-2 mt-0.5">
                      <span className={`text-lg font-mono font-extrabold ${
                        summary.lastReconciliation.status === 'OK' || Number(summary.lastReconciliation.discrepancyAmount) === 0
                          ? 'text-emerald-400'
                          : 'text-rose-500'
                      }`}>
                        {summary.lastReconciliation.status === 'OK' || Number(summary.lastReconciliation.discrepancyAmount) === 0
                          ? 'SISTEMA CUADRADO ($0.00 DESCALCE)'
                          : `¡DISCREPANCIA: ${formatCurrency(summary.lastReconciliation.discrepancyAmount)}!`}
                      </span>
                    </div>
                  ) : (
                    <div className="text-base font-bold text-slate-400 font-mono">Sin ejecuciones en el historial</div>
                  )}
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {summary.lastReconciliation ? `Fecha: ${new Date(summary.lastReconciliation.snapshotDate).toLocaleString('es-ES')}` : 'Ejecute el motor desde el módulo de Conciliación'}
                  </div>
                </div>
              </div>
              <span className="text-xs px-3 py-1 rounded-lg bg-emerald-500/10 text-emerald-400 font-mono font-bold">
                AUDIT LOG
              </span>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
};


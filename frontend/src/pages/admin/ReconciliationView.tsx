import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import {
  Scale,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Calendar,
  DollarSign,
  Database,
  History,
  Lock,
  FileText,
  ShieldCheck,
} from 'lucide-react';

interface LedgerSnapshotItem {
  id: string;
  snapshotDate: string;
  totalMoneySupply: number;
  totalDebits: number;
  totalCredits: number;
  discrepancyAmount: number;
  status: string; // 'OK' | 'DISCREPANCY'
  watermarkTransactionId?: string;
  details?: any;
}

export const ReconciliationView: React.FC = () => {
  const { user } = useAuth();

  // Estados de datos
  const [latestSnapshot, setLatestSnapshot] = useState<LedgerSnapshotItem | null>(null);
  const [snapshots, setSnapshots] = useState<LedgerSnapshotItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Estados del Modal de Ejecución Manual y Confirmación Explícita
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState<boolean>(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [runSuccess, setRunSuccess] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  // Estado del Modal de Detalles de Descalce
  const [selectedSnapshot, setSelectedSnapshot] = useState<LedgerSnapshotItem | null>(null);

  const fetchReconciliationData = async () => {
    if (!user || user.role !== 'PLATFORM_ADMIN') return;
    setIsLoading(true);
    setError(null);
    try {
      const [latestRes, snapshotsRes] = await Promise.all([
        api.get('/reconciliation/latest'),
        api.get('/reconciliation/snapshots'),
      ]);

      if (latestRes.data) {
        setLatestSnapshot(latestRes.data);
      } else {
        setLatestSnapshot(null);
      }

      if (Array.isArray(snapshotsRes.data)) {
        setSnapshots(snapshotsRes.data);
      }
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || 'No se pudo consultar el estado del Motor de Conciliación.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchReconciliationData();
  }, [user]);

  const openConfirmModal = () => {
    setIdempotencyKey(crypto.randomUUID());
    setRunSuccess(null);
    setRunError(null);
    setIsConfirmModalOpen(true);
  };

  const handleRunReconciliation = async (e: React.FormEvent) => {
    e.preventDefault();
    // Bloqueo estricto contra doble clic o reintento accidental durante la transacción SERIALIZABLE
    if (isRunning || !!runSuccess) return;
    setIsRunning(true);
    setRunError(null);

    try {
      await api.post(
        '/reconciliation/run',
        {},
        {
          headers: { 'x-idempotency-key': idempotencyKey },
        }
      );

      setRunSuccess('¡Motor de Conciliación ejecutado exitosamente con aislamiento SERIALIZABLE!');
      // NUNCA optimista: consultamos la realidad de BD (nuevo snapshot y saldos)
      fetchReconciliationData();

      setTimeout(() => {
        setIsConfirmModalOpen(false);
        setRunSuccess(null);
      }, 2500);
    } catch (err: any) {
      // Detección estricta y estable mediante código HTTP 409 Conflict y/o código de negocio del backend
      if (err.response?.status === 409 || err.response?.data?.code === 'RECONCILIATION_ALREADY_RUNNING') {
        setRunError('Ya hay una conciliación contable en curso ejecutándose en este momento (Advisory Lock ocupado en la base de datos). Por favor espere a que finalice.');
      } else {
        const msg = err.response?.data?.message || err.message || 'Error al ejecutar la conciliación contable.';
        setRunError(Array.isArray(msg) ? msg.join(', ') : msg);
      }
    } finally {
      setIsRunning(false);
    }
  };

  const formatCurrency = (amount: number | string | undefined) => {
    if (amount === undefined || amount === null || isNaN(Number(amount))) return '$0.00';
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
    }).format(Number(amount));
  };

  const formatDate = (isoString?: string) => {
    if (!isoString) return 'N/A';
    const d = new Date(isoString);
    return d.toLocaleString('es-ES', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header del Módulo */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 p-6 rounded-2xl bg-gradient-to-r from-surface to-card border border-border shadow-lg">
        <div className="flex items-center space-x-4">
          <div className="p-3 rounded-2xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 shadow-inner">
            <Scale className="w-8 h-8" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2">
              <span>Motor de Conciliación Contable y Auditoría</span>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono border border-emerald-500/40 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>SERIALIZABLE ISOLATION</span>
              </span>
            </h1>
            <p className="text-sm text-slate-400">
              Verificación matemática de conservación de masa monetaria y equilibrio de partida doble en PostgreSQL.
            </p>
          </div>
        </div>

        <button
          onClick={openConfirmModal}
          disabled={isLoading || isRunning || isConfirmModalOpen}
          className="flex items-center space-x-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition-all shadow-lg shadow-emerald-600/25 active:scale-95 self-start md:self-auto disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${isRunning ? 'animate-spin' : ''}`} />
          <span>Ejecutar Conciliación Ahora</span>
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-sm flex items-center space-x-3 font-medium">
          <AlertTriangle className="w-5 h-5 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* TARJETA DESTACADA DEL ÚLTIMO SNAPSHOT (GET /reconciliation/latest) */}
      {isLoading ? (
        <div className="p-12 rounded-3xl bg-surface border border-border/80 text-center text-slate-400 space-y-3">
          <Loader2 className="w-10 h-10 animate-spin mx-auto text-emerald-500" />
          <p className="text-xs font-mono">Verificando balance y masa monetaria en el Libro Mayor...</p>
        </div>
      ) : latestSnapshot ? (
        <div
          className={`p-6 md:p-8 rounded-3xl border-2 shadow-2xl transition-all ${
            latestSnapshot.status === 'OK' || Number(latestSnapshot.discrepancyAmount) === 0
              ? 'bg-gradient-to-r from-emerald-950/40 via-surface to-card border-emerald-500/50 shadow-emerald-950/50'
              : 'bg-gradient-to-r from-rose-950/60 via-surface to-card border-rose-500/70 shadow-rose-950/50 animate-pulse'
          }`}
        >
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
            <div className="flex items-start md:items-center space-x-4">
              {latestSnapshot.status === 'OK' || Number(latestSnapshot.discrepancyAmount) === 0 ? (
                <div className="p-4 rounded-3xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 shrink-0 shadow-lg">
                  <CheckCircle2 className="w-12 h-12" />
                </div>
              ) : (
                <div className="p-4 rounded-3xl bg-rose-500/20 text-rose-400 border border-rose-500/50 shrink-0 shadow-lg">
                  <AlertTriangle className="w-12 h-12 text-rose-500" />
                </div>
              )}

              <div className="space-y-1">
                <div className="text-xs font-mono font-extrabold uppercase tracking-widest text-slate-400">
                  Estado del Libro Mayor (Último Snapshot)
                </div>
                {latestSnapshot.status === 'OK' || Number(latestSnapshot.discrepancyAmount) === 0 ? (
                  <h2 className="text-3xl sm:text-4xl font-black text-emerald-400 tracking-tight flex items-center gap-2">
                    <span>SISTEMA CUADRADO</span>
                  </h2>
                ) : (
                  <h2 className="text-3xl sm:text-4xl font-black text-rose-500 tracking-tight flex items-center gap-2">
                    <span>¡DISCREPANCIA DETECTADA!</span>
                  </h2>
                )}
                <p className="text-xs text-slate-300">
                  Auditoría completada el <strong>{formatDate(latestSnapshot.snapshotDate)}</strong> en tiempo real sobre PostgreSQL.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 md:pt-0 border-t md:border-t-0 border-border/40 font-mono text-right">
              <div className="p-3 rounded-xl bg-card/80 border border-border">
                <div className="text-[10px] text-slate-400 font-sans uppercase">Masa Monetaria</div>
                <div className="text-sm sm:text-base font-extrabold text-white mt-1">
                  {formatCurrency(latestSnapshot.totalMoneySupply)}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-card/80 border border-border">
                <div className="text-[10px] text-slate-400 font-sans uppercase">Total Débitos</div>
                <div className="text-sm sm:text-base font-bold text-slate-200 mt-1">
                  {formatCurrency(latestSnapshot.totalDebits)}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-card/80 border border-border">
                <div className="text-[10px] text-slate-400 font-sans uppercase">Total Créditos</div>
                <div className="text-sm sm:text-base font-bold text-slate-200 mt-1">
                  {formatCurrency(latestSnapshot.totalCredits)}
                </div>
              </div>

              <div
                className={`p-3 rounded-xl border ${
                  Number(latestSnapshot.discrepancyAmount) === 0
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                    : 'bg-rose-500/20 border-rose-500/60 text-rose-300 font-black animate-bounce'
                }`}
              >
                <div className="text-[10px] font-sans uppercase font-bold text-slate-200">Diferencia Neta</div>
                <div className="text-base sm:text-lg font-black mt-0.5">
                  {formatCurrency(latestSnapshot.discrepancyAmount)}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="p-12 rounded-3xl bg-surface border border-border/80 text-center text-slate-400 space-y-2">
          <Database className="w-12 h-12 mx-auto text-slate-500 mb-2" />
          <h3 className="text-lg font-bold text-white">Sin Auditorías en el Historial</h3>
          <p className="text-xs">Aún no se ha ejecutado el Cron Job nocturno ni conciliaciones manuales de plataforma.</p>
        </div>
      )}

      {/* ECUACIÓN Y METODOLOGÍA DE AISLAMIENTO */}
      <div className="p-5 rounded-2xl bg-card/90 border border-border shadow-md flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center space-x-3 text-emerald-400">
          <DollarSign className="w-6 h-6 shrink-0 text-emerald-400" />
          <div>
            <span className="text-xs font-mono uppercase font-bold text-white block">Ecuación de Conservación del Ecosistema:</span>
            <span className="text-[12px] font-mono text-emerald-300 block mt-0.5">
              ∑(Saldos Comercios + PlatformRevenue + Payouts) == ∑(PaymentIntents SUCCEEDED) − ∑(Refunds)
            </span>
          </div>
        </div>
        <div className="text-right text-slate-400 text-xs max-w-sm">
          Bloqueo por <strong>Advisory Lock</strong> (#884729103) para evitar ejecuciones concurrentes multi-pod en K8s.
        </div>
      </div>

      {/* TABLA HISTÓRICA DE SNAPSHOTS (GET /reconciliation/snapshots) */}
      <div className="rounded-3xl bg-surface border border-border/80 shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-border/60 bg-card/40 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <History className="w-4 h-4 text-emerald-400" />
            <h3 className="text-xs font-mono font-bold text-slate-300 uppercase tracking-wider">
              Bitácora Histórica de Auditorías de Conciliación
            </h3>
          </div>
          <span className="text-xs font-mono text-slate-400">Registros en BD: <strong className="text-white">{snapshots.length}</strong></span>
        </div>

        {isLoading ? (
          <div className="py-20 text-center text-slate-500 text-xs font-mono">Cargando historial de auditorías...</div>
        ) : snapshots.length === 0 ? (
          <div className="py-16 text-center text-slate-500 text-sm">No hay registros históricos de conciliación disponibles.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-300">
              <thead className="bg-card text-[11px] font-mono uppercase text-slate-400 border-b border-border/80 tracking-wider">
                <tr>
                  <th className="py-3 px-6">Fecha y Hora</th>
                  <th className="py-3 px-6">Estado Contable</th>
                  <th className="py-3 px-6 text-right">Masa Monetaria Total</th>
                  <th className="py-3 px-6 text-right">Débitos Auditados</th>
                  <th className="py-3 px-6 text-right">Créditos Auditados</th>
                  <th className="py-3 px-6 text-right">Diferencia (Descalce)</th>
                  <th className="py-3 px-6 text-center">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40 font-mono text-xs">
                {snapshots.map((snap) => (
                  <tr key={snap.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-4 px-6 text-slate-300 font-semibold">
                      <div className="flex items-center space-x-2">
                        <Calendar className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                        <span>{formatDate(snap.snapshotDate)}</span>
                      </div>
                    </td>
                    <td className="py-4 px-6">
                      {snap.status === 'OK' || Number(snap.discrepancyAmount) === 0 ? (
                        <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 font-bold text-[10px] uppercase">
                          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                          <span>Cuadrada (OK)</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center space-x-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/40 font-extrabold text-[10px] uppercase animate-pulse">
                          <AlertTriangle className="w-3 h-3 text-rose-500" />
                          <span>Descalce Detectado</span>
                        </span>
                      )}
                    </td>
                    <td className="py-4 px-6 text-right font-extrabold text-white">
                      {formatCurrency(snap.totalMoneySupply)}
                    </td>
                    <td className="py-4 px-6 text-right text-slate-300">
                      {formatCurrency(snap.totalDebits)}
                    </td>
                    <td className="py-4 px-6 text-right text-slate-300">
                      {formatCurrency(snap.totalCredits)}
                    </td>
                    <td className="py-4 px-6 text-right font-black">
                      {Number(snap.discrepancyAmount) === 0 ? (
                        <span className="text-emerald-400">$0.00</span>
                      ) : (
                        <span className="text-rose-400 bg-rose-500/10 px-2 py-1 rounded border border-rose-500/30">
                          {formatCurrency(snap.discrepancyAmount)}
                        </span>
                      )}
                    </td>
                    <td className="py-4 px-6 text-center">
                      <button
                        type="button"
                        onClick={() => setSelectedSnapshot(snap)}
                        className="p-1.5 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 transition-all inline-flex items-center space-x-1 text-[11px]"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Detalles</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL DE CONFIRMACIÓN EXPLÍCITA ANTES DE DISPARAR RECONCILIACIÓN MANUAL */}
      {isConfirmModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className="w-full max-w-lg rounded-3xl bg-surface border border-border shadow-2xl overflow-hidden p-6 md:p-8 space-y-6">
            <div className="flex items-center space-x-3 pb-4 border-b border-border/60">
              <div className="p-3 rounded-2xl bg-amber-500/10 text-amber-400 border border-amber-500/20 shrink-0">
                <Lock className="w-7 h-7 text-amber-400" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">Confirmar Auditoría en Vivo</h3>
                <p className="text-xs text-slate-400 font-mono">Operación pesada con Aislamiento SERIALIZABLE</p>
              </div>
            </div>

            {runError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center space-x-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{runError}</span>
              </div>
            )}

            {runSuccess && (
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center space-x-2 font-bold animate-bounce">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <span>{runSuccess}</span>
              </div>
            )}

            <div className="space-y-3 text-xs text-slate-300 leading-relaxed font-sans">
              <p>
                Está a punto de iniciar una ejecución manual del motor de conciliación bancaria y contable sobre <strong>todos los saldos e historiales</strong> de NexoPay.
              </p>
              <div className="p-4 rounded-xl bg-background/90 border border-border font-mono text-[11px] text-amber-300 space-y-1.5">
                <div>🔒 <strong>Aislamiento SERIALIZABLE:</strong> Esta consulta abre una transacción interactiva al más alto nivel en PostgreSQL para prevenir lecturas fantasma.</div>
                <div>🛡️ <strong>Advisory Lock (884729103):</strong> Bloquea ejecuciones concurrentes y puede generar una ligera contención contable si se abusa en horas pico.</div>
              </div>
              <p className="text-[11px] text-slate-400">
                Por esta razón, la operación requiere confirmación explícita. ¿Desea proceder con el barrido del Libro Mayor ahora?
              </p>
            </div>

            <div className="pt-3 border-t border-border/60 flex items-center justify-end space-x-3">
              <button
                type="button"
                onClick={() => setIsConfirmModalOpen(false)}
                disabled={isRunning}
                className="px-5 py-2.5 rounded-xl bg-card hover:bg-card/80 text-slate-300 border border-border text-xs font-semibold transition-all"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleRunReconciliation}
                disabled={isRunning || !!runSuccess}
                className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs shadow-lg shadow-emerald-600/30 transition-all flex items-center space-x-2"
              >
                {isRunning ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Bloqueando Tablas y Auditando...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-4 h-4" />
                    <span>Sí, Ejecutar Motor de Conciliación</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE DETALLES DEL SNAPSHOT */}
      {selectedSnapshot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className="w-full max-w-xl rounded-3xl bg-surface border border-border shadow-2xl overflow-hidden p-6 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-border/60">
              <div className="flex items-center space-x-2.5">
                <FileText className="w-5 h-5 text-indigo-400" />
                <h3 className="text-sm font-bold text-white font-mono">Detalles del Asiento de Auditoría</h3>
              </div>
              <span className="text-xs font-mono text-slate-400">ID: {selectedSnapshot.id.substring(0, 8)}...</span>
            </div>

            <div className="space-y-3 font-mono text-xs text-slate-300">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-2.5 rounded-xl bg-card border border-border">
                  <div className="text-[10px] text-slate-400 uppercase">Masa Monetaria:</div>
                  <div className="text-emerald-400 font-bold mt-0.5">{formatCurrency(selectedSnapshot.totalMoneySupply)}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-card border border-border">
                  <div className="text-[10px] text-slate-400 uppercase">Diferencia Detectada:</div>
                  <div className="text-rose-400 font-bold mt-0.5">{formatCurrency(selectedSnapshot.discrepancyAmount)}</div>
                </div>
              </div>

              {selectedSnapshot.watermarkTransactionId && (
                <div className="p-3 rounded-xl bg-card/60 border border-border/80">
                  <span className="text-slate-400 text-[10px] block uppercase">Transacción Marca de Agua (Watermark):</span>
                  <span className="text-indigo-300 text-[11px] select-all font-mono">{selectedSnapshot.watermarkTransactionId}</span>
                </div>
              )}

              {selectedSnapshot.details && (
                <div className="space-y-1">
                  <span className="text-[11px] text-slate-400 font-bold uppercase block">Payload JSON del Motor Contable:</span>
                  <pre className="p-3 rounded-xl bg-background border border-border text-[10px] text-amber-300 overflow-x-auto max-h-48 leading-relaxed">
                    {JSON.stringify(selectedSnapshot.details, null, 2)}
                  </pre>
                </div>
              )}
            </div>

            <div className="pt-2 flex justify-end border-t border-border/40">
              <button
                type="button"
                onClick={() => setSelectedSnapshot(null)}
                className="px-6 py-2 rounded-xl bg-card hover:bg-white/10 text-white font-semibold text-xs border border-border transition-all"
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

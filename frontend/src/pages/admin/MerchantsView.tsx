import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import {
  Building2,
  Plus,
  Key,
  Copy,
  Check,
  AlertCircle,
  Loader2,
  Calendar,
  ShieldCheck,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  Mail,
  Lock,
  Wallet,
} from 'lucide-react';

interface MerchantItem {
  id: string;
  name: string;
  email: string;
  publishableKey: string;
  isActive: boolean;
  createdAt: string;
  balance?: {
    availableBalance: number;
    pendingBalance: number;
    currency?: string;
  };
}

interface NewlyCreatedMerchant {
  id: string;
  name: string;
  email: string;
  publishableKey: string;
  secretKey: string;
  dashboardUser?: {
    email: string;
    password?: string;
  };
}

export const MerchantsView: React.FC = () => {
  const { user } = useAuth();

  // Estados del Listado
  const [merchants, setMerchants] = useState<MerchantItem[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [limit] = useState<number>(10);
  const [offset, setOffset] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Estados del Modal de Alta
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [nameInput, setNameInput] = useState<string>('');
  const [emailInput, setEmailInput] = useState<string>('');
  const [passwordInput, setPasswordInput] = useState<string>('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [newMerchantResult, setNewMerchantResult] = useState<NewlyCreatedMerchant | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fetchMerchants = async () => {
    if (!user || user.role !== 'PLATFORM_ADMIN') return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await api.get('/merchants', {
        params: { limit, offset },
      });
      if (res.data && Array.isArray(res.data.data)) {
        setMerchants(res.data.data);
        setTotalCount(res.data.total || res.data.data.length);
      }
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || 'No se pudieron consultar los comercios.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchMerchants();
  }, [user, offset]);

  // Abrir modal de alta generando UUID para prevención anti-reintento accidental e idempotencia
  const openCreateModal = () => {
    setNameInput('');
    setEmailInput('');
    setPasswordInput('');
    setIdempotencyKey(crypto.randomUUID());
    setModalError(null);
    setNewMerchantResult(null);
    setIsModalOpen(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Bloqueo estricto de doble clic / doble envío
    if (isSubmitting || newMerchantResult) return;
    setIsSubmitting(true);
    setModalError(null);

    try {
      const payload: any = {
        name: nameInput,
        email: emailInput,
      };
      if (passwordInput.trim() !== '') {
        payload.password = passwordInput;
      }

      const res = await api.post('/merchants', payload, {
        headers: {
          'x-idempotency-key': idempotencyKey,
        },
      });

      if (res.data && res.data.secretKey) {
        setNewMerchantResult(res.data);
        // Sincronización SIEMPRE desde la base de datos (nunca optimista) al recargar la tabla
        fetchMerchants();
      } else {
        throw new Error('No se recibió la Secret Key en la respuesta de creación.');
      }
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || 'Error al registrar el comercio.';
      setModalError(Array.isArray(msg) ? msg.join(', ') : msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(label);
    setTimeout(() => setCopiedKey(null), 3000);
  };

  const formatDate = (isoString: string) => {
    if (!isoString) return 'N/A';
    const date = new Date(isoString);
    return date.toLocaleDateString('es-ES', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  };

  const formatCurrency = (amount: number, currency = 'USD') => {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: currency.toUpperCase(),
      minimumFractionDigits: 2,
    }).format(amount);
  };

  const totalPages = Math.ceil(totalCount / limit) || 1;
  const currentPage = Math.floor(offset / limit) + 1;

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header del Módulo */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 p-6 rounded-2xl bg-gradient-to-r from-surface to-card border border-border shadow-lg">
        <div className="flex items-center space-x-4">
          <div className="p-3 rounded-2xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/30 shadow-inner">
            <Building2 className="w-8 h-8" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2">
              <span>Gestión del Ecosistema de Comercios</span>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 font-mono border border-indigo-500/40 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
                <span>PLATFORM_ADMIN</span>
              </span>
            </h1>
            <p className="text-sm text-slate-400">
              Alta de tenants contables, provisión de credenciales de Vault PCI y monitoreo de saldos en tiempo real.
            </p>
          </div>
        </div>

        <button
          onClick={openCreateModal}
          className="flex items-center space-x-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-semibold text-xs transition-all shadow-lg shadow-primary/25 active:scale-95 self-start md:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Registrar Nuevo Comercio</span>
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-sm flex items-center space-x-3 font-medium">
          <AlertCircle className="w-5 h-5 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* TABLA PAGinADA DE COMERCIOS */}
      <div className="rounded-3xl bg-surface border border-border/80 shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-border/60 bg-card/40 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Key className="w-4 h-4 text-amber-400" />
            <h3 className="text-xs font-mono font-bold text-slate-300 uppercase tracking-wider">
              Comercios Activos en el Libro Mayor (Excluyendo Hashed Secrets)
            </h3>
          </div>
          <div className="text-xs text-slate-400 font-mono">
            Total en BD: <span className="text-white font-bold">{totalCount}</span>
          </div>
        </div>

        {isLoading ? (
          <div className="py-24 text-center text-slate-400 space-y-3">
            <Loader2 className="w-10 h-10 animate-spin mx-auto text-indigo-500" />
            <p className="text-xs font-mono">Cargando nómina de comercios y saldos contables...</p>
          </div>
        ) : merchants.length === 0 ? (
          <div className="py-20 text-center text-slate-500 text-sm font-medium space-y-2">
            <Building2 className="w-12 h-12 mx-auto text-slate-600 mb-2" />
            <p>No se encontraron comercios registrados en el sistema.</p>
            <p className="text-xs text-slate-400">Haga clic en "Registrar Nuevo Comercio" para dar de alta el primer tenant.</p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm text-slate-300">
                <thead className="bg-card text-[11px] font-mono uppercase text-slate-400 border-b border-border/80 tracking-wider">
                  <tr>
                    <th className="py-3 px-6">Comercio</th>
                    <th className="py-3 px-6">Email de Admin</th>
                    <th className="py-3 px-6">Publishable Key</th>
                    <th className="py-3 px-6 text-right">Saldo Disponible</th>
                    <th className="py-3 px-6 text-right">En Tránsito (Pendiente)</th>
                    <th className="py-3 px-6 text-center">Estado</th>
                    <th className="py-3 px-6">Fecha Registro</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/40 font-mono text-xs">
                  {merchants.map((m) => (
                    <tr key={m.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-4 px-6 font-sans font-bold text-white">
                        <div className="flex items-center space-x-2.5">
                          <div className="w-8 h-8 rounded-lg bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 shrink-0 font-mono font-extrabold">
                            {m.name.substring(0, 2).toUpperCase()}
                          </div>
                          <span className="truncate max-w-[180px]" title={m.name}>{m.name}</span>
                        </div>
                      </td>
                      <td className="py-4 px-6 text-slate-400 font-sans">
                        <div className="flex items-center space-x-1.5">
                          <Mail className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          <span>{m.email}</span>
                        </div>
                      </td>
                      <td className="py-4 px-6 text-indigo-300 font-mono text-[11px]">
                        <span className="px-2 py-1 rounded bg-indigo-500/10 border border-indigo-500/20 select-all font-mono">
                          {m.publishableKey}
                        </span>
                      </td>
                      <td className="py-4 px-6 text-right font-mono font-extrabold text-emerald-400">
                        <div className="inline-flex items-center space-x-1">
                          <Wallet className="w-3.5 h-3.5 text-emerald-500" />
                          <span>{m.balance ? formatCurrency(m.balance.availableBalance, m.balance.currency || 'USD') : '$0.00'}</span>
                        </div>
                      </td>
                      <td className="py-4 px-6 text-right font-mono text-amber-400 font-bold">
                        {m.balance ? formatCurrency(m.balance.pendingBalance, m.balance.currency || 'USD') : '$0.00'}
                      </td>
                      <td className="py-4 px-6 text-center">
                        {m.isActive ? (
                          <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 font-extrabold text-[10px] uppercase">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            <span>Activo</span>
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full bg-slate-500/10 text-slate-400 border border-slate-500/30 text-[10px] font-extrabold uppercase">
                            Inactiva
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-6 text-slate-400 text-[11px]">
                        <div className="flex items-center space-x-1.5">
                          <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                          <span>{formatDate(m.createdAt)}</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Paginación */}
            {totalPages > 1 && (
              <div className="px-6 py-4 bg-card/50 border-t border-border/60 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400 font-mono">
                <div>
                  Mostrando página <strong className="text-white font-sans">{currentPage}</strong> de <strong className="text-white font-sans">{totalPages}</strong> ({merchants.length} registros en esta vista)
                </div>
                <div className="flex items-center space-x-2">
                  <button
                    onClick={() => setOffset(Math.max(0, offset - limit))}
                    disabled={offset === 0 || isLoading}
                    className="px-3 py-1.5 rounded-lg bg-card hover:bg-card/80 text-white border border-border disabled:opacity-40 transition-all flex items-center space-x-1"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Anterior</span>
                  </button>
                  <button
                    onClick={() => setOffset(offset + limit)}
                    disabled={currentPage >= totalPages || isLoading}
                    className="px-3 py-1.5 rounded-lg bg-card hover:bg-card/80 text-white border border-border disabled:opacity-40 transition-all flex items-center space-x-1"
                  >
                    <span>Siguiente</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* MODAL DE ALTA DE COMERCIO / EXHIBICIÓN DE SECRET KEY POR ÚNICA VEZ */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn">
          <div className="w-full max-w-2xl rounded-3xl bg-surface border border-border shadow-2xl overflow-hidden p-6 md:p-8 space-y-6">
            {!newMerchantResult ? (
              <>
                <div className="flex items-center space-x-3 pb-4 border-b border-border/60">
                  <div className="p-3 rounded-2xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                    <Building2 className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-white">Dar de Alta Nuevo Comercio (Tenant)</h3>
                    <p className="text-xs text-slate-400">Emisión de cuenta contable, usuario de dashboard y claves criptográficas</p>
                  </div>
                </div>

                {modalError && (
                  <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center space-x-2 font-medium">
                    <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                    <span>{modalError}</span>
                  </div>
                )}

                <form onSubmit={handleCreateSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-300 font-mono uppercase">
                      Nombre del Comercio (Empresa o Razón Social):
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="ej. Acme Corp S.A. de C.V."
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      disabled={isSubmitting}
                      className="w-full px-4 py-2.5 rounded-xl bg-card border border-border text-white text-xs font-medium focus:outline-none focus:border-indigo-500 transition-colors"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-300 font-mono uppercase flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-indigo-400" />
                      <span>Correo del Administrador (MERCHANT_ADMIN):</span>
                    </label>
                    <input
                      type="email"
                      required
                      placeholder="admin@acmecorp.com"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      disabled={isSubmitting}
                      className="w-full px-4 py-2.5 rounded-xl bg-card border border-border text-white text-xs font-mono focus:outline-none focus:border-indigo-500 transition-colors"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-slate-300 font-mono uppercase flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-amber-400" />
                        <span>Contraseña Inicial de Dashboard (Opcional):</span>
                      </span>
                      <span className="text-slate-500 font-normal">Deje en blanco para autogenerar</span>
                    </label>
                    <input
                      type="password"
                      placeholder="••••••••••••"
                      value={passwordInput}
                      onChange={(e) => setPasswordInput(e.target.value)}
                      disabled={isSubmitting}
                      className="w-full px-4 py-2.5 rounded-xl bg-card border border-border text-white text-xs font-mono focus:outline-none focus:border-indigo-500 transition-colors"
                    />
                    <p className="text-[11px] text-slate-500">
                      Esta clave protegerá el acceso del comerciante al Dashboard F1 (rol <code>MERCHANT_ADMIN</code>).
                    </p>
                  </div>

                  <div className="pt-3 border-t border-border/60 flex items-center justify-end space-x-3">
                    <button
                      type="button"
                      onClick={() => setIsModalOpen(false)}
                      disabled={isSubmitting}
                      className="px-5 py-2.5 rounded-xl bg-card hover:bg-card/80 text-slate-300 border border-border text-xs font-semibold transition-all"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-xs shadow-lg shadow-indigo-600/30 transition-all flex items-center space-x-2"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Emitiendo Credenciales y Vault PCI...</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Confirmar Alta y Generar Secret Key</span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </>
            ) : (
              /* ESTADO DE CONFIRMACIÓN Y ENTREGA DE SECRET KEY POR ÚNICA VEZ */
              <div className="space-y-6 animate-fadeIn">
                <div className="p-5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center space-x-4">
                  <div className="p-3 rounded-2xl bg-emerald-500/20 text-emerald-400 shrink-0">
                    <CheckCircle2 className="w-8 h-8 animate-bounce" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-emerald-300">¡Comercio Registrado y Credenciales Emitidas!</h3>
                    <p className="text-xs text-slate-300 leading-relaxed mt-0.5">
                      Se ha inicializado el balance de libro mayor del tenant y se han generado las API Keys criptográficas del Vault.
                    </p>
                  </div>
                </div>

                {/* ADVERTENCIA CRÍTICA DE SEGURIDAD */}
                <div className="p-4 rounded-2xl bg-amber-500/15 border-2 border-amber-500/40 text-amber-200 text-xs space-y-2">
                  <div className="font-extrabold flex items-center space-x-2 uppercase font-mono tracking-wide text-amber-300">
                    <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 animate-pulse" />
                    <span>⚠️ ATENCIÓN CRÍTICA: ENTREGA ÚNICA DE CREDENCIALES SECRETAS</span>
                  </div>
                  <p className="text-slate-300 text-[12px] leading-relaxed font-sans">
                    Esta es la <strong>única vez</strong> que el sistema mostrará la <strong>Secret Key</strong> en texto plano. Por mandato arquitectónico PCI-DSS y prevención de fugas, nuestra base de datos almacena exclusivamente su hash SHA-256 (<code>secretKeyHash</code>) y jamás podrá ser consultado ni descifrado posteriormente ni siquiera por administradores de plataforma.
                  </p>
                </div>

                {/* CAJA DE EXHIBICIÓN DE CREDENCIALES */}
                <div className="p-5 rounded-2xl bg-background/90 border border-indigo-500/30 space-y-4 font-mono text-xs">
                  <div>
                    <span className="text-slate-400 block mb-1 uppercase font-extrabold text-[10px]">
                      Comercio / Tenant ID:
                    </span>
                    <span className="text-white font-sans text-sm font-bold block">{newMerchantResult.name} ({newMerchantResult.email})</span>
                  </div>

                  <div className="p-3 rounded-xl bg-card border border-border/80 flex items-center justify-between gap-3">
                    <div>
                      <span className="text-slate-400 text-[10px] block uppercase">Publishable Key (Frontend / Checkout):</span>
                      <span className="text-indigo-300 select-all text-sm font-extrabold">{newMerchantResult.publishableKey}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyToClipboard(newMerchantResult.publishableKey, 'pk')}
                      className="px-3 py-1.5 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-300 font-mono text-[11px] border border-indigo-500/30 transition-all flex items-center space-x-1.5 shrink-0"
                    >
                      {copiedKey === 'pk' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === 'pk' ? '¡Copiada!' : 'Copiar'}</span>
                    </button>
                  </div>

                  <div className="p-3.5 rounded-xl bg-amber-500/10 border-2 border-amber-500/40 flex items-center justify-between gap-3 shadow-inner">
                    <div>
                      <span className="text-amber-300 text-[10px] block uppercase font-black tracking-wider flex items-center gap-1">
                        <Lock className="w-3 h-3" />
                        <span>Secret Key (Servidor a Servidor — ¡MOSTRO POR ÚNICA VEZ!):</span>
                      </span>
                      <span className="text-amber-300 select-all text-sm font-black font-mono tracking-tight block mt-0.5">
                        {newMerchantResult.secretKey}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyToClipboard(newMerchantResult.secretKey, 'sk')}
                      className="px-3.5 py-2 rounded-xl bg-amber-500 text-black hover:bg-amber-400 font-bold text-[11px] font-sans transition-all flex items-center space-x-1.5 shadow-md shrink-0 active:scale-95"
                    >
                      {copiedKey === 'sk' ? <Check className="w-4 h-4 text-black" /> : <Copy className="w-4 h-4 text-black" />}
                      <span>{copiedKey === 'sk' ? '¡Copiada en Portapapeles!' : 'Copiar Secret Key'}</span>
                    </button>
                  </div>

                  {newMerchantResult.dashboardUser && (
                    <div className="p-3 rounded-xl bg-card/80 border border-border flex items-center justify-between text-slate-300">
                      <div>
                        <span className="text-slate-400 text-[10px] block uppercase">Credenciales de Acceso Dashboard F1 (MERCHANT_ADMIN):</span>
                        <div className="mt-1">
                          Email: <strong className="text-white select-all">{newMerchantResult.dashboardUser.email}</strong> | Password: <strong className="text-emerald-300 select-all">{newMerchantResult.dashboardUser.password}</strong>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyToClipboard(`Email: ${newMerchantResult.dashboardUser?.email}\nPassword: ${newMerchantResult.dashboardUser?.password}`, 'creds')}
                        className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 text-[11px] border border-border transition-all flex items-center space-x-1.5 shrink-0"
                      >
                        {copiedKey === 'creds' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedKey === 'creds' ? '¡Copiados!' : 'Copiar Login'}</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="w-full sm:w-auto px-8 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow-xl shadow-indigo-600/30 transition-all text-center"
                  >
                    Confirmo haber guardado de forma segura la Secret Key — Cerrar Ventana
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

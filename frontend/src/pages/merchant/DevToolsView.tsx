/**
 * =========================================================================================================
 * EXCEPCIÓN DE SEGURIDAD Y JUSTIFICACIÓN ARQUITECTÓNICA DEL GENERADOR DE INTENTS DE PRUEBA (A.6)
 * =========================================================================================================
 * PREGUNTA: ¿Por qué es seguro llamar a POST /payment_intents desde esta pantalla y no en /checkout-public?
 * 
 * RESPUESTA Y DIRECTIVA DE SISTEMA:
 * 1. EN ESTE DASHBOARD (/merchant/dev-tools): Esta pantalla vive exclusivamente dentro del proyecto privado 
 *    del Dashboard (Fase F1/F3), autenticado mediante sesiones de humano logueado con rol MERCHANT_ADMIN o 
 *    PLATFORM_ADMIN. Las solicitudes viajan respaldadas por cookies httpOnly inaccesibles al JS del navegador,
 *    verificadas con Token Versioning en tiempo real y blindadas por DashboardAuthGuard/ApiKeyAuthGuard. 
 *    Por lo tanto, llamar a POST /payment_intents para generar un cobro de prueba es completamente seguro 
 *    y autorizado al 100% bajo la identidad del comerciante autenticado.
 * 
 * 2. EN EL CHECKOUT PÚBLICO (/checkout-public - Fase F2): Aquel proyecto se despliega de cara a cualquier 
 *    cliente final y carece de sesión o identidad de comercio. Si se permitiera crear PaymentIntents desde el 
 *    código del checkout público, se requeriría embeber la secretKey o saltarse los mecanismos de autorización, 
 *    exponiendo las credenciales maestras del comercio o permitiendo fraudes en la creación arbitraria de cobros.
 *    Por esta razón, un generador de intents DEBE vivir aquí en herramientas de desarrollo autenticadas (o en un
 *    script privado de backend), NUNCA en el bundle público del checkout.
 * =========================================================================================================
 */

import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import {
  Terminal,
  Play,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ExternalLink,
  Copy,
  Check,
  ShieldCheck,
  Key,
  Lock,
  RefreshCw,
  ArrowRight,
} from 'lucide-react';

interface MerchantInfo {
  id: string;
  name: string;
  email: string;
  publishableKey: string;
}

interface CreatedIntent {
  id: string;
  amount: number;
  currency: string;
  status: string;
  captureMethod: string;
  client_secret: string; // Únicamente devuelto en la respuesta inicial de creación por seguridad
}

export const DevToolsView: React.FC = () => {
  const { user } = useAuth();

  const [merchantInfo, setMerchantInfo] = useState<MerchantInfo | null>(null);
  const [isLoadingMerchant, setIsLoadingMerchant] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Estados del Formulario de Generación de Intent
  const [amount, setAmount] = useState<string>('49.99');
  const [currency, setCurrency] = useState<string>('usd');
  const [captureMethod, setCaptureMethod] = useState<string>('AUTOMATIC');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());
  
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdIntent, setCreatedIntent] = useState<CreatedIntent | null>(null);

  // Base URL configurable para el proyecto de Checkout Público (puerto 3001 por defecto en F2)
  const [checkoutBaseUrl, setCheckoutBaseUrl] = useState<string>('http://localhost:3001');

  // Estados visuales de copia de portapapeles
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const fetchMerchantInfo = async () => {
    if (!user) return;
    setIsLoadingMerchant(true);
    setError(null);
    try {
      const res = await api.get('/merchants/me');
      if (res.data) {
        setMerchantInfo(res.data);
      }
    } catch (err: any) {
      setError('No se pudo cargar la clave pública (publishableKey) del comercio.');
    } finally {
      setIsLoadingMerchant(false);
    }
  };

  useEffect(() => {
    fetchMerchantInfo();
  }, [user]);

  const handleCreateIntent = async (e: React.FormEvent) => {
    e.preventDefault();
    // Prevención estricta de doble envío/doble clic
    if (isCreating || !amount) return;
    setIsCreating(true);
    setCreateError(null);
    setCreatedIntent(null);

    try {
      const parsedAmount = parseFloat(amount);
      if (isNaN(parsedAmount) || parsedAmount <= 0) {
        throw new Error('Ingrese un monto válido mayor a 0.');
      }

      // Generar y enviar solicitud de creación con header de idempotencia
      const currentIdempotencyKey = idempotencyKey || crypto.randomUUID();
      const res = await api.post(
        '/payment_intents',
        {
          amount: parsedAmount,
          currency: currency.toLowerCase(),
          captureMethod: captureMethod.toUpperCase(),
        },
        { headers: { 'x-idempotency-key': currentIdempotencyKey } }
      );

      // NUNCA optimista: tomamos la respuesta real confirmada por el backend en el POST
      if (res.data && res.data.client_secret) {
        setCreatedIntent(res.data);
        // Renovamos el UUID de idempotencia en sesión por si desea crear otro cobro de prueba luego
        setIdempotencyKey(crypto.randomUUID());
      } else {
        throw new Error('La respuesta del servidor no incluyó el client_secret del cobro.');
      }
    } catch (err: any) {
      const msg = err.response?.data?.message || err.message || 'Error al generar el PaymentIntent de prueba.';
      setCreateError(Array.isArray(msg) ? msg.join(', ') : msg);
    } finally {
      setIsCreating(false);
    }
  };

  const copyToClipboard = (text: string, field: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const openInCheckout = () => {
    if (!createdIntent || !merchantInfo) return;
    const url = new URL(checkoutBaseUrl);
    url.searchParams.set('pk', merchantInfo.publishableKey);
    url.searchParams.set('pi', createdIntent.id);
    // CRÍTICO POR SEGURIDAD: NO adjuntar client_secret en query params para prevenir fugas en logs web, proxies o cabeceras Referer.
    window.open(url.toString(), '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Cabecera Principal */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6 p-8 rounded-3xl bg-gradient-to-r from-surface via-card to-amber-950/20 border border-border shadow-2xl relative overflow-hidden">
        <div className="flex items-center space-x-5 relative z-10">
          <div className="p-4 rounded-2xl bg-amber-500/10 text-amber-400 border border-amber-500/30 shadow-inner">
            <Terminal className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <div className="inline-flex items-center space-x-2 px-2.5 py-0.5 rounded-md bg-amber-500/10 text-amber-300 text-[10px] font-mono font-bold uppercase tracking-wider border border-amber-500/20">
              <span>Sandbox & Simuladores de Integración</span>
            </div>
            <h1 className="text-3xl font-extrabold text-white tracking-tight">
              Herramientas de Desarrollo (DevTools)
            </h1>
            <p className="text-sm text-slate-400 max-w-2xl">
              Generador autenticado de PaymentIntents y enlaces de prueba para la interfaz externa de Checkout Público.
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-3 self-start lg:self-auto">
          <button
            onClick={fetchMerchantInfo}
            disabled={isLoadingMerchant}
            className="inline-flex items-center space-x-2 px-5 py-3 rounded-2xl bg-card hover:bg-card/80 text-slate-200 border border-border text-sm font-semibold transition-all shadow-md"
          >
            <RefreshCw className={`w-4 h-4 text-amber-400 ${isLoadingMerchant ? 'animate-spin' : ''}`} />
            <span>Recargar Clave Pública</span>
          </button>
        </div>
      </div>

      {/* Nota Explicativa de Seguridad y Separación de Proyectos */}
      <div className="p-6 rounded-3xl bg-card/90 border-2 border-indigo-500/40 text-slate-300 space-y-3 shadow-xl">
        <div className="flex items-center space-x-3 text-indigo-400 font-bold text-sm">
          <ShieldCheck className="w-5 h-5 shrink-0 text-indigo-400" />
          <span className="uppercase tracking-wider font-mono text-white">Directiva de Seguridad: ¿Por qué este generador corre aquí?</span>
        </div>
        <p className="text-xs leading-relaxed text-slate-300">
          Al operar bajo el dominio <code>/merchant/dev-tools</code> del Dashboard autenticado por sesión humana con cookies <strong>httpOnly</strong> (Fase F1), esta herramienta posee el privilegio legítimo de invocar a <code>POST /payment_intents</code> en nombre del comercio. Por el contrario, la superficie pública del Checkout (<code>/checkout-public</code>) está completamente aislada y nunca debe almacenar credenciales ni generar cobros por sí misma, protegiendo al sistema contra fugas de claves secretas y manipulaciones maliciosas.
        </p>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center space-x-3 font-medium">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* COLUMNA IZQUIERDA: FORMULARIO GENERADOR DE INTENT */}
        <div className="p-8 rounded-3xl bg-surface border border-border/80 shadow-2xl space-y-6 flex flex-col justify-between">
          <div className="space-y-5">
            <div className="flex items-center justify-between border-b border-border/60 pb-4">
              <div className="flex items-center space-x-3">
                <div className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                  <Play className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-white tracking-tight">Crear Cobro (PaymentIntent) de Prueba</h3>
              </div>
              <span className="text-[10px] font-mono font-bold text-indigo-300 bg-indigo-500/10 px-2.5 py-1 rounded-lg border border-indigo-500/20">
                POST /payment_intents
              </span>
            </div>

            <form onSubmit={handleCreateIntent} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300 font-mono uppercase">Monto a Cobrar:</label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-3 text-slate-400 font-mono font-bold">$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.5"
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      disabled={isCreating}
                      className="w-full pl-8 pr-4 py-2.5 rounded-xl bg-card border border-border text-white font-mono text-sm focus:outline-none focus:border-indigo-500 transition-colors"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-300 font-mono uppercase">Moneda:</label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    disabled={isCreating}
                    className="w-full px-4 py-2.5 rounded-xl bg-card border border-border text-white font-mono text-sm focus:outline-none focus:border-indigo-500 transition-colors cursor-pointer uppercase"
                  >
                    <option value="usd">USD ($)</option>
                    <option value="eur">EUR (€)</option>
                    <option value="mxn">MXN ($)</option>
                    <option value="gbp">GBP (£)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 font-mono uppercase">
                  Método de Captura en Libro Mayor:
                </label>
                <select
                  value={captureMethod}
                  onChange={(e) => setCaptureMethod(e.target.value)}
                  disabled={isCreating}
                  className="w-full px-4 py-2.5 rounded-xl bg-card border border-border text-slate-200 text-xs font-semibold focus:outline-none focus:border-indigo-500 transition-colors cursor-pointer"
                >
                  <option value="AUTOMATIC">AUTOMATIC (Liquidación Inmediata tras Autorización)</option>
                  <option value="MANUAL">MANUAL (Retención Temporal / Requiere Captura T+n)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-400 font-mono uppercase text-[10px] flex justify-between">
                  <span>UUID de Idempotencia (Autogenerado en UI):</span>
                  <button
                    type="button"
                    onClick={() => setIdempotencyKey(crypto.randomUUID())}
                    className="text-indigo-400 hover:underline font-bold"
                  >
                    Regenerar UUID
                  </button>
                </label>
                <input
                  type="text"
                  readOnly
                  value={idempotencyKey}
                  className="w-full px-4 py-2 rounded-xl bg-card/60 border border-border/60 text-slate-400 font-mono text-[11px] cursor-not-allowed select-all"
                />
              </div>

              {createError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center space-x-2 font-medium">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{createError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isCreating}
                className="w-full py-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-indigo-600/30 transition-all disabled:opacity-50 flex items-center justify-center space-x-2 mt-2"
              >
                {isCreating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Generando Cobro en Libro Mayor...</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 text-white fill-current" />
                    <span>Emitir PaymentIntent de Prueba</span>
                  </>
                )}
              </button>
            </form>
          </div>

          <div className="pt-4 border-t border-border/60 text-[11px] text-slate-500 font-medium">
            * Cada solicitud emite un identificador y un secreto criptográfico aleatorio único (<code>pi_secret_...</code>).
          </div>
        </div>

        {/* COLUMNA DERECHA: RESULTADO DE CREACIÓN Y BOTÓN DE APERTURA EN CHECKOUT */}
        <div className="p-8 rounded-3xl bg-surface border border-border/80 shadow-2xl space-y-6 flex flex-col justify-between">
          <div className="space-y-5">
            <div className="flex items-center justify-between border-b border-border/60 pb-4">
              <div className="flex items-center space-x-3">
                <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <ExternalLink className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-white tracking-tight">Lanzar en Checkout Público</h3>
              </div>
              <span className="text-xs font-mono font-semibold text-slate-400">
                Fase F2 / Standalone
              </span>
            </div>

            {/* Clave Pública Actual del Comercio */}
            <div className="p-4 rounded-2xl bg-card border border-border/80 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400 font-mono">
                <span>PublishableKey (Comercio Actual):</span>
                <span className="text-emerald-400 font-bold">{merchantInfo?.name || 'Cargando...'}</span>
              </div>
              <div className="flex items-center justify-between bg-slate-950 px-3 py-2 rounded-xl border border-border/60">
                <span className="font-mono text-xs text-emerald-300 truncate max-w-[280px]">
                  {merchantInfo?.publishableKey || '••••••••••••••••••••••••••••••••••••••••••••'}
                </span>
                {merchantInfo?.publishableKey && (
                  <button
                    onClick={() => copyToClipboard(merchantInfo.publishableKey, 'pk')}
                    className="p-1.5 rounded-lg bg-card hover:bg-card/80 text-slate-300 hover:text-white transition-colors ml-2 shrink-0"
                    title="Copiar Clave Pública"
                  >
                    {copiedField === 'pk' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  </button>
                )}
              </div>
            </div>

            {!createdIntent ? (
              <div className="py-16 text-center text-slate-500 border-2 border-dashed border-border/60 rounded-2xl p-6 space-y-3">
                <Key className="w-10 h-10 mx-auto text-slate-600 opacity-50" />
                <div>
                  <p className="text-sm font-bold text-slate-400">Esperando Emisión de PaymentIntent</p>
                  <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                    Complete el formulario de la izquierda y haga clic en "Emitir" para obtener los parámetros encriptados y abrir la experiencia de pago en vivo.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-4 animate-scaleUp">
                <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center space-x-2 font-bold">
                  <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-400" />
                  <span>¡PaymentIntent emitido exitosamente por el servidor!</span>
                </div>

                <div className="space-y-3 font-mono text-xs">
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-400 uppercase font-semibold">Intent ID (pi):</label>
                    <div className="flex items-center justify-between bg-slate-950 px-3.5 py-2.5 rounded-xl border border-border">
                      <span className="text-white font-bold truncate">{createdIntent.id}</span>
                      <button
                        onClick={() => copyToClipboard(createdIntent.id, 'pi')}
                        className="p-1.5 rounded-lg bg-card hover:bg-card/80 text-slate-300 hover:text-white transition-colors ml-2 shrink-0"
                      >
                        {copiedField === 'pi' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] text-amber-400 uppercase font-semibold flex items-center space-x-1.5">
                      <Lock className="w-3.5 h-3.5" />
                      <span>Client Secret (cs) - Entregado SOLO ESTA VEZ:</span>
                    </label>
                    <div className="flex items-center justify-between bg-amber-950/20 px-3.5 py-2.5 rounded-xl border border-amber-500/30">
                      <span className="text-amber-300 font-mono select-all truncate">{createdIntent.client_secret}</span>
                      <button
                        onClick={() => copyToClipboard(createdIntent.client_secret, 'cs')}
                        className="p-1.5 rounded-lg bg-card hover:bg-card/80 text-slate-300 hover:text-white transition-colors ml-2 shrink-0"
                      >
                        {copiedField === 'cs' ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5 pt-2">
                  <label className="text-xs font-semibold text-slate-300 font-mono uppercase flex justify-between">
                    <span>Base URL de Checkout Público (Puerto F2):</span>
                  </label>
                  <input
                    type="text"
                    value={checkoutBaseUrl}
                    onChange={(e) => setCheckoutBaseUrl(e.target.value)}
                    className="w-full px-4 py-2 rounded-xl bg-card border border-border text-slate-300 font-mono text-xs focus:outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>

                <button
                  onClick={openInCheckout}
                  disabled={!merchantInfo || !createdIntent}
                  className="w-full py-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white font-extrabold text-sm uppercase tracking-wider shadow-xl shadow-emerald-500/25 transition-all hover:scale-[1.02] active:scale-[0.98] flex items-center justify-center space-x-3 disabled:opacity-40"
                >
                  <span>Abrir en Checkout Público</span>
                  <ArrowRight className="w-5 h-5 stroke-[2.5]" />
                </button>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-border/60 text-[11px] text-slate-500 font-medium leading-relaxed">
            * <strong>Seguridad contra Fugas de Datos:</strong> El botón abrirá una nueva ventana traspasando únicamente <code>pk</code> y <code>pi</code> en la URL. Para evitar rastros del secreto en logs de servidores web, proxies o cabeceras <code>Referer</code>, el <code>client_secret</code> <strong>nunca viaja por query params</strong>; cópielo con el botón de arriba y péguelo manualmente en el campo del Checkout Público.
          </div>
        </div>
      </div>
    </div>
  );
};

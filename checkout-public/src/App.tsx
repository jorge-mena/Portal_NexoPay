import React, { useState, useEffect } from 'react';
import { CreditCardForm } from './components/CreditCardForm';
import { CheckoutStatus } from './components/CheckoutStatus';
import { tokenizeCard, confirmPaymentIntent } from './services/api';
import { ShieldCheck, ShoppingBag, Lock, Sliders, ArrowRight, Zap, Info } from 'lucide-react';

export const App: React.FC = () => {
  // Configuración de contexto recibida en runtime (URL o Inputs de entrada externa)
  const [publishableKey, setPublishableKey] = useState<string>('pk_live_demo_merchant');
  const [paymentIntentId, setPaymentIntentId] = useState<string>('');
  const [clientSecret, setClientSecret] = useState<string>('');
  const [amount] = useState<number>(150);
  const [currency] = useState<string>('USD');

  // Estados del flujo de pago
  const [step, setStep] = useState<'setup' | 'checkout' | 'status'>('checkout');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  // Parsear parámetros de URL si existen (ej. ?pk=pk_live_...&pi=uuid&cs=pi_secret_...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlPk = params.get('pk') || params.get('publishableKey');
    const urlPi = params.get('pi') || params.get('intentId');
    const urlCs = params.get('cs') || params.get('client_secret');

    if (urlPk) setPublishableKey(urlPk);
    if (urlPi) setPaymentIntentId(urlPi);
    if (urlCs) setClientSecret(urlCs);

    if (urlPi && urlCs) {
      setStep('checkout');
    } else if (urlPi && !urlCs) {
      // Directiva de seguridad: como el client_secret fue excluido deliberadamente de la URL para prevenir fugas en logs web, abrimos automáticamente el panel de ingreso manual
      setStep('setup');
    }

    if (urlPk || urlPi || urlCs) {
      // LIMPIEZA DE SEGURIDAD EN EL CHECKOUT PÚBLICO:
      // Inmediatamente tras leer y almacenar pk, pi y cs en memoria/state de React,
      // se eliminan de la barra de direcciones y del historial del navegador.
      // Esto minimiza la exposición visual del client_secret y previene que quede persistido
      // en el historial de navegación o bitácoras del sistema.
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  /**
   * Ejecuta el flujo completo: Tokenizar en Vault -> Confirmar PaymentIntent con Client Secret
   */
  const handleCardSubmit = async (cardData: {
    number: string;
    expMonth: number;
    expYear: number;
    cvv: string;
    holderName: string;
  }) => {
    setIsLoading(true);
    setGlobalError(null);

    try {
      if (!publishableKey) {
        throw new Error('Se requiere una Publishable Key válida (pk_live_...) para tokenizar.');
      }
      if (!paymentIntentId || !clientSecret) {
        throw new Error('No se ha especificado una orden de pago activa (PaymentIntent ID / Client Secret).');
      }

      // 1. Tokenización aislada en el Vault usando la Publishable Key
      const tokenResult = await tokenizeCard({
        publishableKey,
        number: cardData.number,
        expMonth: cardData.expMonth,
        expYear: cardData.expYear,
        cvv: cardData.cvv,
        holderName: cardData.holderName,
      });

      // 2. Confirmación del cobro enviando el token (tok_...) y el client_secret efímero por cabecera
      await confirmPaymentIntent(paymentIntentId, clientSecret, tokenResult.token);

      // 3. Cambiar a pantalla de resultado y polling
      setStep('status');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Fallo durante el procesamiento del pago');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-slate-100 flex flex-col justify-between selection:bg-indigo-500 selection:text-white">
      {/* Header Superior Minimalista */}
      <header className="border-b border-border/60 bg-surface/40 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-5xl mx-auto px-4 py-3.5 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center text-white shadow-lg shadow-indigo-500/30">
              <Zap className="w-4 h-4" />
            </div>
            <div>
              <span className="font-bold text-sm text-white tracking-tight">NexoPay</span>
              <span className="text-[10px] ml-2 px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-400 font-semibold border border-indigo-500/30">
                CHECKOUT PÚBLICO
              </span>
            </div>
          </div>

          <div className="flex items-center space-x-3 text-xs">
            <button
              onClick={() => setStep(step === 'setup' ? 'checkout' : 'setup')}
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-card hover:bg-card/80 border border-border text-slate-300 transition-colors"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Entrada de Parámetros</span>
            </button>

            <div className="hidden sm:flex items-center space-x-1 text-emerald-400 font-medium bg-emerald-500/10 px-2.5 py-1 rounded-lg border border-emerald-500/20">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Conexión Segura SSL 256-bit</span>
            </div>
          </div>
        </div>
      </header>

      {/* Entrada de Parámetros Externos para Pruebas en Vivo */}
      {step === 'setup' && (
        <div className="bg-surface border-b border-border/80 p-4">
          <div className="max-w-2xl mx-auto space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center space-x-1.5">
                <Sliders className="w-4 h-4 text-indigo-400" />
                <span>Parámetros de Entrada para Checkout Web</span>
              </h4>
            </div>

            <div className="p-3 rounded-xl bg-card/60 border border-border/50 text-xs text-slate-400 flex items-start space-x-2">
              <Info className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
              <p>
                Los valores de <code>PaymentIntent ID</code> y <code>Client Secret</code> deben ser generados previamente por el servidor del comercio (vía <code>POST /payment_intents</code> con su Secret Key privada).
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Publishable Key (pk_...)</label>
                <input
                  type="text"
                  value={publishableKey}
                  onChange={(e) => setPublishableKey(e.target.value)}
                  placeholder="pk_live_..."
                  className="w-full px-3 py-1.5 rounded-lg bg-card border border-border text-white font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">PaymentIntent ID</label>
                <input
                  type="text"
                  value={paymentIntentId}
                  onChange={(e) => setPaymentIntentId(e.target.value)}
                  placeholder="UUID del intent"
                  className="w-full px-3 py-1.5 rounded-lg bg-card border border-border text-white font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-amber-400 font-bold mb-1 flex items-center justify-between">
                  <span>Client Secret (Pegado Manual)</span>
                  <span className="text-[10px] font-normal text-amber-300/80">🔒 Excluido de URL por seguridad</span>
                </label>
                <input
                  type="password"
                  value={clientSecret}
                  onChange={(e) => setClientSecret(e.target.value)}
                  placeholder="pi_secret_... (péguelo aquí)"
                  className="w-full px-3 py-1.5 rounded-lg bg-amber-950/20 border border-amber-500/40 text-amber-200 font-mono text-xs focus:outline-none focus:border-amber-400 transition-colors"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                onClick={() => setStep('checkout')}
                className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs flex items-center space-x-1"
              >
                <span>Ir al Formulario de Pago</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Contenido Principal de Checkout */}
      <main className="max-w-4xl mx-auto w-full px-4 py-8 flex-1 grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
        {/* Resumen de la Compra / Comercio Anfitrión */}
        <div className="md:col-span-5 space-y-6">
          <div className="p-6 rounded-2xl bg-surface border border-border shadow-xl space-y-4">
            <div className="flex items-center space-x-3 pb-4 border-b border-border/60">
              <div className="w-12 h-12 rounded-xl bg-card border border-border flex items-center justify-center text-indigo-400">
                <ShoppingBag className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white">Comercio Anfitrión</h2>
                <p className="text-xs text-slate-400">Orden de Pago Web</p>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex justify-between items-center text-slate-300">
                <span>1x Orden de Pago #ORD-849204</span>
                <span className="font-semibold text-white">${amount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between items-center text-slate-400 text-[11px]">
                <span>Impuestos incluidos (0%)</span>
                <span>$0.00</span>
              </div>
              <div className="pt-3 border-t border-border/60 flex justify-between items-center text-sm font-bold">
                <span className="text-white">Total a Pagar</span>
                <span className="text-emerald-400 text-base">${amount.toFixed(2)} {currency}</span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-card/60 border border-border/50 text-[11px] text-slate-400 space-y-1">
              <div className="flex items-center space-x-1 text-slate-300 font-medium">
                <Lock className="w-3 h-3 text-indigo-400" />
                <span>Pago Procesado Seguro</span>
              </div>
              <p className="text-[10px] text-slate-400">
                Sus credenciales de tarjeta están tokenizadas en el Vault directamente.
              </p>
            </div>
          </div>
        </div>

        {/* Formulario de Pago o Pantalla de Resultado */}
        <div className="md:col-span-7">
          {globalError && (
            <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-medium">
              {globalError}
            </div>
          )}

          {step === 'checkout' && (
            <CreditCardForm
              onSubmit={handleCardSubmit}
              isLoading={isLoading}
              amount={amount}
              currency={currency}
            />
          )}

          {step === 'status' && (
            <CheckoutStatus
              paymentIntentId={paymentIntentId}
              clientSecret={clientSecret}
              onReset={() => {
                setStep('checkout');
                setGlobalError(null);
              }}
            />
          )}
        </div>
      </main>

      {/* Footer Minimalista */}
      <footer className="border-t border-border/40 py-4 text-center text-xs text-slate-500">
        <p>Powered by <strong className="text-slate-400">NexoPay Gateway Core</strong> • PCI-DSS SAQ A Compliant</p>
      </footer>
    </div>
  );
};

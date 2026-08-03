import React, { useEffect, useState, useRef } from 'react';
import { CheckCircle2, XCircle, RefreshCw, Loader2, ShieldCheck, ArrowLeft, Copy, Check } from 'lucide-react';
import { getPaymentIntentStatus, PaymentIntentPublicStatus } from '../services/api';

interface CheckoutStatusProps {
  paymentIntentId: string;
  clientSecret: string;
  onReset: () => void;
}

export const CheckoutStatus: React.FC<CheckoutStatusProps> = ({
  paymentIntentId,
  clientSecret,
  onReset,
}) => {
  const [intentStatus, setIntentStatus] = useState<PaymentIntentPublicStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pollCount, setPollCount] = useState(0);
  const [copied, setCopied] = useState(false);

  const timeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    let isMounted = true;

    const checkStatus = async () => {
      try {
        const data = await getPaymentIntentStatus(paymentIntentId, clientSecret);
        if (!isMounted) return;

        setIntentStatus(data);
        setError(null);

        // Si la transacción sigue en estado de procesamiento asíncrono en Kafka, reprogramar polling con backoff
        if (data.status === 'processing' || data.status === 'requires_confirmation') {
          setPollCount((prev) => {
            const nextCount = prev + 1;
            // Intervalo creciente: 2s durante las primeras 3 consultas, luego 5s
            const delay = nextCount <= 3 ? 2000 : 5000;
            timeoutRef.current = setTimeout(checkStatus, delay);
            return nextCount;
          });
        }
      } catch (err) {
        if (!isMounted) return;
        setError(err instanceof Error ? err.message : 'Fallo al consultar estado');
      }
    };

    checkStatus();

    return () => {
      isMounted = false;
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [paymentIntentId, clientSecret]);

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const getFailureDescription = (reason?: string | null) => {
    if (!reason) return 'La transacción fue declinada por el banco emisor.';
    if (reason.includes('INSUFFICIENT_FUNDS') || reason.includes('0002')) {
      return 'Fondos insuficientes en la cuenta del tarjetahabiente.';
    }
    if (reason.includes('EXPIRED_CARD') || reason.includes('0069')) {
      return 'La tarjeta se encuentra vencida. Por favor verifique la fecha de caducidad.';
    }
    if (reason.includes('GENERIC_DECLINE') || reason.includes('0051')) {
      return 'Transacción rechazada por políticas de seguridad del emisor.';
    }
    return reason;
  };

  const isTerminal = intentStatus && ['succeeded', 'failed', 'canceled'].includes(intentStatus.status);

  return (
    <div className="w-full max-w-md mx-auto p-6 rounded-2xl bg-surface border border-border shadow-2xl space-y-6">
      {/* Estado: Procesando (Polling activo) */}
      {!isTerminal && !error && (
        <div className="text-center py-8 space-y-4">
          <div className="relative w-16 h-16 mx-auto flex items-center justify-center">
            <div className="absolute inset-0 rounded-full border-4 border-indigo-500/20 animate-ping"></div>
            <div className="w-16 h-16 rounded-full bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Loader2 className="w-8 h-8 animate-spin" />
            </div>
          </div>
          <div>
            <h3 className="text-xl font-bold text-white tracking-tight">Procesando Pago</h3>
            <p className="text-xs text-slate-400 mt-1">
              Verificando transacción con el emisor vía Kafka/Outbox... (intento #{pollCount + 1})
            </p>
          </div>
          <div className="p-3 rounded-xl bg-card/60 border border-border/50 text-[11px] text-slate-400 font-mono">
            ID: {paymentIntentId}
          </div>
        </div>
      )}

      {/* Estado: Éxito (SUCCEEDED) */}
      {intentStatus?.status === 'succeeded' && (
        <div className="text-center py-6 space-y-5">
          <div className="w-16 h-16 mx-auto rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shadow-lg shadow-emerald-500/20">
            <CheckCircle2 className="w-10 h-10" />
          </div>
          <div>
            <h3 className="text-2xl font-bold text-white tracking-tight">¡Pago Exitoso!</h3>
            <p className="text-xs text-slate-400 mt-1">
              La transacción fue autorizada y procesada con éxito por el Vault.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-card border border-border/60 text-left space-y-3 text-xs">
            <div className="flex justify-between items-center pb-2 border-b border-border/60">
              <span className="text-slate-400">Monto Cobrado</span>
              <span className="text-sm font-bold text-emerald-400">
                ${intentStatus.amount.toFixed(2)} {intentStatus.currency}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-400">Estado</span>
              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 font-semibold uppercase text-[10px]">
                SUCCEEDED
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-slate-400">Comprobante ID</span>
              <button
                onClick={() => copyToClipboard(intentStatus.id)}
                className="flex items-center space-x-1 font-mono text-slate-300 hover:text-white transition-colors"
              >
                <span>{intentStatus.id.slice(0, 13)}...</span>
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              </button>
            </div>
          </div>

          <button
            onClick={onReset}
            className="w-full py-2.5 px-4 rounded-xl bg-card hover:bg-card/80 border border-border text-slate-200 font-medium text-xs transition-colors flex items-center justify-center space-x-2"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Realizar otro pago de prueba</span>
          </button>
        </div>
      )}

      {/* Estado: Rechazado (FAILED / CANCELED) */}
      {(intentStatus?.status === 'failed' || intentStatus?.status === 'canceled') && (
        <div className="text-center py-6 space-y-5">
          <div className="w-16 h-16 mx-auto rounded-full bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400 shadow-lg shadow-rose-500/20">
            <XCircle className="w-10 h-10" />
          </div>
          <div>
            <h3 className="text-2xl font-bold text-white tracking-tight">Pago Rechazado</h3>
            <p className="text-xs text-rose-400 mt-1 font-medium">
              {getFailureDescription(intentStatus.failureReason)}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-card border border-border/60 text-left space-y-2 text-xs">
            <div className="flex justify-between items-center">
              <span className="text-slate-400">Motivo del rechazo:</span>
              <span className="font-mono text-rose-400 font-semibold">{intentStatus.failureReason || 'DECLINED'}</span>
            </div>
            <div className="flex justify-between items-center pt-2 border-t border-border/60">
              <span className="text-slate-400">Intent ID</span>
              <span className="font-mono text-slate-400 text-[11px]">{intentStatus.id}</span>
            </div>
          </div>

          <button
            onClick={onReset}
            className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs transition-all shadow-lg shadow-indigo-600/25 flex items-center justify-center space-x-2"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Intentar con otra tarjeta</span>
          </button>
        </div>
      )}

      {/* Error de Red o de Autorización (404) */}
      {error && (
        <div className="text-center py-6 space-y-4">
          <div className="w-12 h-12 mx-auto rounded-full bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <XCircle className="w-6 h-6" />
          </div>
          <div>
            <h4 className="text-base font-bold text-white">Error de Consulta</h4>
            <p className="text-xs text-slate-400 mt-1">{error}</p>
          </div>
          <button
            onClick={onReset}
            className="py-2 px-4 rounded-xl bg-card hover:bg-card/80 border border-border text-slate-300 text-xs font-medium"
          >
            Volver al formulario
          </button>
        </div>
      )}

      <div className="flex items-center justify-center space-x-1.5 text-[10px] text-slate-500 pt-2 border-t border-border/40">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
        <span>NexoPay Core Vault • Cifrado AES-256 GCM</span>
      </div>
    </div>
  );
};

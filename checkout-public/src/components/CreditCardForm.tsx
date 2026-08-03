import React, { useState } from 'react';
import { CreditCard, Lock, ShieldCheck, AlertCircle, Info, Sparkles } from 'lucide-react';
import {
  validateLuhn,
  detectCardBrand,
  formatCardNumber,
  formatExpiryDate,
  CardBrand,
} from '../utils/luhn';
import { TEST_CARDS, TestCard } from '../utils/testCards';

/**
 * 🔒 NOTA ARQUITECTÓNICA DE SEGURIDAD (PCI-DSS SAQ A / Stripe.js):
 * En una integración real de producción con Stripe, este formulario de entrada de tarjeta NO se renderiza
 * directamente sobre el DOM principal del sitio del comercio. En su lugar, cada campo sensible (o el contenedor completo)
 * corre dentro de un `iframe` aislado (Stripe Elements / Secure iFrame) servido directamente desde los servidores
 * con certificación PCI-DSS Nivel 1 de la pasarela.
 * 
 * Esto garantiza que ningún script de JavaScript del comercio anfitrión ni extensión maliciosa del navegador
 * pueda inspeccionar el DOM, escuchar eventos keypress o interceptar el número de tarjeta (PAN) ni el CVV.
 * En esta demo educativa, los datos viajan directamente al endpoint seguro POST /vault/tokens autenticado por Publishable Key.
 */

interface CreditCardFormProps {
  onSubmit: (cardData: {
    number: string;
    expMonth: number;
    expYear: number;
    cvv: string;
    holderName: string;
  }) => void;
  isLoading: boolean;
  amount?: number;
  currency?: string;
}

export const CreditCardForm: React.FC<CreditCardFormProps> = ({
  onSubmit,
  isLoading,
  amount = 150,
  currency = 'USD',
}) => {
  const [holderName, setHolderName] = useState('Juan Pérez');
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvv, setCvv] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const brand: CardBrand = detectCardBrand(cardNumber);
  const isValidLuhn = cardNumber.replace(/\D/g, '').length >= 13 ? validateLuhn(cardNumber) : null;

  const handleCardNumberChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMessage(null);
    setCardNumber(formatCardNumber(e.target.value));
  };

  const handleExpiryChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMessage(null);
    setExpiry(formatExpiryDate(e.target.value));
  };

  const handleCvvChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMessage(null);
    const val = e.target.value.replace(/\D/g, '').slice(0, 4);
    setCvv(val);
  };

  const handleSelectTestCard = (testCard: TestCard) => {
    setCardNumber(testCard.number);
    setExpiry(testCard.exp);
    setCvv(testCard.cvv);
    setErrorMessage(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanNumber = cardNumber.replace(/\D/g, '');
    if (!cleanNumber || cleanNumber.length < 13) {
      setErrorMessage('Por favor ingrese un número de tarjeta válido.');
      return;
    }

    if (!validateLuhn(cleanNumber)) {
      setErrorMessage('Número de tarjeta inválido (fallo de verificación de algoritmo de Luhn).');
      return;
    }

    const expiryParts = expiry.split('/');
    if (expiryParts.length !== 2 || expiryParts[0].length !== 2 || expiryParts[1].length !== 2) {
      setErrorMessage('Fecha de vencimiento inválida. Formato requerido: MM/YY');
      return;
    }

    const expMonth = parseInt(expiryParts[0], 10);
    let expYear = parseInt(expiryParts[1], 10);
    if (expYear < 100) expYear += 2000;

    if (!cvv || cvv.length < 3) {
      setErrorMessage('Por favor ingrese un código de seguridad (CVV) válido de 3 o 4 dígitos.');
      return;
    }

    if (!holderName.trim()) {
      setErrorMessage('Ingrese el nombre del titular impreso en la tarjeta.');
      return;
    }

    onSubmit({
      number: cleanNumber,
      expMonth,
      expYear,
      cvv,
      holderName: holderName.trim(),
    });
  };

  const getBrandBadge = () => {
    switch (brand) {
      case 'visa':
        return <span className="px-2.5 py-1 text-xs font-extrabold tracking-wider uppercase rounded bg-blue-600/30 text-blue-400 border border-blue-500/40">VISA</span>;
      case 'mastercard':
        return <span className="px-2.5 py-1 text-xs font-extrabold tracking-wider uppercase rounded bg-rose-600/30 text-rose-400 border border-rose-500/40">MASTERCARD</span>;
      case 'amex':
        return <span className="px-2.5 py-1 text-xs font-extrabold tracking-wider uppercase rounded bg-emerald-600/30 text-emerald-400 border border-emerald-500/40">AMEX</span>;
      case 'discover':
        return <span className="px-2.5 py-1 text-xs font-extrabold tracking-wider uppercase rounded bg-amber-600/30 text-amber-400 border border-amber-500/40">DISCOVER</span>;
      default:
        return <CreditCard className="w-5 h-5 text-slate-400" />;
    }
  };

  const getCardMetallicClass = () => {
    switch (brand) {
      case 'visa': return 'card-metallic-visa';
      case 'mastercard': return 'card-metallic-mastercard';
      case 'amex': return 'card-metallic-amex';
      case 'discover': return 'card-metallic-discover';
      default: return 'card-metallic-default';
    }
  };

  return (
    <div className="w-full max-w-md mx-auto space-y-6">
      {/* Tarjeta Visual dinámicamente animada */}
      <div className={`p-6 rounded-2xl border border-white/10 shadow-2xl text-white relative overflow-hidden transition-all duration-500 ${getCardMetallicClass()}`}>
        <div className="absolute top-0 right-0 w-40 h-40 bg-white/5 rounded-full blur-2xl pointer-events-none"></div>
        <div className="flex justify-between items-start mb-8">
          <div className="flex items-center space-x-2">
            <div className="w-10 h-7 rounded bg-amber-400/80 border border-amber-300/50 shadow-inner flex items-center justify-center">
              <div className="w-6 h-4 border-t border-b border-amber-600/40"></div>
            </div>
            <span className="text-xs font-semibold text-white/70 tracking-widest uppercase">NexoPay Card</span>
          </div>
          {getBrandBadge()}
        </div>

        <div className="space-y-4">
          <div>
            <p className="text-[10px] uppercase tracking-widest text-white/60 font-semibold mb-1">Número de Tarjeta</p>
            <p className="text-xl font-mono tracking-widest font-semibold text-white">
              {cardNumber || '•••• •••• •••• ••••'}
            </p>
          </div>

          <div className="flex justify-between items-end pt-2">
            <div>
              <p className="text-[10px] uppercase tracking-widest text-white/60 font-semibold">Titular</p>
              <p className="text-sm font-medium uppercase tracking-wider text-white/90">
                {holderName || 'NOMBRE Y APELLIDO'}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-widest text-white/60 font-semibold">Vence</p>
              <p className="text-sm font-mono font-medium text-white/90">
                {expiry || 'MM/YY'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Selector de Tarjetas de Prueba para Desarrolladores */}
      <div className="p-4 rounded-xl bg-surface/80 border border-border/80 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2 text-indigo-400 font-medium text-xs">
            <Sparkles className="w-4 h-4" />
            <span>Tarjetas de Prueba (Triggers del Vault)</span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {TEST_CARDS.map((testCard) => (
            <button
              key={testCard.number}
              type="button"
              onClick={() => handleSelectTestCard(testCard)}
              className="px-3 py-2 text-left rounded-lg bg-card/60 hover:bg-card border border-border/50 transition-all text-xs space-y-0.5 group"
            >
              <p className="font-semibold text-slate-200 group-hover:text-indigo-300">{testCard.label}</p>
              <p className="text-[10px] text-slate-400 truncate">{testCard.description}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Formulario de Pago */}
      <form onSubmit={handleSubmit} className="p-6 rounded-2xl bg-surface border border-border shadow-xl space-y-5">
        <div className="flex items-center justify-between border-b border-border/60 pb-4">
          <div>
            <h3 className="text-lg font-bold text-white tracking-tight">Detalles de la Tarjeta</h3>
            <p className="text-xs text-slate-400">Tokenización directa sin exposición al comercio</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-400">Monto total</p>
            <p className="text-lg font-bold text-emerald-400">
              ${amount.toFixed(2)} <span className="text-xs text-slate-400 font-normal">{currency}</span>
            </p>
          </div>
        </div>

        {errorMessage && (
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-start space-x-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="space-y-4">
          {/* Nombre del Titular */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Nombre en la Tarjeta
            </label>
            <input
              type="text"
              value={holderName}
              onChange={(e) => setHolderName(e.target.value)}
              placeholder="Juan Pérez"
              className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-white text-sm focus:outline-none focus:border-indigo-500 transition-colors"
              required
            />
          </div>

          {/* Número de Tarjeta */}
          <div>
            <div className="flex justify-between items-center mb-1.5">
              <label className="block text-xs font-medium text-slate-300">
                Número de Tarjeta
              </label>
              {isValidLuhn === false && (
                <span className="text-[10px] font-semibold text-rose-400">Luhn Inválido</span>
              )}
              {isValidLuhn === true && (
                <span className="text-[10px] font-semibold text-emerald-400 flex items-center space-x-1">
                  <ShieldCheck className="w-3 h-3 inline" />
                  <span>Luhn Válido</span>
                </span>
              )}
            </div>
            <div className="relative">
              <input
                type="text"
                value={cardNumber}
                onChange={handleCardNumberChange}
                placeholder="4242 4242 4242 4242"
                maxLength={23}
                className="w-full pl-3.5 pr-12 py-2.5 rounded-xl bg-card border border-border text-white font-mono text-sm focus:outline-none focus:border-indigo-500 transition-colors"
                required
              />
              <div className="absolute right-3 top-1/2 -translate-y-1/2">
                {getBrandBadge()}
              </div>
            </div>
          </div>

          {/* Vencimiento y CVV */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Vencimiento
              </label>
              <input
                type="text"
                value={expiry}
                onChange={handleExpiryChange}
                placeholder="MM/YY"
                maxLength={5}
                className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-white font-mono text-sm text-center focus:outline-none focus:border-indigo-500 transition-colors"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                CVV / CVC
              </label>
              <input
                type="password"
                value={cvv}
                onChange={handleCvvChange}
                placeholder="123"
                maxLength={4}
                className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-white font-mono text-sm text-center focus:outline-none focus:border-indigo-500 transition-colors"
                required
              />
            </div>
          </div>
        </div>

        {/* Documentación PCI-DSS visible */}
        <div className="p-3 rounded-xl bg-card/40 border border-border/40 text-[11px] text-slate-400 space-y-1">
          <div className="flex items-center space-x-1.5 font-medium text-slate-300">
            <Info className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
            <span>Aislamiento PCI-DSS SAQ A</span>
          </div>
          <p className="leading-relaxed">
            En un Stripe real, este formulario corre dentro de un <code>iframe</code> aislado. El número de tarjeta nunca toca el servidor del comercio.
          </p>
        </div>

        {/* Botón de Envío */}
        <button
          type="submit"
          disabled={isLoading}
          className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-sm transition-all shadow-lg shadow-indigo-600/25 flex items-center justify-center space-x-2 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isLoading ? (
            <>
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
              <span>Tokenizando tarjeta en el Vault...</span>
            </>
          ) : (
            <>
              <Lock className="w-4 h-4" />
              <span>Pagar ${amount.toFixed(2)} {currency}</span>
            </>
          )}
        </button>
      </form>
    </div>
  );
};

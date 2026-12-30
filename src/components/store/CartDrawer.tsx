import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Minus,
  Plus,
  Trash2,
  ShoppingBag,
  ShieldCheck,
  MessageCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { CHURCH_INFO } from '../../data/churchData';
import { DELIVERY_OPTIONS, formatCOP } from '../../data/storeData';

interface ConfirmedOrder {
  orderCode: string;
  customerName: string;
  totalCOP: number;
  itemCount: number;
  deliveryLabel: string;
  whatsappUrl: string;
}

export const CartDrawer: React.FC = () => {
  const { lang, t } = useLanguage();
  const { user, sessionToken, refreshAccount } = useAuth();
  const {
    items,
    totalItems,
    subtotalCOP,
    shippingCostCOP,
    totalCOP,
    deliveryMethod,
    setDeliveryMethod,
    isDrawerOpen,
    closeDrawer,
    removeItem,
    updateQuantity,
    clearCart,
    getStockItem,
    getMaxQtyForProduct,
    refreshInventory,
  } = useCart();

  const [step, setStep] = useState<'cart' | 'checkout' | 'confirmed'>('cart');
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [shippingCity, setShippingCity] = useState('Bogotá');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<ConfirmedOrder | null>(null);
  const [rowLimitMessages, setRowLimitMessages] = useState<Record<string, string>>({});

  const activeDelivery = useMemo(
    () => DELIVERY_OPTIONS.find((d) => d.id === deliveryMethod) ?? DELIVERY_OPTIONS[0],
    [deliveryMethod]
  );

  useEffect(() => {
    if (user) {
      setCustomerName((prev) => prev || user.fullName);
      setCustomerEmail((prev) => prev || user.email);
      setCustomerPhone((prev) => prev || user.phone);
    }
  }, [user]);

  useEffect(() => {
    if (!isDrawerOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDrawer();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isDrawerOpen, closeDrawer]);

  useEffect(() => {
    if (isDrawerOpen && step === 'checkout' && items.length === 0) {
      setStep('cart');
    }
  }, [isDrawerOpen, step, items.length]);

  const handleClose = () => {
    setFormError(null);
    if (step === 'confirmed') {
      setStep('cart');
      setConfirmedOrder(null);
    }
    closeDrawer();
  };

  const validateCustomer = (): boolean => {
    setFormError(null);
    if (customerName.trim().length < 2) {
      setFormError(t('Ingresa tu nombre completo.', 'Please enter your full name.'));
      return false;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail.trim())) {
      setFormError(t('Ingresa un correo electrónico válido.', 'Please enter a valid email address.'));
      return false;
    }
    const cleanPhone = customerPhone.replace(/\D/g, '');
    if (cleanPhone.length < 7) {
      setFormError(t('Ingresa un número de contacto válido.', 'Please enter a valid phone number.'));
      return false;
    }
    if (activeDelivery.requiresAddress && shippingAddress.trim().length < 5) {
      setFormError(t('Ingresa la dirección de entrega.', 'Please enter your delivery address.'));
      return false;
    }
    return true;
  };

  const buildWhatsAppOrderUrl = (orderCode: string): string => {
    const lines = [
      `Hola Iglesia En el Lugar Santísimo, quiero confirmar mi pedido en la Tienda:`,
      `Pedido: ${orderCode}`,
      ``,
      ...items.map((it) => {
        const name = lang === 'es' ? it.nameEs : it.nameEn;
        const variant = lang === 'es' ? it.variantLabelEs : it.variantLabelEn;
        return `- ${it.quantity}x ${name} (${variant}) — ${formatCOP(it.unitPriceCOP * it.quantity)}`;
      }),
      ``,
      `Subtotal: ${formatCOP(subtotalCOP)}`,
      `Entrega (${activeDelivery.labelEs}): ${shippingCostCOP === 0 ? 'Gratis' : formatCOP(shippingCostCOP)}`,
      `Total: ${formatCOP(totalCOP)} COP`,
      ``,
      `Cliente: ${customerName.trim()}`,
      `Correo: ${customerEmail.trim()}`,
      `Celular: ${customerPhone.trim()}`,
    ];
    if (activeDelivery.requiresAddress) {
      lines.push(`Dirección: ${shippingAddress.trim()} (${shippingCity.trim()})`);
    }
    return `https://wa.me/${CHURCH_INFO.phoneClean}?text=${encodeURIComponent(lines.join('\n'))}`;
  };

  const handlePayWithWompi = async () => {
    if (!validateCustomer()) return;
    if (totalCOP < 1500) {
      setFormError(t('El monto mínimo para pago en línea es $1.500 COP.', 'Minimum online payment is $1,500 COP.'));
      return;
    }

    setIsSubmitting(true);
    setFormError(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (sessionToken) {
        headers.Authorization = `Bearer ${sessionToken}`;
      }
      const res = await fetch('/api/wompi/checkout', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          amountCOP: Math.round(totalCOP),
          donorName: customerName.trim(),
          donorEmail: customerEmail.trim(),
          donorPhone: customerPhone.trim(),
          donationType: 'Tienda',
          storeOrder: {
            deliveryMethod,
            shippingAddress: activeDelivery.requiresAddress ? shippingAddress.trim() : null,
            shippingCity: activeDelivery.requiresAddress ? shippingCity.trim() : null,
            subtotalCOP: Math.round(subtotalCOP),
            shippingCOP: Math.round(shippingCostCOP),
            items: items.map((it) => ({
              name: it.nameEs,
              variant: it.variantLabelEs,
              qty: it.quantity,
              unitPriceCOP: Math.round(it.unitPriceCOP),
            })),
          },
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        configured?: boolean;
        checkoutUrl?: string;
        reference?: string;
        error?: string;
      };

      if (!res.ok) {
        setFormError(data.error || t('No fue posible iniciar el pago en línea.', 'Could not start online checkout.'));
        return;
      }

      if (!data.configured || !data.checkoutUrl) {
        setFormError(
          t(
            'El pago en línea con Wompi no está disponible en este momento. Puedes confirmar tu pedido por WhatsApp.',
            'Online checkout with Wompi is unavailable right now. You can confirm your order via WhatsApp.'
          )
        );
        return;
      }

      try {
        window.localStorage.setItem(
          'eels_last_store_order',
          JSON.stringify({
            reference: data.reference,
            totalCOP,
            delivery: activeDelivery.labelEs,
            items: items.map((it) => ({ name: it.nameEs, variant: it.variantLabelEs, qty: it.quantity })),
            customerName: customerName.trim(),
          })
        );
      } catch {
        // Ignore storage errors
      }

      window.location.assign(data.checkoutUrl);
    } catch {
      setFormError(
        t(
          'No pudimos conectar con el servidor de pagos. Intenta nuevamente o confirma por WhatsApp.',
          'Could not reach the payment server. Try again or confirm via WhatsApp.'
        )
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmWhatsApp = async () => {
    if (!validateCustomer()) return;
    setIsSubmitting(true);
    setFormError(null);
    const orderCode = `#EELS-${Math.floor(1000 + Math.random() * 9000)}`;
    const whatsappUrl = buildWhatsAppOrderUrl(orderCode);
    const snapshotItems = items.map((it) => ({
      name: it.nameEs,
      variant: it.variantLabelEs,
      qty: it.quantity,
      unitPriceCOP: Math.round(it.unitPriceCOP),
    }));
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (sessionToken) {
      headers.Authorization = `Bearer ${sessionToken}`;
    }
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          orderCode,
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim(),
          customerPhone: customerPhone.trim(),
          deliveryMethod,
          shippingAddress: activeDelivery.requiresAddress ? shippingAddress.trim() : null,
          shippingCity: activeDelivery.requiresAddress ? shippingCity.trim() : null,
          subtotalCOP: Math.round(subtotalCOP),
          shippingCOP: Math.round(shippingCostCOP),
          totalCOP: Math.round(totalCOP),
          items: snapshotItems,
        }),
      });
      if (res.status === 409) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setFormError(
          data.error ||
            t(
              'Uno o más productos no tienen suficiente inventario disponible.',
              'One or more items exceed available stock.'
            )
        );
        void refreshInventory();
        return;
      }
      if (res.ok) {
        void refreshInventory();
        if (sessionToken) {
          void refreshAccount(sessionToken);
        }
      }
    } catch {
      // Allow WhatsApp order confirmation even if offline
    } finally {
      setIsSubmitting(false);
    }

    setConfirmedOrder({
      orderCode,
      customerName: customerName.trim(),
      totalCOP,
      itemCount: totalItems,
      deliveryLabel: lang === 'es' ? activeDelivery.labelEs : activeDelivery.labelEn,
      whatsappUrl,
    });
    clearCart();
    setStep('confirmed');
  };

  if (!isDrawerOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={t('Carrito de compras', 'Shopping cart')}
      onClick={handleClose}
    >
      <aside
        className="w-full max-w-md h-full bg-white shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            {step === 'checkout' && (
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setStep('cart');
                }}
                aria-label={t('Volver al carrito', 'Back to cart')}
                className="p-1.5 -ml-1.5 rounded-md text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <h2 className="text-base sm:text-lg font-bold font-display text-slate-900 truncate">
              {step === 'cart' && (
                <>
                  {t('Tu carrito', 'Your cart')}
                  {totalItems > 0 && (
                    <span className="ml-2 text-sm font-normal text-slate-500 tabular-nums">
                      ({totalItems})
                    </span>
                  )}
                </>
              )}
              {step === 'checkout' && t('Finalizar pedido', 'Complete order')}
              {step === 'confirmed' && t('Pedido listo', 'Order ready')}
            </h2>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label={t('Cerrar carrito', 'Close cart')}
            className="w-9 h-9 rounded-lg text-slate-600 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {step === 'cart' && items.length === 0 && (
            <div className="h-full flex flex-col items-center justify-center text-center py-12 px-4">
              <div className="w-14 h-14 rounded-full bg-[#f0f6fd] text-[#306692] flex items-center justify-center mb-4">
                <ShoppingBag className="w-6 h-6" />
              </div>
              <p className="text-base font-semibold text-slate-900">
                {t('Tu carrito está vacío', 'Your cart is empty')}
              </p>
              <p className="text-sm text-slate-500 mt-1.5 max-w-xs">
                {t(
                  'Explora el libro Salvavidas, los mugs y los demás artículos disponibles.',
                  'Explore the Salvavidas book, ceramic mugs, and other available items.'
                )}
              </p>
              <button
                type="button"
                onClick={handleClose}
                className="mt-6 px-5 py-2.5 bg-[#306692] hover:bg-[#245075] text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                {t('Seguir explorando', 'Continue browsing')}
              </button>
            </div>
          )}

          {step === 'cart' && items.length > 0 && (
            <div className="space-y-6">
              <ul className="divide-y divide-slate-200">
                {items.map((item) => {
                  const name = lang === 'es' ? item.nameEs : item.nameEn;
                  const variant = lang === 'es' ? item.variantLabelEs : item.variantLabelEn;
                  return (
                    <li key={item.key} className="py-4 first:pt-0 flex gap-4">
                      <div
                        className={`w-20 h-20 rounded-lg shrink-0 overflow-hidden flex items-center justify-center ${
                          item.imageBackdropClass ?? 'bg-[#f1f4f7]'
                        } ${item.imageFit === 'contain' ? 'p-2' : ''}`}
                      >
                        <img
                          src={item.image}
                          alt={name}
                          referrerPolicy="no-referrer"
                          className={`w-full h-full ${
                            item.imageFit === 'contain' ? 'object-contain' : 'object-cover'
                          }`}
                        />
                      </div>

                      <div className="flex-1 min-w-0 flex flex-col">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 leading-snug line-clamp-2">
                              {name}
                            </p>
                            <p className="text-xs text-slate-500 mt-0.5">{variant}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeItem(item.key)}
                            aria-label={t('Eliminar producto', 'Remove item')}
                            className="p-1 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="mt-3 flex items-center justify-between gap-2">
                          <div className="flex flex-col gap-1">
                            <div className="inline-flex items-center border border-slate-200 rounded-md overflow-hidden">
                              <button
                                type="button"
                                onClick={() => {
                                  setRowLimitMessages((prev) => {
                                    if (!prev[item.key]) return prev;
                                    const next = { ...prev };
                                    delete next[item.key];
                                    return next;
                                  });
                                  updateQuantity(item.key, item.quantity - 1);
                                }}
                                aria-label={t('Disminuir cantidad', 'Decrease quantity')}
                                className="w-8 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="w-8 text-center text-xs font-semibold tabular-nums text-slate-900">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  const res = updateQuantity(item.key, item.quantity + 1);
                                  if (res.message) {
                                    setRowLimitMessages((prev) => ({
                                      ...prev,
                                      [item.key]: res.message as string,
                                    }));
                                  } else {
                                    setRowLimitMessages((prev) => {
                                      if (!prev[item.key]) return prev;
                                      const next = { ...prev };
                                      delete next[item.key];
                                      return next;
                                    });
                                  }
                                }}
                                aria-label={t('Aumentar cantidad', 'Increase quantity')}
                                className="w-8 h-8 flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            {getStockItem(item.productId) && (
                              <span className="text-[10px] text-slate-500">
                                {t('Máx. disp.:', 'Max avail.:')} {getMaxQtyForProduct(item.productId)}
                              </span>
                            )}
                          </div>

                          <span className="text-sm font-semibold text-slate-900 tabular-nums">
                            {formatCOP(item.unitPriceCOP * item.quantity)}
                          </span>
                        </div>
                        {rowLimitMessages[item.key] && (
                          <p
                            role="alert"
                            className="mt-2 px-2.5 py-1.5 rounded-md bg-amber-50 border border-amber-200 text-[11px] font-medium text-amber-900"
                          >
                            {rowLimitMessages[item.key]}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>

              {/* Delivery selector */}
              <div className="pt-4 border-t border-slate-200 space-y-2.5">
                <p className="text-xs font-semibold text-slate-700">
                  {t('Método de entrega', 'Delivery method')}
                </p>
                <div className="space-y-2">
                  {DELIVERY_OPTIONS.map((opt) => {
                    const selected = opt.id === deliveryMethod;
                    return (
                      <label
                        key={opt.id}
                        className={`flex items-start justify-between gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                          selected
                            ? 'border-[#306692] bg-[#f0f6fd]'
                            : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <input
                            type="radio"
                            name="store-delivery"
                            checked={selected}
                            onChange={() => setDeliveryMethod(opt.id)}
                            className="mt-1 accent-[#306692]"
                          />
                          <div className="min-w-0">
                            <span className="text-sm font-medium text-slate-900 block">
                              {lang === 'es' ? opt.labelEs : opt.labelEn}
                            </span>
                            <span className="text-xs text-slate-500 block">
                              {lang === 'es' ? opt.detailEs : opt.detailEn}
                            </span>
                          </div>
                        </div>
                        <span className="text-xs font-semibold text-slate-800 tabular-nums whitespace-nowrap shrink-0 mt-0.5">
                          {opt.costCOP === 0 ? t('Gratis', 'Free') : formatCOP(opt.costCOP)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {step === 'checkout' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                {t(
                  'Completa tus datos para coordinar la entrega y finalizar tu compra en línea con Wompi o por WhatsApp.',
                  'Fill in your details to arrange delivery and finish your purchase online with Wompi or via WhatsApp.'
                )}
              </p>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('Nombre completo', 'Full name')}
                  </label>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder={t('Ej. Laura Gómez', 'e.g. Laura Gómez')}
                    className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#306692]/30 focus:border-[#306692]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('Correo electrónico', 'Email')}
                  </label>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="correo@ejemplo.com"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#306692]/30 focus:border-[#306692]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('Celular / WhatsApp', 'Phone / WhatsApp')}
                  </label>
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="300 123 4567"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#306692]/30 focus:border-[#306692]"
                  />
                </div>

                {activeDelivery.requiresAddress && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {t('Dirección de entrega', 'Delivery address')}
                      </label>
                      <input
                        type="text"
                        value={shippingAddress}
                        onChange={(e) => setShippingAddress(e.target.value)}
                        placeholder={t('Calle, número, apto / conjunto', 'Street, apt / building')}
                        className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#306692]/30 focus:border-[#306692]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {t('Ciudad', 'City')}
                      </label>
                      <input
                        type="text"
                        value={shippingCity}
                        onChange={(e) => setShippingCity(e.target.value)}
                        placeholder="Bogotá"
                        className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#306692]/30 focus:border-[#306692]"
                      />
                    </div>
                  </>
                )}
              </div>

              {formError && (
                <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                  {formError}
                </p>
              )}

              <div className="pt-3 border-t border-slate-200 space-y-1.5 text-xs text-slate-600">
                <p className="font-semibold text-slate-800">
                  {t('Resumen', 'Summary')} · {totalItems}{' '}
                  {totalItems === 1 ? t('artículo', 'item') : t('artículos', 'items')}
                </p>
                {items.map((it) => (
                  <div key={it.key} className="flex justify-between gap-2">
                    <span className="truncate">
                      {it.quantity}× {lang === 'es' ? it.nameEs : it.nameEn}
                    </span>
                    <span className="tabular-nums shrink-0">
                      {formatCOP(it.unitPriceCOP * it.quantity)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 'confirmed' && confirmedOrder && (
            <div className="h-full flex flex-col items-center justify-center text-center py-8 px-2 space-y-4">
              <CheckCircle2 className="w-12 h-12 text-emerald-600" />
              <div className="space-y-1.5">
                <p className="text-xs text-slate-500 tabular-nums">
                  {t('Pedido', 'Order')} {confirmedOrder.orderCode}
                </p>
                <h3 className="text-xl font-bold font-display text-slate-900">
                  {t('¡Gracias,', 'Thank you,')} {confirmedOrder.customerName}!
                </h3>
                <p className="text-sm text-slate-600 max-w-xs mx-auto">
                  {t(
                    'Envía el mensaje preparado por WhatsApp para que nuestro equipo confirme disponibilidad y entrega.',
                    'Send the pre-filled WhatsApp message so our team can confirm availability and delivery.'
                  )}
                </p>
              </div>

              <div className="w-full p-4 rounded-lg bg-[#f8fafc] border border-slate-200 text-xs space-y-1.5 text-left">
                <div className="flex justify-between text-slate-600">
                  <span>{t('Artículos', 'Items')}</span>
                  <span className="tabular-nums font-medium text-slate-900">
                    {confirmedOrder.itemCount}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>{t('Entrega', 'Delivery')}</span>
                  <span className="font-medium text-slate-900">{confirmedOrder.deliveryLabel}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-200 text-sm font-bold text-slate-900">
                  <span>Total</span>
                  <span className="tabular-nums">{formatCOP(confirmedOrder.totalCOP)} COP</span>
                </div>
              </div>

              <a
                href={confirmedOrder.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-11 bg-[#25D366] hover:bg-[#1ebe5a] text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{t('Enviar pedido por WhatsApp', 'Send order on WhatsApp')}</span>
              </a>

              <button
                type="button"
                onClick={handleClose}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer pt-1"
              >
                {t('Volver a la tienda', 'Back to store')}
              </button>
            </div>
          )}
        </div>

        {/* Footer Totals & CTAs */}
        {step !== 'confirmed' && items.length > 0 && (
          <div className="px-6 py-5 border-t border-slate-200 bg-[#f8fafc] space-y-4">
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>{t('Subtotal', 'Subtotal')}</span>
                <span className="tabular-nums">{formatCOP(subtotalCOP)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>{lang === 'es' ? activeDelivery.labelEs : activeDelivery.labelEn}</span>
                <span className="tabular-nums">
                  {shippingCostCOP === 0 ? t('Gratis', 'Free') : formatCOP(shippingCostCOP)}
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-200 text-base font-bold text-slate-900">
                <span>Total</span>
                <span className="tabular-nums">{formatCOP(totalCOP)} COP</span>
              </div>
            </div>

            {step === 'cart' ? (
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setStep('checkout');
                }}
                className="w-full h-11 px-5 bg-[#306692] hover:bg-[#245075] text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {t('Continuar al pago', 'Proceed to checkout')}
              </button>
            ) : (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handlePayWithWompi}
                  disabled={isSubmitting}
                  className="w-full h-11 px-5 bg-[#306692] hover:bg-[#245075] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t('Redirigiendo a Wompi…', 'Redirecting to Wompi…')}</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      <span>{t('Pagar en línea con Wompi', 'Pay online with Wompi')}</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleConfirmWhatsApp}
                  disabled={isSubmitting}
                  className="w-full h-10 px-5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <MessageCircle className="w-4 h-4 text-[#1da851]" />
                  <span>{t('Confirmar pedido por WhatsApp', 'Confirm order via WhatsApp')}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
};

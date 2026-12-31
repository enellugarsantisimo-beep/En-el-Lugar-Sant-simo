import React, { useState, useEffect } from 'react';
import { X, Minus, Plus, ShoppingBag, ExternalLink, Check } from 'lucide-react';
import { StoreProduct, formatCOP } from '../../data/storeData';
import { useLanguage } from '../../context/LanguageContext';
import { useCart } from '../../context/CartContext';

interface ProductDetailModalProps {
  product: StoreProduct | null;
  onClose: () => void;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({ product, onClose }) => {
  const { lang, t } = useLanguage();
  const { addItem, getStockItem, getMaxQtyForProduct, getEffectivePriceCOP } = useCart();
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [quantity, setQuantity] = useState(1);
  const [imageError, setImageError] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const [limitWarning, setLimitWarning] = useState<string | null>(null);

  useEffect(() => {
    if (product) {
      setSelectedVariantId(product.variants[0]?.id ?? '');
      setQuantity(1);
      setImageError(false);
      setJustAdded(false);
      setLimitWarning(null);
    }
  }, [product]);

  useEffect(() => {
    if (!product) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [product, onClose]);

  if (!product) return null;

  const activeVariant =
    product.variants.find((v) => v.id === selectedVariantId) ?? product.variants[0];
  const unitPrice = getEffectivePriceCOP(product) + (activeVariant?.priceDeltaCOP ?? 0);
  const name = lang === 'es' ? product.nameEs : product.nameEn;
  const category = lang === 'es' ? product.categoryLabelEs : product.categoryLabelEn;
  const stockItem = getStockItem(product.id);
  const maxQty = getMaxQtyForProduct(product.id);
  const isSoldOut = maxQty <= 0;
  const effectiveQty = isSoldOut ? 0 : Math.min(quantity, maxQty);
  const availability = stockItem
    ? isSoldOut
      ? t('Agotado', 'Out of stock')
      : stockItem.productStatus === 'EN_ENVIO'
      ? t(`En envío · ${stockItem.stockAvailable} disponibles`, `In transit · ${stockItem.stockAvailable} available`)
      : t(`Producto disponible · ${stockItem.stockAvailable} disponibles`, `Available · ${stockItem.stockAvailable} available`)
    : lang === 'es'
    ? product.availabilityEs
    : product.availabilityEn;
  const details = lang === 'es' ? product.detailsEs : product.detailsEn;

  const handleAddToCart = (openCart: boolean) => {
    if (!activeVariant || isSoldOut) return;
    const result = addItem(product, activeVariant, effectiveQty, { openCart });
    if (result.message) {
      setLimitWarning(result.message);
    } else {
      setLimitWarning(null);
    }
    if (!result.ok) return;
    if (openCart) {
      onClose();
    } else {
      setJustAdded(true);
      window.setTimeout(() => setJustAdded(false), 1800);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdp-title"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-4xl max-h-[90vh] overflow-y-auto bg-white rounded-xl shadow-2xl grid grid-cols-1 md:grid-cols-12"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={t('Cerrar vista del producto', 'Close product view')}
          className="absolute top-4 right-4 z-10 w-10 h-10 rounded-lg bg-white/90 hover:bg-slate-100 text-slate-700 flex items-center justify-center border border-slate-200 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Product Image Column */}
        <div
          className={`md:col-span-6 flex items-center justify-center min-h-[280px] sm:min-h-[380px] md:min-h-[460px] overflow-hidden ${
            product.imageBackdropClass ?? 'bg-[#f1f4f7]'
          } ${product.imageFit === 'contain' ? 'p-8 sm:p-10' : ''}`}
        >
          {product.image && !imageError ? (
            <img
              src={product.image}
              alt={lang === 'es' ? product.imageAltEs : product.imageAltEn}
              referrerPolicy="no-referrer"
              onError={() => setImageError(true)}
              className={`w-full h-full ${
                product.imageFit === 'contain'
                  ? 'max-h-[360px] object-contain drop-shadow-[0_20px_32px_rgba(15,23,42,0.28)]'
                  : 'object-cover'
              }`}
            />
          ) : (
            <div className="flex flex-col items-center justify-center text-center p-8 text-slate-500">
              <ShoppingBag className="w-10 h-10 mb-3 text-[#306692]/60" />
              <p className="text-sm font-medium text-slate-700">{name}</p>
            </div>
          )}
        </div>

        {/* Contiguous Purchase Module */}
        <div className="md:col-span-6 p-6 sm:p-8 flex flex-col gap-5">
          <div className="space-y-2 pr-8">
            <p className="text-xs text-slate-500 flex items-center gap-2 flex-wrap">
              <span>{category}</span>
              <span aria-hidden="true">·</span>
              <span>{availability}</span>
            </p>
            <h2
              id="pdp-title"
              className="text-2xl sm:text-3xl font-bold font-display text-slate-900 leading-tight"
            >
              {name}
            </h2>
            <p className="text-sm text-slate-600">
              {lang === 'es' ? product.subtitleEs : product.subtitleEn}
            </p>
          </div>

          <div className="text-2xl font-bold text-[#245075] tabular-nums">
            {formatCOP(unitPrice)}
            <span className="text-xs font-normal text-slate-500 ml-1.5">COP</span>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed">
            {lang === 'es' ? product.descriptionEs : product.descriptionEn}
          </p>

          {/* Variant Selector */}
          {product.variants.length > 0 && (
            <div className="space-y-2">
              <span className="text-xs font-semibold text-slate-700 block">
                {t('Opción', 'Option')}
              </span>
              <div className="flex flex-wrap gap-2">
                {product.variants.map((variant) => {
                  const isActive = variant.id === activeVariant?.id;
                  const delta = variant.priceDeltaCOP ?? 0;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => setSelectedVariantId(variant.id)}
                      className={`px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'bg-[#306692] text-white border-[#306692]'
                          : 'bg-white text-slate-700 border-slate-300 hover:border-[#306692]/60'
                      }`}
                    >
                      <span>{lang === 'es' ? variant.labelEs : variant.labelEn}</span>
                      {delta > 0 && (
                        <span className={`ml-1.5 tabular-nums ${isActive ? 'text-sky-100' : 'text-slate-500'}`}>
                          +{formatCOP(delta)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quantity + Primary CTAs */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center gap-3">
              <div className="inline-flex items-center border border-slate-300 rounded-lg overflow-hidden shrink-0">
                <button
                  type="button"
                  disabled={isSoldOut}
                  onClick={() => {
                    setLimitWarning(null);
                    setQuantity((q) => Math.max(1, q - 1));
                  }}
                  aria-label={t('Disminuir cantidad', 'Decrease quantity')}
                  className="w-10 h-10 flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-10 text-center text-sm font-semibold tabular-nums text-slate-900">
                  {effectiveQty}
                </span>
                <button
                  type="button"
                  disabled={isSoldOut}
                  onClick={() => {
                    if (effectiveQty >= maxQty) {
                      setLimitWarning(
                        maxQty === 1
                          ? t(
                              'No hay más de 1 unidad disponible de este producto.',
                              'Only 1 unit is available for this product.'
                            )
                          : t(
                              `No hay más de ${maxQty} unidades disponibles de este producto.`,
                              `Only ${maxQty} units are available for this product.`
                            )
                      );
                      return;
                    }
                    setLimitWarning(null);
                    setQuantity((q) => Math.min(maxQty, q + 1));
                  }}
                  aria-label={t('Aumentar cantidad', 'Increase quantity')}
                  className="w-10 h-10 flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                disabled={isSoldOut}
                onClick={() => handleAddToCart(false)}
                className="flex-1 h-10 px-5 bg-[#306692] hover:bg-[#245075] disabled:bg-slate-200 disabled:text-slate-500 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
              >
                {isSoldOut ? (
                  <span>{t('Producto agotado', 'Out of stock')}</span>
                ) : justAdded ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>{t('Agregado', 'Added')}</span>
                  </>
                ) : (
                  <>
                    <ShoppingBag className="w-4 h-4" />
                    <span>{t('Agregar al carrito', 'Add to cart')}</span>
                  </>
                )}
              </button>
            </div>

            {limitWarning && (
              <div
                role="alert"
                className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs font-medium text-amber-900"
              >
                {limitWarning}
              </div>
            )}

            {stockItem && !isSoldOut && !limitWarning && (
              <p className="text-[11px] text-slate-500">
                {t(
                  `Límite disponible según inventario actual: ${maxQty} unidad(es).`,
                  `Current stock limit: ${maxQty} unit(s).`
                )}
              </p>
            )}

            <button
              type="button"
              disabled={isSoldOut}
              onClick={() => handleAddToCart(true)}
              className="w-full h-10 px-5 bg-white hover:bg-slate-50 disabled:opacity-50 text-[#245075] border border-[#306692]/40 text-sm font-semibold rounded-lg transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              {t('Comprar ahora', 'Buy now')} ·{' '}
              <span className="tabular-nums">{formatCOP(unitPrice * Math.max(1, effectiveQty))}</span>
            </button>
          </div>

          {/* Product Details */}
          <div className="pt-4 border-t border-slate-200 space-y-2.5 mt-auto">
            {stockItem?.extraField && stockItem.extraField.trim() !== '' && (
              <p className="text-xs font-medium text-[#245075] bg-[#f0f6fd] border border-[#306692]/20 rounded-lg px-3 py-2">
                {stockItem.extraField}
              </p>
            )}

            {stockItem?.customFields && Object.keys(stockItem.customFields).length > 0 && (
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs bg-slate-50/80 border border-slate-200/80 rounded-lg px-3 py-2.5">
                {Object.entries(stockItem.customFields).map(([label, val]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-[11px] font-semibold text-slate-500 truncate">{label}</dt>
                    <dd className="text-slate-800 break-words">{val}</dd>
                  </div>
                ))}
              </dl>
            )}

            <ul className="space-y-1.5 text-xs text-slate-600">
              {details.map((item, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="text-[#306692] mt-0.5" aria-hidden="true">
                    ·
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            {(stockItem?.sku || stockItem?.categorySku) && (
              <p className="text-[11px] text-slate-400 font-mono flex items-center flex-wrap gap-x-2.5 gap-y-0.5 pt-1">
                {stockItem.sku && <span>SKU: {stockItem.sku}</span>}
                {stockItem.sku && stockItem.categorySku && <span aria-hidden="true">·</span>}
                {stockItem.categorySku && (
                  <span>
                    {t('Categoría', 'Category')}: {stockItem.categorySku}
                  </span>
                )}
              </p>
            )}

            {product.externalUrl && (
              <a
                href={product.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#306692] hover:underline pt-1"
              >
                <span>{t('Ver página oficial del libro', 'Visit official book page')}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

import React, { useState, useEffect, useMemo } from 'react';
import { PageId } from '../types';
import { CHURCH_INFO, INFO_SECTION_DATA } from '../data/churchData';
import {
  STORE_CATEGORIES,
  StoreCategoryId,
  StoreProduct,
  formatCOP,
} from '../data/storeData';
import { useLanguage } from '../context/LanguageContext';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { ProductDetailModal } from '../components/store/ProductDetailModal';
import { StoreAdminPanel } from '../components/store/StoreAdminPanel';
import {
  checkStoreAdminCookieSession,
  startGoogleAdminOneTap,
} from '../lib/googleSheetsAuth';
import {
  ChevronLeft,
  ChevronRight,
  ShoppingBag,
  Search,
  Check,
  ShieldCheck,
  MapPin,
  HeartHandshake,
  ArrowDown,
  X,
  FileSpreadsheet,
} from 'lucide-react';

interface StorePageProps {
  onNavigate: (page: PageId) => void;
  onOpenPrayerModal?: () => void;
}

export const StorePage: React.FC<StorePageProps> = ({ onNavigate }) => {
  const { lang, t } = useLanguage();
  const { user } = useAuth();
  const {
    addItem,
    totalItems,
    openDrawer,
    recentlyAddedLabel,
    stockLimitNotice,
    clearStockLimitNotice,
    allProducts,
    getStockItem,
    getMaxQtyForProduct,
    getEffectivePriceCOP,
    refreshCatalog,
  } = useCart();

  const [googleAdminRecognized, setGoogleAdminRecognized] = useState(false);
  const isStoreAdmin = Boolean(user?.isStoreAdmin || googleAdminRecognized);

  const [heroSlide, setHeroSlide] = useState<0 | 1 | 2>(0);
  const [isHeroHovered, setIsHeroHovered] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<StoreCategoryId>('todos');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeProduct, setActiveProduct] = useState<StoreProduct | null>(null);
  const [addedFeedbackId, setAddedFeedbackId] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [isAdminOpen, setIsAdminOpen] = useState(false);
  const [focusPhotoProductId, setFocusPhotoProductId] = useState('');

  // Check if this browser is already recognized as the official admin (HttpOnly cookie),
  // otherwise silently offer Google One Tap (zero typing user or password!)
  useEffect(() => {
    let active = true;
    let cancelOneTap: (() => void) | null = null;
    void checkStoreAdminCookieSession().then((sess) => {
      if (!active) return;
      if (sess.isAdmin) {
        setGoogleAdminRecognized(true);
        return;
      }
      if (!user?.isStoreAdmin) {
        void startGoogleAdminOneTap(() => {
          if (active) setGoogleAdminRecognized(true);
        }).then((cleanup) => {
          if (active) cancelOneTap = cleanup;
          else cleanup();
        });
      }
    });
    return () => {
      active = false;
      cancelOneTap?.();
    };
  }, [user?.isStoreAdmin]);

  // Allow owner admin to open the Google OAuth admin panel directly via /#/tienda?admin=1
  // (and jump straight to a product photo upload via /#/tienda?admin=1&foto=<ID>)
  // Backend still strictly verifies the Google account email against the admin allowlist.
  useEffect(() => {
    const syncFromUrl = () => {
      try {
        const hashQueryIdx = window.location.hash.indexOf('?');
        const searchParams = new URLSearchParams(window.location.search);
        const hashParams =
          hashQueryIdx >= 0
            ? new URLSearchParams(window.location.hash.slice(hashQueryIdx + 1))
            : null;
        const fotoId = (searchParams.get('foto') || hashParams?.get('foto') || '').trim();
        if (fotoId) {
          setFocusPhotoProductId(fotoId);
          setIsAdminOpen(true);
        } else if (searchParams.get('admin') === '1' || hashParams?.get('admin') === '1') {
          setIsAdminOpen(true);
        }
      } catch {
        // Ignore URL parse error
      }
    };
    syncFromUrl();
    window.addEventListener('hashchange', syncFromUrl);
    return () => window.removeEventListener('hashchange', syncFromUrl);
  }, []);

  useEffect(() => {
    if (isHeroHovered) return;
    const timer = setInterval(() => {
      setHeroSlide((prev) => ((prev + 1) % 3) as 0 | 1 | 2);
    }, 7500);
    return () => clearInterval(timer);
  }, [isHeroHovered]);

  const { heroBanners, pastorBio, bookShowcase, seriesReflection } = INFO_SECTION_DATA;
  const featuredBook = allProducts[0];

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allProducts.filter((p) => {
      const matchesCategory = selectedCategory === 'todos' || p.category === selectedCategory;
      if (!matchesCategory) return false;
      if (!q) return true;
      const haystack = `${p.nameEs} ${p.nameEn} ${p.subtitleEs} ${p.categoryLabelEs} ${p.descriptionEs}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [allProducts, selectedCategory, searchQuery]);

  const handleQuickAdd = (product: StoreProduct, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const maxQty = getMaxQtyForProduct(product.id);
    const defaultVariant = product.variants[0];
    if (!defaultVariant) return;
    if (maxQty <= 0) {
      addItem(product, defaultVariant, 1);
      return;
    }
    const result = addItem(product, defaultVariant, 1);
    if (!result.ok) return;
    setAddedFeedbackId(product.id);
    window.setTimeout(() => {
      setAddedFeedbackId((curr) => (curr === product.id ? null : curr));
    }, 1400);
  };

  const scrollToCatalog = () => {
    const el = document.getElementById('catalogo-tienda');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="bg-white">
      {/* Subtle Breadcrumb Bar */}
      <div className="bg-[#f0f6fd] border-b border-[#306692]/15 py-3.5">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <nav className="flex items-center gap-2 text-xs text-slate-500">
            <button
              type="button"
              onClick={() => onNavigate('nosotros')}
              className="hover:text-[#306692] transition-colors cursor-pointer whitespace-nowrap"
            >
              {t('Nosotros', 'About Us')}
            </button>
            <span aria-hidden="true">/</span>
            <span className="text-[#306692] font-semibold whitespace-nowrap">
              {t('Tienda', 'Store')}
            </span>
          </nav>

          <button
            type="button"
            onClick={openDrawer}
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#245075] hover:text-[#306692] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>
              {t('Carrito', 'Cart')}
              {totalItems > 0 && (
                <span className="ml-1 tabular-nums">({totalItems})</span>
              )}
            </span>
          </button>
        </div>
      </div>

      {/* Storefront Hero Showcase (Preserving real Salvavidas photography & copy) */}
      <section
        onMouseEnter={() => setIsHeroHovered(true)}
        onMouseLeave={() => setIsHeroHovered(false)}
        className="relative w-full min-h-[500px] lg:min-h-[560px] bg-slate-950 text-white border-b border-slate-200 overflow-hidden flex items-stretch"
      >
        {heroSlide === 0 && (
          <div className="relative w-full min-h-[500px] lg:min-h-[560px] flex items-center">
            <img
              src={heroBanners.slide1Background}
              alt={lang === 'es' ? heroBanners.slide1AltEs : heroBanners.slide1AltEn}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-slate-950/85 via-slate-950/65 to-slate-950/45" />

            <div className="relative z-10 w-full max-w-7xl mx-auto px-12 sm:px-16 lg:px-20 py-12 lg:py-16 grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12 items-center">
              <div className="md:col-span-5 flex justify-center">
                <img
                  src={heroBanners.bookCoverImage}
                  alt={lang === 'es' ? bookShowcase.imageAltEs : bookShowcase.imageAltEn}
                  referrerPolicy="no-referrer"
                  className="w-44 sm:w-56 lg:w-64 h-auto object-contain drop-shadow-[0_24px_38px_rgba(0,0,0,0.65)]"
                />
              </div>

              <div className="md:col-span-7 text-center md:text-left space-y-4">
                <p className="text-xs sm:text-sm text-sky-200 tracking-wide">
                  {t('Tienda oficial · Colección Salvavidas', 'Official store · Salvavidas Collection')}
                </p>
                <div className="space-y-1.5">
                  <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold font-display tracking-tight text-white leading-none text-balance">
                    {bookShowcase.title}
                  </h1>
                  <p className="text-lg sm:text-2xl font-medium text-slate-100">
                    {lang === 'es' ? bookShowcase.subtitleEs : bookShowcase.subtitleEn}
                  </p>
                </div>

                <p className="text-sm sm:text-base text-slate-200 max-w-lg mx-auto md:mx-0 leading-relaxed">
                  {t(
                    'Adquiere el libro, los mugs y los artículos de la colección. Los recursos apoyan el proyecto social Lives Saved Project en Bocachica.',
                    'Shop the book, mugs, and collection items. Proceeds support the Lives Saved Project in Bocachica.'
                  )}
                </p>

                <div className="pt-2 flex flex-wrap items-center justify-center md:justify-start gap-3">
                  <button
                    type="button"
                    onClick={() => handleQuickAdd(featuredBook)}
                    className="h-11 px-6 bg-[#306692] hover:bg-[#245075] text-white font-semibold text-sm rounded-lg transition-colors shadow-lg inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    {addedFeedbackId === featuredBook.id ? (
                      <>
                        <Check className="w-4 h-4" />
                        <span>{t('Libro agregado', 'Book added')}</span>
                      </>
                    ) : (
                      <>
                        <ShoppingBag className="w-4 h-4" />
                        <span>
                          {t('Agregar libro', 'Add book')} ·{' '}
                          <span className="tabular-nums">
                            {formatCOP(getEffectivePriceCOP(featuredBook))}
                          </span>
                        </span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={scrollToCatalog}
                    className="h-11 px-5 bg-white/10 hover:bg-white/20 text-white border border-white/30 backdrop-blur-xs font-medium text-sm rounded-lg transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <span>{t('Ver catálogo', 'Browse catalog')}</span>
                    <ArrowDown className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {heroSlide === 1 && (
          <div className="relative w-full min-h-[500px] lg:min-h-[560px] flex items-center">
            <img
              src={heroBanners.slide2Background}
              alt={lang === 'es' ? heroBanners.slide2AltEs : heroBanners.slide2AltEn}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/78 to-slate-950/55" />

            <div className="relative z-10 w-full max-w-7xl mx-auto px-12 sm:px-16 lg:px-20 py-12 lg:py-16">
              <div className="max-w-3xl space-y-4">
                <p className="text-xs sm:text-sm text-[#f6be14] font-medium">
                  {lang === 'es' ? pastorBio.eyebrowEs : pastorBio.eyebrowEn}
                </p>
                <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold font-display text-white">
                  {pastorBio.name}
                </h2>
                <div className="space-y-3 text-sm sm:text-base text-slate-200 leading-relaxed">
                  {(lang === 'es' ? pastorBio.paragraphsEs : pastorBio.paragraphsEn).map(
                    (para, i) => (
                      <p key={i}>{para}</p>
                    )
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {heroSlide === 2 && (
          <div className="relative w-full min-h-[500px] lg:min-h-[560px] flex items-center">
            <img
              src={heroBanners.slide3Background}
              alt={lang === 'es' ? heroBanners.slide3AltEs : heroBanners.slide3AltEn}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/78 to-slate-950/55" />

            <div className="relative z-10 w-full max-w-7xl mx-auto px-12 sm:px-16 lg:px-20 py-12 lg:py-16 grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
              <div className="md:col-span-8 space-y-4">
                <p className="text-xs sm:text-sm text-sky-300 font-medium">
                  {lang === 'es' ? seriesReflection.eyebrowEs : seriesReflection.eyebrowEn}
                </p>
                <h2 className="text-3xl sm:text-4xl font-bold font-display text-white">
                  {bookShowcase.title}
                </h2>
                <div className="space-y-2.5 text-sm text-slate-200 leading-relaxed">
                  {(lang === 'es'
                    ? seriesReflection.paragraphsEs.slice(0, 3)
                    : seriesReflection.paragraphsEn.slice(0, 3)
                  ).map((para, i) => (
                    <p key={i}>{para}</p>
                  ))}
                </div>
                <p className="text-base sm:text-lg font-semibold text-white pt-1">
                  {lang === 'es' ? seriesReflection.quoteEs : seriesReflection.quoteEn}{' '}
                  <span className="text-[#f6be14] font-normal text-sm ml-1">
                    {lang === 'es' ? seriesReflection.referenceEs : seriesReflection.referenceEn}
                  </span>
                </p>
              </div>
              <div className="md:col-span-4 flex justify-center">
                <img
                  src={heroBanners.bookCoverImage}
                  alt={lang === 'es' ? bookShowcase.imageAltEs : bookShowcase.imageAltEn}
                  referrerPolicy="no-referrer"
                  className="w-40 sm:w-52 h-auto object-contain drop-shadow-[0_24px_38px_rgba(0,0,0,0.65)]"
                />
              </div>
            </div>
          </div>
        )}

        {/* Carousel Controls */}
        <button
          type="button"
          onClick={() => setHeroSlide((prev) => ((prev - 1 + 3) % 3) as 0 | 1 | 2)}
          aria-label={t('Anterior', 'Previous')}
          className="absolute left-3 sm:left-5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-slate-950/60 hover:bg-slate-950 text-white flex items-center justify-center border border-white/20 transition-colors cursor-pointer z-20"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={() => setHeroSlide((prev) => ((prev + 1) % 3) as 0 | 1 | 2)}
          aria-label={t('Siguiente', 'Next')}
          className="absolute right-3 sm:right-5 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-slate-950/60 hover:bg-slate-950 text-white flex items-center justify-center border border-white/20 transition-colors cursor-pointer z-20"
        >
          <ChevronRight className="w-5 h-5" />
        </button>

        <div className="absolute bottom-5 left-1/2 -translate-x-1/2 flex items-center gap-2 z-20">
          {[0, 1, 2].map((idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setHeroSlide(idx as 0 | 1 | 2)}
              aria-label={`Slide ${idx + 1}`}
              className={`h-1.5 rounded-full transition-all cursor-pointer ${
                heroSlide === idx ? 'w-7 bg-white' : 'w-2 bg-white/45 hover:bg-white/75'
              }`}
            />
          ))}
        </div>
      </section>

      {/* Catalog Section */}
      <section
        id="catalogo-tienda"
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20"
      >
        {/* Header + Controls */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-8 border-b border-slate-200">
          <div className="space-y-1.5 max-w-xl">
            <h2 className="text-2xl sm:text-3xl font-bold font-display text-slate-900 tracking-tight text-balance">
              {t('Productos de la tienda', 'Store catalog')}
            </h2>
            <p className="text-sm text-slate-600">
              {t(
                'Elige tus productos, ajusta cantidades en el carrito y finaliza con Wompi o por WhatsApp. Los precios y fotos marcadas como referenciales o de ejemplo pueden actualizarse cuando nos envíes las definitivas.',
                'Pick your items, adjust quantities in the cart, and check out with Wompi or WhatsApp. Items marked as reference or sample can be swapped once final photos and prices are ready.'
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-auto shrink-0">
            {isStoreAdmin && (
              <button
                type="button"
                onClick={() => setIsAdminOpen(true)}
                className="h-10 px-4 bg-white hover:bg-[#f0f6fd] text-[#245075] border border-[#306692]/30 text-xs sm:text-sm font-semibold rounded-lg transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#306692]" />
                <span>{t('Administrar stock', 'Manage stock')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={openDrawer}
              className="h-10 px-5 bg-[#245075] hover:bg-[#306692] text-white text-sm font-semibold rounded-lg transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>
                {t('Ver carrito', 'View cart')}
                {totalItems > 0 && <span className="ml-1.5 tabular-nums">({totalItems})</span>}
              </span>
            </button>
          </div>
        </div>

        {/* Filter Bar & Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 py-6">
          <div
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full"
            role="tablist"
            aria-label={t('Filtrar por categoría', 'Filter by category')}
          >
            {STORE_CATEGORIES.map((cat) => {
              const active = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lang === 'es' ? cat.labelEs : cat.labelEn}
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('Buscar producto…', 'Search products…')}
              aria-label={t('Buscar producto', 'Search products')}
              className="w-full h-10 pl-9 pr-9 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#306692]/25 focus:border-[#306692]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={t('Limpiar búsqueda', 'Clear search')}
                className="p-1 text-slate-400 hover:text-slate-700 absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Product Grid */}
        {filteredProducts.length === 0 ? (
          <div className="py-20 text-center border border-slate-200 rounded-xl bg-[#f8fafc] space-y-3">
            <p className="text-base font-semibold text-slate-900">
              {t('No encontramos productos con ese filtro.', 'No products match that filter.')}
            </p>
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('todos');
                setSearchQuery('');
              }}
              className="px-4 py-2 text-sm font-medium text-[#306692] hover:underline cursor-pointer"
            >
              {t('Mostrar todos los productos', 'Show all products')}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-7">
            {filteredProducts.map((product) => {
              const name = lang === 'es' ? product.nameEs : product.nameEn;
              const category = lang === 'es' ? product.categoryLabelEs : product.categoryLabelEn;
              const subtitle = lang === 'es' ? product.subtitleEs : product.subtitleEn;
              const isAdded = addedFeedbackId === product.id;
              const stockItem = getStockItem(product.id);
              const isSoldOut = Boolean(stockItem && stockItem.stockAvailable <= 0);
              const availableQty = stockItem ? stockItem.stockAvailable : null;

              return (
                <article
                  key={product.id}
                  onClick={() => setActiveProduct(product)}
                  className="group flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md cursor-pointer"
                >
                  {/* Uniform Studio Image Container */}
                  <div
                    className={`aspect-[4/3] w-full overflow-hidden flex items-center justify-center ${
                      product.imageBackdropClass ?? 'bg-[#f1f4f7]'
                    } ${product.imageFit === 'contain' ? 'p-5' : ''}`}
                  >
                    {product.image && !failedImages[`${product.id}::${product.image}`] ? (
                      <img
                        src={product.image}
                        alt={lang === 'es' ? product.imageAltEs : product.imageAltEn}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({
                            ...prev,
                            [`${product.id}::${product.image}`]: true,
                          }))
                        }
                        className={`w-full h-full transition-transform duration-300 group-hover:scale-[1.03] ${
                          product.imageFit === 'contain'
                            ? 'object-contain drop-shadow-[0_14px_20px_rgba(15,23,42,0.22)]'
                            : 'object-cover'
                        }`}
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center text-slate-500 p-6 text-center">
                        <ShoppingBag className="w-8 h-8 mb-2 text-[#306692]/60" />
                        <span className="text-xs font-medium">{name}</span>
                      </div>
                    )}
                  </div>

                  {/* Clean Metadata + Baseline-Aligned Price & CTA */}
                  <div className="p-5 flex flex-col flex-1 gap-3">
                    <div className="space-y-1">
                      <p className="text-xs text-slate-500 truncate">
                        <span>{category}</span>
                        <span className="mx-1.5" aria-hidden="true">
                          ·
                        </span>
                        <span>{subtitle}</span>
                      </p>
                      <h3 className="text-base font-semibold text-slate-900 leading-snug group-hover:text-[#306692] transition-colors">
                        {name}
                      </h3>
                      {stockItem && (
                        <p
                          className={`text-[11px] font-semibold ${
                            isSoldOut
                              ? 'text-rose-700'
                              : stockItem.productStatus === 'EN_ENVIO'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {isSoldOut
                            ? t('Agotado', 'Out of stock')
                            : stockItem.productStatus === 'EN_ENVIO'
                            ? t(`En envío · ${availableQty} und.`, `In transit · ${availableQty} left`)
                            : t(
                                `Producto disponible · ${availableQty} und.`,
                                `Available · ${availableQty} left`
                              )}
                        </p>
                      )}
                    </div>

                    <div className="mt-auto pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="text-base font-bold text-slate-900 tabular-nums block">
                          {formatCOP(getEffectivePriceCOP(product))}
                        </span>
                        <span className="text-[11px] text-slate-500 block">
                          {product.variants.length}{' '}
                          {product.variants.length === 1
                            ? t('opción', 'option')
                            : t('opciones', 'options')}
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={isSoldOut}
                        onClick={(e) => handleQuickAdd(product, e)}
                        className={`h-9 px-3.5 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                          isSoldOut
                            ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                            : isAdded
                            ? 'bg-emerald-600 text-white cursor-pointer'
                            : 'bg-[#306692] hover:bg-[#245075] text-white cursor-pointer'
                        }`}
                      >
                        {isSoldOut ? (
                          <span>{t('Agotado', 'Sold out')}</span>
                        ) : isAdded ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>{t('Listo', 'Added')}</span>
                          </>
                        ) : (
                          <span>{t('Agregar', 'Add')}</span>
                        )}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Quiet Store Commitments Strip */}
      <section className="border-t border-slate-200 bg-[#f8fafc]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 md:grid-cols-3 gap-8 md:divide-x md:divide-slate-200">
          <div className="flex items-start gap-3.5">
            <MapPin className="w-5 h-5 text-[#306692] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-900">
                {t('Retiro en sede o envío', 'Pickup or delivery')}
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {t(
                  `Recoge gratis en ${CHURCH_INFO.address}, Bogotá, o recibe tu pedido en casa en toda Colombia.`,
                  `Free pickup at ${CHURCH_INFO.address}, Bogotá, or nationwide shipping across Colombia.`
                )}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5 md:pl-8">
            <ShieldCheck className="w-5 h-5 text-[#306692] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-900">
                {t('Pago seguro con Wompi', 'Secure Wompi checkout')}
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {t(
                  'Paga en línea con tarjeta, PSE o Nequi, o confirma tu pedido directamente por WhatsApp.',
                  'Pay online with card, PSE, or Nequi, or confirm your order directly via WhatsApp.'
                )}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5 md:pl-8">
            <HeartHandshake className="w-5 h-5 text-[#306692] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-900">
                {t('Compras con propósito', 'Purchases with purpose')}
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {t(
                  'Los recursos del libro Salvavidas apoyan la obra social Lives Saved Project en Bocachica.',
                  'Proceeds from the Salvavidas book support the Lives Saved Project in Bocachica.'
                )}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Stock-Limit Warning Bar */}
      {stockLimitNotice && (
        <div
          role="alert"
          className="fixed bottom-5 left-5 z-50 max-w-xs sm:max-w-sm bg-amber-50 border border-amber-300 text-amber-950 px-4 py-3 rounded-lg shadow-xl flex items-start gap-2.5"
        >
          <span className="text-xs sm:text-sm font-medium leading-snug flex-1">
            {stockLimitNotice.message}
          </span>
          <button
            type="button"
            onClick={clearStockLimitNotice}
            aria-label={t('Cerrar aviso', 'Close notice')}
            className="text-amber-800 hover:text-amber-950 p-0.5 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Subtle Added-to-Cart Feedback Bar */}
      {recentlyAddedLabel && !stockLimitNotice && (
        <div className="fixed bottom-5 left-5 z-40 max-w-xs sm:max-w-sm bg-slate-900 text-white px-4 py-3 rounded-lg shadow-xl flex items-center gap-3">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="text-xs sm:text-sm truncate">
            {t('Agregado:', 'Added:')} {recentlyAddedLabel}
          </span>
          <button
            type="button"
            onClick={openDrawer}
            className="text-xs font-semibold text-sky-300 hover:text-sky-200 underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t('Ver carrito', 'View cart')}
          </button>
        </div>
      )}

      {/* Product Detail Modal */}
      <ProductDetailModal
        product={activeProduct}
        onClose={() => setActiveProduct(null)}
      />

      {/* Google Sheets Admin Stock & Tracking Panel */}
      <StoreAdminPanel
        isOpen={isAdminOpen}
        onClose={() => setIsAdminOpen(false)}
        onInventorySynced={refreshCatalog}
        onAdminRecognized={() => setGoogleAdminRecognized(true)}
        onAdminForgotten={() => setGoogleAdminRecognized(false)}
        focusPhotoProductId={focusPhotoProductId}
        onClearFocusPhoto={() => setFocusPhotoProductId('')}
      />
    </div>
  );
};

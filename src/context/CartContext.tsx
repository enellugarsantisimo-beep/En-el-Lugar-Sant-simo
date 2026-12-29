import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import {
  CartItem,
  DELIVERY_OPTIONS,
  DeliveryMethodId,
  STORE_PRODUCTS,
  StoreProduct,
  StoreProductVariant,
} from '../data/storeData';

import type { StoreInventoryItem } from '../types';

const STORAGE_KEY = 'eels_store_cart_v1';
const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

interface CartContextValue {
  items: CartItem[];
  totalItems: number;
  subtotalCOP: number;
  shippingCostCOP: number;
  totalCOP: number;
  deliveryMethod: DeliveryMethodId;
  setDeliveryMethod: (method: DeliveryMethodId) => void;
  isDrawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  addItem: (
    product: StoreProduct,
    variant: StoreProductVariant,
    quantity?: number,
    options?: { openCart?: boolean }
  ) => void;
  removeItem: (key: string) => void;
  updateQuantity: (key: string, quantity: number) => void;
  clearCart: () => void;
  recentlyAddedLabel: string | null;
  inventoryMap: Record<string, StoreInventoryItem>;
  inventoryLoaded: boolean;
  customProductIds: string[];
  allProducts: StoreProduct[];
  refreshInventory: () => Promise<void>;
  refreshCatalog: () => Promise<void>;
  getStockItem: (productId: string) => StoreInventoryItem | undefined;
  getMaxQtyForProduct: (productId: string) => number;
  getEffectivePriceCOP: (product: StoreProduct) => number;
}

const CartContext = createContext<CartContextValue | null>(null);

function loadPersistedCart(): { items: CartItem[]; deliveryMethod: DeliveryMethodId } {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { items: [], deliveryMethod: 'pickup' };
    const parsed = JSON.parse(raw) as {
      items?: unknown;
      deliveryMethod?: unknown;
    };
    const items = Array.isArray(parsed?.items)
      ? parsed.items.filter((it): it is CartItem => {
          return (
            Boolean(it) &&
            typeof it.key === 'string' &&
            typeof it.productId === 'string' &&
            typeof it.unitPriceCOP === 'number' &&
            Number.isFinite(it.unitPriceCOP) &&
            it.unitPriceCOP > 0 &&
            typeof it.quantity === 'number' &&
            Number.isInteger(it.quantity) &&
            it.quantity >= 1
          );
        })
      : [];
    const deliveryMethod: DeliveryMethodId =
      parsed?.deliveryMethod === 'bogota' || parsed?.deliveryMethod === 'nacional'
        ? parsed.deliveryMethod
        : 'pickup';
    return { items, deliveryMethod };
  } catch {
    return { items: [], deliveryMethod: 'pickup' };
  }
}

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<CartItem[]>(() => loadPersistedCart().items);
  const [deliveryMethod, setDeliveryMethodState] = useState<DeliveryMethodId>(
    () => loadPersistedCart().deliveryMethod
  );
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [recentlyAddedLabel, setRecentlyAddedLabel] = useState<string | null>(null);
  const [inventoryMap, setInventoryMap] = useState<Record<string, StoreInventoryItem>>({});
  const [inventoryLoaded, setInventoryLoaded] = useState(false);
  const [customProducts, setCustomProducts] = useState<StoreProduct[]>([]);

  const mapCustomProduct = useCallback((raw: Record<string, unknown>): StoreProduct | null => {
    const productId = typeof raw.productId === 'string' ? raw.productId.trim() : '';
    const nameEs = typeof raw.nameEs === 'string' ? raw.nameEs.trim() : '';
    if (!productId || !nameEs) return null;
    const cat = String(raw.category || 'hogar');
    const safeCat: StoreProduct['category'] =
      cat === 'libros' || cat === 'hogar' || cat === 'vestuario' || cat === 'papeleria'
        ? cat
        : 'hogar';
    const catLabels: Record<StoreProduct['category'], { es: string; en: string }> = {
      libros: { es: 'Libros', en: 'Books' },
      hogar: { es: 'Hogar', en: 'Home' },
      vestuario: { es: 'Vestuario', en: 'Apparel' },
      papeleria: { es: 'Papelería', en: 'Stationery' },
    };
    const rawVariants = Array.isArray(raw.variants) ? raw.variants : [];
    const variants: StoreProductVariant[] =
      rawVariants.length > 0
        ? rawVariants.map((v: unknown, idx: number) => {
            const obj = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
            const label = typeof obj.labelEs === 'string' ? obj.labelEs.trim() : `Opción ${idx + 1}`;
            return {
              id: typeof obj.id === 'string' ? obj.id : `opt-${idx + 1}`,
              labelEs: label,
              labelEn: typeof obj.labelEn === 'string' ? obj.labelEn.trim() : label,
            };
          })
        : [{ id: 'estandar', labelEs: 'Estándar', labelEn: 'Standard' }];
    const priceCOP = Math.max(0, Math.round(Number(raw.priceCOP) || 0));
    const subtitleEs = typeof raw.subtitleEs === 'string' && raw.subtitleEs.trim()
      ? raw.subtitleEs.trim()
      : 'Producto oficial';
    const descriptionEs = typeof raw.descriptionEs === 'string' && raw.descriptionEs.trim()
      ? raw.descriptionEs.trim()
      : `Producto oficial ${nameEs} de la Tienda En el Lugar Santísimo.`;
    const imageUrl = typeof raw.imageUrl === 'string' ? raw.imageUrl.trim() : '';

    return {
      id: productId,
      slug: productId,
      category: safeCat,
      categoryLabelEs: catLabels[safeCat].es,
      categoryLabelEn: catLabels[safeCat].en,
      nameEs,
      nameEn: typeof raw.nameEn === 'string' && raw.nameEn.trim() ? raw.nameEn.trim() : nameEs,
      subtitleEs,
      subtitleEn: subtitleEs,
      descriptionEs,
      descriptionEn: descriptionEs,
      priceCOP,
      image: imageUrl,
      imageFit: 'cover',
      imageBackdropClass: 'bg-[#f0f6fd]',
      imageAltEs: nameEs,
      imageAltEn: nameEs,
      availabilityEs: 'Disponible',
      availabilityEn: 'In stock',
      detailsEs: [
        'Agregado desde la administración de la Tienda',
        'Disponible para retiro en sede o envío con Interrapidísimo',
      ],
      detailsEn: [
        'Added from Store administration',
        'Available for pickup or Interrapidísimo shipping',
      ],
      variants,
    };
  }, []);

  const refreshInventory = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/store/inventory`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json().catch(() => ({}))) as { items?: StoreInventoryItem[] };
      if (Array.isArray(data.items)) {
        const nextMap: Record<string, StoreInventoryItem> = {};
        for (const item of data.items) {
          if (item && typeof item.productId === 'string') {
            nextMap[item.productId] = item;
          }
        }
        setInventoryMap(nextMap);
      }
    } catch {
      // Keep existing inventory state
    } finally {
      setInventoryLoaded(true);
    }
  }, []);

  const refreshCustomProducts = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/store/products`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json().catch(() => ({}))) as {
        products?: Array<Record<string, unknown>>;
      };
      if (Array.isArray(data.products)) {
        const mapped = data.products
          .map(mapCustomProduct)
          .filter((p): p is StoreProduct => Boolean(p));
        setCustomProducts(mapped);
      }
    } catch {
      // Keep existing custom products
    }
  }, [mapCustomProduct]);

  const refreshCatalog = useCallback(async () => {
    await Promise.all([refreshInventory(), refreshCustomProducts()]);
  }, [refreshInventory, refreshCustomProducts]);

  useEffect(() => {
    void refreshCatalog();
  }, [refreshCatalog]);

  const allProducts = useMemo(
    () => [...STORE_PRODUCTS, ...customProducts],
    [customProducts]
  );

  const customProductIds = useMemo(
    () => customProducts.map((p) => p.id),
    [customProducts]
  );

  const getStockItem = useCallback(
    (productId: string) => inventoryMap[productId],
    [inventoryMap]
  );

  const getMaxQtyForProduct = useCallback(
    (productId: string) => {
      const stock = inventoryMap[productId];
      if (!stock) return 50;
      return Math.max(0, stock.stockAvailable);
    },
    [inventoryMap]
  );

  const getEffectivePriceCOP = useCallback(
    (product: StoreProduct) => {
      const stock = inventoryMap[product.id];
      if (stock && stock.unitPriceCOP >= 1500) return stock.unitPriceCOP;
      return product.priceCOP;
    },
    [inventoryMap]
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ items, deliveryMethod }));
    } catch {
      // Ignore storage quota errors
    }
  }, [items, deliveryMethod]);

  useEffect(() => {
    if (!recentlyAddedLabel) return;
    const timer = window.setTimeout(() => setRecentlyAddedLabel(null), 2600);
    return () => window.clearTimeout(timer);
  }, [recentlyAddedLabel]);

  const addItem = useCallback(
    (
      product: StoreProduct,
      variant: StoreProductVariant,
      quantity = 1,
      options?: { openCart?: boolean }
    ) => {
      const stock = inventoryMap[product.id];
      const maxAllowed = stock ? Math.max(0, stock.stockAvailable) : 50;
      if (maxAllowed <= 0) return;

      const safeQty = Math.max(1, Math.min(maxAllowed, Math.floor(quantity)));
      const key = `${product.id}::${variant.id}`;
      const basePrice = stock && stock.unitPriceCOP >= 1500 ? stock.unitPriceCOP : product.priceCOP;
      const unitPriceCOP = basePrice + (variant.priceDeltaCOP ?? 0);

      setItems((prev) => {
        const currentProductQty = prev
          .filter((it) => it.productId === product.id)
          .reduce((sum, it) => sum + it.quantity, 0);
        const remainingForProduct = Math.max(0, maxAllowed - currentProductQty);
        if (remainingForProduct <= 0) return prev;
        const addable = Math.min(safeQty, remainingForProduct);

        const idx = prev.findIndex((it) => it.key === key);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = {
            ...next[idx],
            quantity: Math.min(maxAllowed, next[idx].quantity + addable),
          };
          return next;
        }
        return [
          ...prev,
          {
            key,
            productId: product.id,
            variantId: variant.id,
            variantLabelEs: variant.labelEs,
            variantLabelEn: variant.labelEn,
            nameEs: product.nameEs,
            nameEn: product.nameEn,
            unitPriceCOP,
            quantity: addable,
            image: product.image,
            imageFit: product.imageFit,
            imageBackdropClass: product.imageBackdropClass,
          },
        ];
      });

      setRecentlyAddedLabel(product.nameEs);
      if (options?.openCart) {
        setIsDrawerOpen(true);
      }
    },
    [inventoryMap]
  );

  const removeItem = useCallback((key: string) => {
    setItems((prev) => prev.filter((it) => it.key !== key));
  }, []);

  const updateQuantity = useCallback(
    (key: string, quantity: number) => {
      const safeQty = Math.floor(quantity);
      if (safeQty <= 0) {
        setItems((prev) => prev.filter((it) => it.key !== key));
        return;
      }
      setItems((prev) => {
        const target = prev.find((it) => it.key === key);
        if (!target) return prev;
        const stock = inventoryMap[target.productId];
        const maxProductQty = stock ? Math.max(0, stock.stockAvailable) : 50;
        const otherVariantsQty = prev
          .filter((it) => it.productId === target.productId && it.key !== key)
          .reduce((sum, it) => sum + it.quantity, 0);
        const maxForLine = Math.max(0, maxProductQty - otherVariantsQty);
        if (maxForLine <= 0) {
          return prev.filter((it) => it.key !== key);
        }
        return prev.map((it) =>
          it.key === key ? { ...it, quantity: Math.min(maxForLine, safeQty) } : it
        );
      });
    },
    [inventoryMap]
  );

  const clearCart = useCallback(() => {
    setItems([]);
  }, []);

  const setDeliveryMethod = useCallback((method: DeliveryMethodId) => {
    setDeliveryMethodState(method);
  }, []);

  const totalItems = useMemo(
    () => items.reduce((acc, it) => acc + it.quantity, 0),
    [items]
  );

  const subtotalCOP = useMemo(
    () => items.reduce((acc, it) => acc + it.unitPriceCOP * it.quantity, 0),
    [items]
  );

  const shippingCostCOP = useMemo(() => {
    if (items.length === 0) return 0;
    const found = DELIVERY_OPTIONS.find((d) => d.id === deliveryMethod);
    return found ? found.costCOP : 0;
  }, [items.length, deliveryMethod]);

  const totalCOP = subtotalCOP + shippingCostCOP;

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      totalItems,
      subtotalCOP,
      shippingCostCOP,
      totalCOP,
      deliveryMethod,
      setDeliveryMethod,
      isDrawerOpen,
      openDrawer: () => setIsDrawerOpen(true),
      closeDrawer: () => setIsDrawerOpen(false),
      addItem,
      removeItem,
      updateQuantity,
      clearCart,
      recentlyAddedLabel,
      inventoryMap,
      inventoryLoaded,
      customProductIds,
      allProducts,
      refreshInventory,
      refreshCatalog,
      getStockItem,
      getMaxQtyForProduct,
      getEffectivePriceCOP,
    }),
    [
      items,
      totalItems,
      subtotalCOP,
      shippingCostCOP,
      totalCOP,
      deliveryMethod,
      setDeliveryMethod,
      isDrawerOpen,
      addItem,
      removeItem,
      updateQuantity,
      clearCart,
      recentlyAddedLabel,
      inventoryMap,
      inventoryLoaded,
      customProductIds,
      allProducts,
      refreshInventory,
      refreshCatalog,
      getStockItem,
      getMaxQtyForProduct,
      getEffectivePriceCOP,
    ]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
};

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used inside a CartProvider');
  }
  return ctx;
}

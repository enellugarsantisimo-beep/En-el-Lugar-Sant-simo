import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import {
  CartItem,
  DELIVERY_OPTIONS,
  DeliveryMethodId,
  StoreProduct,
  StoreProductVariant,
} from '../data/storeData';

const STORAGE_KEY = 'eels_store_cart_v1';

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
      const safeQty = Math.max(1, Math.min(50, Math.floor(quantity)));
      const key = `${product.id}::${variant.id}`;
      const unitPriceCOP = product.priceCOP + (variant.priceDeltaCOP ?? 0);

      setItems((prev) => {
        const idx = prev.findIndex((it) => it.key === key);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = {
            ...next[idx],
            quantity: Math.min(50, next[idx].quantity + safeQty),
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
            quantity: safeQty,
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
    []
  );

  const removeItem = useCallback((key: string) => {
    setItems((prev) => prev.filter((it) => it.key !== key));
  }, []);

  const updateQuantity = useCallback((key: string, quantity: number) => {
    const safeQty = Math.floor(quantity);
    if (safeQty <= 0) {
      setItems((prev) => prev.filter((it) => it.key !== key));
      return;
    }
    setItems((prev) =>
      prev.map((it) => (it.key === key ? { ...it, quantity: Math.min(50, safeQty) } : it))
    );
  }, []);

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

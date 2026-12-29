import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import {
  CartItem,
  DELIVERY_OPTIONS,
  DeliveryMethodId,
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
  refreshInventory: () => Promise<void>;
  getStockItem: (productId: string) => StoreInventoryItem | undefined;
  getMaxQtyForProduct: (productId: string) => number;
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

  useEffect(() => {
    void refreshInventory();
  }, [refreshInventory]);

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
      const unitPriceCOP = product.priceCOP + (variant.priceDeltaCOP ?? 0);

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
      refreshInventory,
      getStockItem,
      getMaxQtyForProduct,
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
      refreshInventory,
      getStockItem,
      getMaxQtyForProduct,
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

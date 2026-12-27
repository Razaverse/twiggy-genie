'use client';

import React, { useState } from 'react';
import {
  ShoppingBag,
  Trash2,
  Plus,
  Minus,
  CheckCircle2,
  AlertTriangle,
  Clock,
  XCircle,
} from 'lucide-react';
import {
  apiFetch,
  type CartData,
  type OrderData,
  type OrderPreviewData,
} from '@/lib/api';

interface CartAndOrdersPanelProps {
  cart: CartData | null;
  orders: OrderData[];
  onCartUpdated: (cart: CartData) => void;
  onOrdersUpdated: () => void;
}

const STATUS_STEPS: { key: OrderData['status']; label: string }[] = [
  { key: 'PLACED', label: 'Placed' },
  { key: 'ACCEPTED', label: 'Accepted' },
  { key: 'PREPARING', label: 'Preparing' },
  { key: 'OUT_FOR_DELIVERY', label: 'On the way' },
  { key: 'DELIVERED', label: 'Delivered' },
];

export function CartAndOrdersPanel({
  cart,
  orders,
  onCartUpdated,
  onOrdersUpdated,
}: CartAndOrdersPanelProps) {
  const [preview, setPreview] = useState<OrderPreviewData | null>(null);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const updateQty = async (dishId: string, quantity: number) => {
    setBusy(true);
    setError(null);
    try {
      const updated = await apiFetch<CartData>(`/api/cart/items/${dishId}`, {
        method: 'PATCH',
        body: JSON.stringify({ quantity }),
      });
      setPreview(null);
      onCartUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update cart');
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setBusy(true);
    try {
      const updated = await apiFetch<CartData>('/api/cart', { method: 'DELETE' });
      setPreview(null);
      onCartUpdated(updated);
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    setBusy(true);
    setError(null);
    setHighValueChecked(false);
    try {
      const res = await apiFetch<OrderPreviewData>('/api/orders/preview', {
        method: 'POST',
      });
      setPreview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to preview order');
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch<OrderData>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          confirmation_id: preview.confirmation_id,
          high_value_confirmed: preview.requires_high_value_reconfirmation
            ? highValueChecked
            : false,
        }),
      });
      setPreview(null);
      const emptyCart = await apiFetch<CartData>('/api/cart');
      onCartUpdated(emptyCart);
      onOrdersUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to place order');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/orders/${orderId}/cancel`, { method: 'POST' });
      onOrdersUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cannot cancel order');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col h-full gap-4 overflow-y-auto">
      {/* Live Cart Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-orange-500" />
            <h2 className="font-bold text-sm text-slate-900">Your Cart</h2>
            {cart && cart.item_count > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 text-[11px] font-bold">
                {cart.item_count}
              </span>
            )}
          </div>
          {cart && cart.items.length > 0 && (
            <button
              type="button"
              onClick={() => void handleClear()}
              disabled={busy}
              className="text-xs font-medium text-red-600 hover:underline flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" /> Clear
            </button>
          )}
        </div>

        {error && (
          <div className="mb-3 p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
            {error}
          </div>
        )}

        {!cart || cart.items.length === 0 ? (
          <p className="text-xs text-slate-500 py-5 text-center bg-slate-50 rounded-xl">
            Your cart is empty. Ask Genie or search dishes to add items.
          </p>
        ) : (
          <div className="space-y-3">
            {cart.restaurant && (
              <div className="text-xs text-slate-600 pb-2 border-b border-slate-100 flex justify-between items-center">
                <span className="font-bold text-slate-900">{cart.restaurant.name}</span>
                <span className="flex items-center gap-1 font-medium text-orange-600">
                  <Clock className="w-3.5 h-3.5" />
                  {cart.estimated_eta_minutes} min
                </span>
              </div>
            )}

            <div className="space-y-2.5">
              {cart.items.map((item) => (
                <div key={item.dish_id} className="flex items-center justify-between text-xs gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-slate-900 truncate">{item.name}</p>
                    <p className="text-slate-500">₹{item.unit_price} each</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Decrease quantity of ${item.name}`}
                      onClick={() => void updateQty(item.dish_id, item.quantity - 1)}
                      className="p-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-5 text-center font-bold text-slate-900">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Increase quantity of ${item.name}`}
                      onClick={() => void updateQty(item.dish_id, item.quantity + 1)}
                      className="p-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                  <span className="w-14 text-right font-bold text-slate-900">
                    ₹{item.line_total}
                  </span>
                </div>
              ))}
            </div>

            <div className="pt-2.5 border-t border-slate-100 flex justify-between text-sm font-bold text-slate-900">
              <span>Order Total</span>
              <span>₹{cart.total_amount}</span>
            </div>

            {cart.exceeds_default_budget && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Exceeds your ₹{cart.default_budget} default budget
              </div>
            )}

            {!preview ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePreview()}
                className="w-full py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold transition shadow-sm"
              >
                Preview Order & Confirm
              </button>
            ) : (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5 text-xs">
                <div className="font-bold text-emerald-900 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Order Preview Ready
                </div>
                <p className="text-emerald-800">
                  Delivering to: <span className="font-semibold">{preview.delivery_address}</span>
                </p>
                {preview.requires_high_value_reconfirmation && (
                  <label className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-100 text-amber-900 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={highValueChecked}
                      onChange={(e) => setHighValueChecked(e.target.checked)}
                      className="mt-0.5 accent-amber-700"
                    />
                    <span>
                      High-value order (&gt; ₹2,000). I explicitly confirm placing ₹
                      {preview.total_amount}.
                    </span>
                  </label>
                )}
                <button
                  type="button"
                  disabled={
                    busy ||
                    (preview.requires_high_value_reconfirmation && !highValueChecked)
                  }
                  onClick={() => void handlePlaceOrder()}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold transition"
                >
                  Confirm & Place Order (₹{preview.total_amount})
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Live Orders Tracker */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex-1">
        <h2 className="font-bold text-sm text-slate-900 mb-3">Live Order Tracking</h2>
        {orders.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-5 bg-slate-50 rounded-xl">
            No active or past orders yet.
          </p>
        ) : (
          <div className="space-y-3">
            {orders.map((ord) => {
              const stepIdx = STATUS_STEPS.findIndex((s) => s.key === ord.status);
              const canCancel = ['PLACED', 'ACCEPTED', 'PREPARING'].includes(ord.status);
              return (
                <div
                  key={ord.order_id}
                  className="p-3.5 rounded-xl border border-slate-200 space-y-2.5 text-xs bg-white"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{ord.restaurant.name}</span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] ${
                        ord.status === 'DELIVERED'
                          ? 'bg-emerald-100 text-emerald-700'
                          : ord.status === 'CANCELLED'
                            ? 'bg-red-100 text-red-700'
                            : 'bg-orange-100 text-orange-700'
                      }`}
                    >
                      {ord.status.replace(/_/g, ' ')}
                    </span>
                  </div>

                  {ord.status !== 'CANCELLED' && (
                    <div className="space-y-1">
                      <div className="flex items-center gap-1">
                        {STATUS_STEPS.map((st, idx) => (
                          <div
                            key={st.key}
                            title={st.label}
                            className={`h-2 flex-1 rounded-full transition-all ${
                              idx <= stepIdx ? 'bg-orange-500' : 'bg-slate-200'
                            }`}
                          />
                        ))}
                      </div>
                      <div className="flex justify-between text-[10px] text-slate-500 font-medium">
                        {STATUS_STEPS.map((st, idx) => (
                          <span
                            key={st.key}
                            className={idx <= stepIdx ? 'text-orange-600 font-bold' : ''}
                          >
                            {st.label}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex justify-between text-slate-600 gap-2">
                    <span className="truncate">
                      {ord.items.map((i) => `${i.quantity}x ${i.name}`).join(', ')}
                    </span>
                    <span className="font-bold text-slate-900 shrink-0">
                      ₹{ord.total_amount}
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                    <span className="text-[11px] font-medium text-slate-600">
                      {ord.status === 'DELIVERED'
                        ? 'Delivered'
                        : ord.status === 'CANCELLED'
                          ? 'Cancelled'
                          : `Arriving in ~${ord.eta_minutes} min`}
                    </span>
                    {canCancel && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCancelOrder(ord.order_id)}
                        className="text-[11px] font-semibold text-red-600 hover:underline flex items-center gap-1"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Cancel Order
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

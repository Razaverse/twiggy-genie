'use client';

import React, { useEffect, useState } from 'react';
import {
  UtensilsCrossed,
  Sparkles,
  Store,
  User as UserIcon,
  LogOut,
  Plug,
  Copy,
  Check,
  X,
} from 'lucide-react';
import {
  API_BASE,
  apiFetch,
  getStoredToken,
  setStoredToken,
  type CartData,
  type OrderData,
  type UserProfile,
} from '@/lib/api';
import { AuthModal } from '@/components/AuthModal';
import { ProfileDrawer } from '@/components/ProfileDrawer';
import { GenieChat } from '@/components/GenieChat';
import { RestaurantBrowser } from '@/components/RestaurantBrowser';
import { CartAndOrdersPanel } from '@/components/CartAndOrdersPanel';

export default function HomePage() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [booting, setBooting] = useState(true);
  const [activeTab, setActiveTab] = useState<'chat' | 'browse' | 'cart'>('chat');
  const [cart, setCart] = useState<CartData | null>(null);
  const [orders, setOrders] = useState<OrderData[]>([]);
  const [showProfile, setShowProfile] = useState(false);
  const [showMcpModal, setShowMcpModal] = useState(false);
  const [copied, setCopied] = useState(false);
  const [liveNotification, setLiveNotification] = useState<string | null>(null);

  const loadWorkspaceData = async () => {
    const [cartRes, ordersRes] = await Promise.all([
      apiFetch<CartData>('/api/cart'),
      apiFetch<{ orders: OrderData[] }>('/api/orders'),
    ]);
    setCart(cartRes);
    setOrders(ordersRes.orders);
  };

  useEffect(() => {
    const existing = getStoredToken();
    if (!existing) {
      setBooting(false);
      return;
    }
    setToken(existing);
    apiFetch<{ user: UserProfile }>('/api/profile')
      .then(async (res) => {
        setUser(res.user);
        await loadWorkspaceData();
      })
      .catch(() => {
        setStoredToken(null);
        setToken(null);
      })
      .finally(() => setBooting(false));
  }, []);

  // Live order status SSE stream
  useEffect(() => {
    if (!token || !user) return;
    const es = new EventSource(`${API_BASE}/api/orders/stream?token=${encodeURIComponent(token)}`);
    es.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as {
          orderId: string;
          status: string;
          etaMinutes: number;
        };
        setOrders((prev) =>
          prev.map((o) =>
            o.order_id === data.orderId
              ? { ...o, status: data.status as OrderData['status'], eta_minutes: data.etaMinutes }
              : o
          )
        );
        setLiveNotification(
          `Live Order Update (${data.orderId.slice(-6)}): Status is now ${data.status}${
            data.etaMinutes > 0 ? ` • ETA ${data.etaMinutes} min` : ''
          }`
        );
      } catch {
        // ignore
      }
    };
    return () => es.close();
  }, [token, user]);

  const handleAuthSuccess = async (u: UserProfile, t: string) => {
    setUser(u);
    setToken(t);
    await loadWorkspaceData();
  };

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    setToken(null);
    setCart(null);
    setOrders([]);
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-sm">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!user || !token) {
    return <AuthModal onSuccess={(u, t) => void handleAuthSuccess(u, t)} />;
  }

  const mcpEndpoint = `${API_BASE}/mcp`;
  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        'twiggy-genie': {
          url: mcpEndpoint,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2
  );

  return (
    <div className="h-screen flex flex-col bg-slate-100">
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-200 px-4 lg:px-6 py-3 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white flex items-center justify-center shadow-sm">
            <UtensilsCrossed className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-bold text-base text-slate-900 leading-tight">Twiggy Genie</h1>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>{user.city}</span>
              <span>•</span>
              <span className="uppercase font-semibold text-emerald-700">{user.diet}</span>
              {user.allergens.length > 0 && (
                <>
                  <span>•</span>
                  <span className="text-red-600 font-medium">
                    No {user.allergens.join(', ')}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden sm:flex rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                activeTab === 'chat'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-orange-500" />
              Genie Chat
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('browse')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition ${
                activeTab === 'browse'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              <Store className="w-3.5 h-3.5 text-orange-500" />
              Restaurants
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowMcpModal(true)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
          >
            <Plug className="w-3.5 h-3.5 text-indigo-500" />
            <span className="hidden md:inline">MCP Connect</span>
          </button>

          <button
            type="button"
            onClick={() => setShowProfile(true)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
          >
            <UserIcon className="w-3.5 h-3.5 text-slate-500" />
            <span className="hidden md:inline">{user.name}</span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            className="p-2 rounded-xl border border-slate-200 hover:bg-red-50 hover:text-red-600 text-slate-500"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Mobile tab switcher */}
      <div className="lg:hidden flex bg-white border-b border-slate-200 px-4 py-2 gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('chat')}
          className={`flex-1 py-1.5 rounded-lg text-xs font-semibold ${
            activeTab === 'chat' ? 'bg-orange-500 text-white' : 'bg-slate-100 text-slate-700'
          }`}
        >
          Genie Chat
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('browse')}
          className={`flex-1 py-1.5 rounded-lg text-xs font-semibold ${
            activeTab === 'browse' ? 'bg-orange-500 text-white' : 'bg-slate-100 text-slate-700'
          }`}
        >
          Search & Menu
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('cart')}
          className={`flex-1 py-1.5 rounded-lg text-xs font-semibold ${
            activeTab === 'cart' ? 'bg-orange-500 text-white' : 'bg-slate-100 text-slate-700'
          }`}
        >
          Cart {cart && cart.item_count > 0 ? `(${cart.item_count})` : ''}
        </button>
      </div>

      {/* Main Content */}
      <main className="flex-1 min-h-0 p-3 sm:p-4 lg:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 max-w-[1600px] w-full mx-auto">
        <section
          className={`lg:col-span-8 min-h-0 h-full ${
            activeTab === 'cart' ? 'hidden lg:block' : 'block'
          }`}
        >
          <div className={activeTab === 'browse' ? 'h-full' : 'hidden'}>
            <RestaurantBrowser user={user} onCartUpdated={setCart} />
          </div>
          <div className={activeTab !== 'browse' ? 'h-full' : 'hidden'}>
            <GenieChat
              user={user}
              onCartUpdated={setCart}
              onOrderPlacedOrUpdated={() => void loadWorkspaceData()}
              externalNotification={liveNotification}
            />
          </div>
        </section>

        <aside
          className={`lg:col-span-4 min-h-0 h-full ${
            activeTab === 'cart' ? 'block' : 'hidden lg:block'
          }`}
        >
          <CartAndOrdersPanel
            cart={cart}
            orders={orders}
            onCartUpdated={setCart}
            onOrdersUpdated={() => void loadWorkspaceData()}
          />
        </aside>
      </main>

      {showProfile && (
        <ProfileDrawer
          user={user}
          onClose={() => setShowProfile(false)}
          onUpdated={(u) => setUser(u)}
        />
      )}

      {showMcpModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-slate-900">
                Connect Any MCP Assistant
              </h3>
              <button
                type="button"
                onClick={() => setShowMcpModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Use this Streamable HTTP MCP configuration in Claude Desktop, Cursor, or MCP
              Inspector to order directly from your account:
            </p>
            <pre className="p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] overflow-x-auto">
              {mcpConfigJson}
            </pre>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(mcpConfigJson);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center justify-center gap-2"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copied MCP Config!' : 'Copy MCP Config'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

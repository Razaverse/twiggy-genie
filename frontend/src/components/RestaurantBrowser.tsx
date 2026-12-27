'use client';

import React, { useEffect, useState } from 'react';
import {
  Search,
  Star,
  Clock,
  Plus,
  ShieldAlert,
  Lock,
  X,
  Flame,
  Sparkles,
} from 'lucide-react';
import {
  apiFetch,
  type CartData,
  type DishItem,
  type RestaurantSummary,
  type SmartDishResult,
  type UserProfile,
} from '@/lib/api';

const CUISINES = [
  '',
  'South Indian',
  'North Indian',
  'Biryani',
  'Chinese',
  'Healthy',
  'Street Food',
  'Seafood',
  'Desserts',
];

interface RestaurantBrowserProps {
  user: UserProfile;
  onCartUpdated: (cart: CartData) => void;
}

export function RestaurantBrowser({ user, onCartUpdated }: RestaurantBrowserProps) {
  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [selectedRest, setSelectedRest] = useState<RestaurantSummary | null>(null);
  const [dishes, setDishes] = useState<DishItem[]>([]);
  const [query, setQuery] = useState('');
  const [cuisine, setCuisine] = useState('');
  const [openOnly, setOpenOnly] = useState(true);
  const [loading, setLoading] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Smart dish search state (debounced)
  const [dishSearching, setDishSearching] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [matchedDishes, setMatchedDishes] = useState<SmartDishResult[]>([]);

  const loadRestaurants = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        city: user.city,
        open_only: String(openOnly),
        limit: '30',
      });
      if (query.trim()) params.set('query', query.trim());
      if (cuisine) params.set('cuisine', cuisine);

      const res = await apiFetch<{ restaurants: RestaurantSummary[] }>(
        `/api/restaurants?${params.toString()}`
      );
      setRestaurants(res.restaurants);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load restaurants');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRestaurants();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.city, user.diet, user.allergens.join(','), cuisine, openOnly]);

  // Debounced smart dish search after 2+ characters
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setMatchedDishes([]);
      return;
    }

    const timer = setTimeout(() => {
      setDishSearching(true);
      const params = new URLSearchParams({
        q: trimmed,
        city: user.city,
        limit: '12',
      });
      apiFetch<{ suggestions: string[]; dishes: SmartDishResult[] }>(
        `/api/dishes/search?${params.toString()}`
      )
        .then((res) => {
          setSuggestions(res.suggestions);
          setMatchedDishes(res.dishes);
        })
        .catch(() => {
          setSuggestions([]);
          setMatchedDishes([]);
        })
        .finally(() => setDishSearching(false));
    }, 300);

    return () => clearTimeout(timer);
  }, [query, user.city, user.diet, user.allergens]);

  const openMenu = async (r: RestaurantSummary) => {
    setSelectedRest(r);
    setError(null);
    try {
      const res = await apiFetch<{ dishes: DishItem[] }>(
        `/api/restaurants/${r.id}/menu?safe_only=false`
      );
      setDishes(res.dishes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load menu');
    }
  };

  const handleAdd = async (dishId: string) => {
    setAddingId(dishId);
    setError(null);
    try {
      const cart = await apiFetch<CartData>('/api/cart/items', {
        method: 'POST',
        body: JSON.stringify({ dish_id: dishId, quantity: 1 }),
      });
      onCartUpdated(cart);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not add dish';
      if (msg.includes('already contains items from restaurant')) {
        if (window.confirm(`${msg}\n\nReplace your existing cart with this item?`)) {
          const cart = await apiFetch<CartData>('/api/cart/items', {
            method: 'POST',
            body: JSON.stringify({ dish_id: dishId, quantity: 1, replace_cart: true }),
          });
          onCartUpdated(cart);
        }
      } else {
        setError(msg);
      }
    } finally {
      setAddingId(null);
    }
  };

  const showSmartSearch = query.trim().length >= 2 && !selectedRest;

  return (
    <div className="flex flex-col h-full bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="p-4 border-b border-slate-100 space-y-3 bg-gradient-to-r from-orange-50/50 to-white">
        <div className="flex flex-wrap gap-2">
          <div className="flex-1 min-w-[220px] relative">
            <Search className="w-4 h-4 text-orange-500 absolute left-3.5 top-3" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (selectedRest) setSelectedRest(null);
              }}
              onKeyDown={(e) => e.key === 'Enter' && void loadRestaurants()}
              placeholder={`Search dishes, cuisines or restaurants in ${user.city}...`}
              aria-label="Search dishes and restaurants"
              className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 bg-white focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-3 top-2.5 p-0.5 rounded-full hover:bg-slate-100 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <select
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            aria-label="Filter by cuisine"
            className="px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white text-slate-800 font-medium"
          >
            {CUISINES.map((c) => (
              <option key={c || 'all'} value={c}>
                {c || 'All Cuisines'}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={openOnly}
              onChange={(e) => setOpenOnly(e.target.checked)}
              className="accent-orange-500"
            />
            Open now
          </label>
        </div>

        {/* Autocomplete suggestion pills */}
        {showSmartSearch && suggestions.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1 mr-1">
              <Sparkles className="w-3 h-3 text-orange-500" />
              Suggestions:
            </span>
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setQuery(s)}
                className="px-2.5 py-1 rounded-full bg-orange-50 hover:bg-orange-100 border border-orange-200 text-orange-800 text-xs font-medium transition"
              >
                {s}
              </button>
            ))}
          </div>
        )}

        {error && (
          <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
            {error}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {selectedRest ? (
          <div>
            <button
              type="button"
              onClick={() => setSelectedRest(null)}
              className="text-xs font-semibold text-orange-600 hover:underline mb-3"
            >
              ← Back to restaurants & search
            </button>
            <div className="mb-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-base text-slate-900">{selectedRest.name}</h3>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                    selectedRest.is_open
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-red-100 text-red-700'
                  }`}
                >
                  {selectedRest.is_open ? 'Open' : 'Closed'}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1">
                {selectedRest.cuisine} • {selectedRest.city} • {selectedRest.open_hours}
              </p>
            </div>

            <div className="space-y-2.5">
              {dishes.map((d) => (
                <div
                  key={d.id}
                  className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                    d.is_safe_for_user
                      ? 'bg-white border-slate-200 hover:border-orange-200'
                      : 'bg-slate-50 border-slate-200 opacity-75'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        title={d.veg_type}
                        className={`w-2.5 h-2.5 rounded-full ${
                          d.veg_type === 'veg'
                            ? 'bg-emerald-500'
                            : d.veg_type === 'egg'
                              ? 'bg-amber-500'
                              : 'bg-red-500'
                        }`}
                      />
                      <span className="font-semibold text-sm text-slate-900">{d.name}</span>
                      {d.jain_friendly && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-semibold">
                          Jain
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-2.5">
                      <span className="font-bold text-slate-900">₹{d.price}</span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3 text-orange-500" />
                        {d.estimated_eta_minutes} min
                      </span>
                      <span className="flex items-center gap-0.5">
                        <Flame className="w-3 h-3 text-orange-500" />
                        {d.spice_level}/5
                      </span>
                      {d.allergens.length > 0 && (
                        <span className="text-amber-700">
                          Allergens: {d.allergens.join(', ')}
                        </span>
                      )}
                    </div>
                    {!d.is_safe_for_user && (
                      <div className="mt-1 flex items-center gap-1 text-[11px] text-red-600 font-medium">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Blocked:{' '}
                        {!d.diet_compatible
                          ? `Not ${user.diet}`
                          : `Contains ${d.allergen_conflicts.join(', ')}`}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={!d.is_safe_for_user || !selectedRest.is_open || addingId === d.id}
                    onClick={() => void handleAdd(d.id)}
                    aria-label={`Add ${d.name} to cart`}
                    className="px-3.5 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-semibold flex items-center gap-1 transition shrink-0"
                  >
                    {!selectedRest.is_open ? (
                      <>
                        <Lock className="w-3.5 h-3.5" /> Closed
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" /> Add
                      </>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* Instant Safe Dish Results when searching */}
            {showSmartSearch && (
              <div>
                <div className="flex items-center justify-between mb-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    {dishSearching
                      ? 'Searching safe dishes...'
                      : `Matching Safe Dishes (${matchedDishes.length})`}
                  </h3>
                  <span className="text-[11px] text-emerald-700 font-medium">
                    Filtered for {user.diet.toUpperCase()}
                    {user.allergens.length > 0 ? ` • No ${user.allergens.join(', ')}` : ''}
                  </span>
                </div>

                {!dishSearching && matchedDishes.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 bg-slate-50 rounded-xl text-center">
                    No safe dishes matched &ldquo;{query}&rdquo; in {user.city}.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {matchedDishes.map((d) => (
                      <div
                        key={d.id}
                        className="p-3.5 rounded-xl border border-slate-200 hover:border-orange-300 bg-white flex items-center justify-between gap-3 transition"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                d.veg_type === 'veg'
                                  ? 'bg-emerald-500'
                                  : d.veg_type === 'egg'
                                    ? 'bg-amber-500'
                                    : 'bg-red-500'
                              }`}
                            />
                            <p className="font-bold text-sm text-slate-900 truncate">{d.name}</p>
                          </div>
                          <p className="text-xs text-slate-500 truncate mt-0.5">
                            {d.restaurant_name} • {d.cuisine}
                          </p>
                          <div className="flex items-center gap-2.5 text-xs text-slate-700 mt-1.5">
                            <span className="font-bold text-slate-900">₹{d.price}</span>
                            <span className="flex items-center gap-1 text-slate-600">
                              <Clock className="w-3 h-3 text-orange-500" />
                              {d.estimated_eta_minutes}m
                            </span>
                            <span className="flex items-center gap-0.5 text-emerald-700 font-semibold">
                              <Star className="w-3 h-3 fill-emerald-600" />
                              {d.rating}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={addingId === d.id}
                          onClick={() => void handleAdd(d.id)}
                          aria-label={`Add ${d.name} to cart`}
                          className="px-3 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold flex items-center gap-1 shrink-0 transition"
                        >
                          <Plus className="w-3.5 h-3.5" /> Add
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Restaurant Grid */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                Restaurants in {user.city}
              </h3>
              {loading ? (
                <p className="text-sm text-slate-500 text-center py-8">Loading restaurants...</p>
              ) : restaurants.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-8">
                  No matching restaurants found in {user.city}.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {restaurants.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => void openMenu(r)}
                      className="p-4 rounded-xl border border-slate-200 hover:border-orange-300 hover:shadow-sm text-left transition bg-white"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="font-bold text-sm text-slate-900">{r.name}</h4>
                          <p className="text-xs text-slate-600 mt-0.5">{r.cuisine}</p>
                        </div>
                        <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-bold flex items-center gap-1">
                          <Star className="w-3 h-3 fill-emerald-600" />
                          {r.rating}
                        </span>
                      </div>
                      <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                        <span className="flex items-center gap-1 font-medium">
                          <Clock className="w-3.5 h-3.5 text-orange-500" />
                          {r.estimated_eta_minutes} min
                        </span>
                        <span className="font-semibold text-slate-800">
                          From ₹{r.min_dish_price}
                        </span>
                        <span className="text-emerald-700 font-medium">
                          {r.matching_safe_dishes_count} safe dishes
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

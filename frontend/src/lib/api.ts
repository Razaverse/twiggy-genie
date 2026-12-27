export const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000'
)
  .trim()
  .replace(/\/+$/, '');

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: 'veg' | 'jain' | 'eggetarian' | 'nonveg';
  allergens: string[];
  default_budget: number;
}

export interface RestaurantSummary {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  estimated_eta_minutes: number;
  avg_prep_minutes: number;
  matching_safe_dishes_count: number;
  min_dish_price: number;
}

export interface DishItem {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  estimated_eta_minutes: number;
  rating: number;
  diet_compatible: boolean;
  allergen_conflicts: string[];
  is_safe_for_user: boolean;
}

export interface SmartDishResult {
  id: string;
  restaurant_id: string;
  restaurant_name: string;
  cuisine: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  estimated_eta_minutes: number;
  rating: number;
}

export interface CartItemData {
  dish_id: string;
  name: string;
  veg_type: string;
  unit_price: number;
  quantity: number;
  line_total: number;
}

export interface CartData {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    is_open: boolean;
  } | null;
  items: CartItemData[];
  item_count: number;
  total_amount: number;
  estimated_eta_minutes: number;
  default_budget: number;
  exceeds_default_budget: boolean;
  requires_high_value_reconfirmation: boolean;
}

export interface OrderPreviewData {
  confirmation_id: string;
  expires_at: string;
  restaurant: NonNullable<CartData['restaurant']>;
  items: CartItemData[];
  total_amount: number;
  eta_minutes: number;
  delivery_address: string;
  exceeds_default_budget: boolean;
  requires_high_value_reconfirmation: boolean;
  high_value_threshold: number;
  message: string;
}

export interface OrderData {
  order_id: string;
  status: 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';
  total_amount: number;
  eta_minutes: number;
  delivery_address: string;
  confirmation_id: string;
  restaurant: { id: string; name: string; city: string; cuisine: string };
  items: {
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }[];
  created_at: string;
  updated_at: string;
}

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('twiggy_token');
}

export function setStoredToken(token: string | null) {
  if (typeof window === 'undefined') return;
  if (token) {
    localStorage.setItem('twiggy_token', token);
  } else {
    localStorage.removeItem('twiggy_token');
  }
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.error || `Request failed (${res.status})`);
  }
  return body as T;
}

export interface ChatStreamEvent {
  type: 'tool_call' | 'tool_result' | 'delta' | 'done' | 'cart' | 'error';
  name?: string;
  args?: Record<string, unknown>;
  result?: unknown;
  isError?: boolean;
  text?: string;
  cart?: CartData;
  metrics?: {
    toolCalls: number;
    latencyMs: number;
    inputTokens: number;
    outputTokens: number;
  };
}

export async function streamChat(
  message: string,
  history: { role: 'user' | 'assistant'; content: string }[],
  onEvent: (event: ChatStreamEvent) => void
) {
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}/api/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ message, history, stream: true }),
  });

  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Chat request failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n\n');
    buffer = lines.pop() ?? '';

    for (const chunk of lines) {
      const dataLine = chunk
        .split('\n')
        .find((l) => l.startsWith('data: '));
      if (!dataLine) continue;
      try {
        const parsed = JSON.parse(dataLine.slice(6)) as ChatStreamEvent;
        onEvent(parsed);
      } catch {
        // ignore malformed chunk
      }
    }
  }
}

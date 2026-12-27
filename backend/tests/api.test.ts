import assert from 'node:assert/strict';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:4000';

async function req<T>(path: string, options: RequestInit = {}, token?: string): Promise<{ status: number; data: T }> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers as Record<string, string> | undefined),
    },
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

async function run() {
  console.log(`Running API integration tests against ${BASE_URL}...`);

  // 1. Health
  const health = await req<{ status: string }>('/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');

  // 2. Eval token contract
  const evalRes = await req<{ token: string }>('/api/eval/token', {
    method: 'POST',
    body: JSON.stringify({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 500,
    }),
  });
  assert.equal(evalRes.status, 201);
  assert.ok(evalRes.data.token);
  const token = evalRes.data.token;

  // 3. Profile isolation check
  const prof = await req<{ user: { diet: string; allergens: string[]; city: string } }>(
    '/api/profile',
    {},
    token
  );
  assert.equal(prof.status, 200);
  assert.equal(prof.data.user.diet, 'veg');
  assert.deepEqual(prof.data.user.allergens, ['peanut']);

  // 4. Search restaurants
  const rests = await req<{ restaurants: { id: string; is_open: boolean }[] }>(
    '/api/restaurants?city=Bengaluru&open_only=true',
    {},
    token
  );
  assert.equal(rests.status, 200);
  assert.ok(rests.data.restaurants.length > 0);

  // 5. Get menu for R001
  const menu = await req<{
    dishes: { id: string; is_safe_for_user: boolean; veg_type: string }[];
  }>('/api/restaurants/R001/menu?safe_only=false', {}, token);
  assert.equal(menu.status, 200);
  assert.ok(menu.data.dishes.length > 0);

  // 6. Guardrail check: D0002 is nonveg in R001 — must be blocked for veg user
  const nonVegDish = menu.data.dishes.find((d) => d.veg_type === 'nonveg');
  if (nonVegDish) {
    const badAdd = await req<{ code: string }>(
      '/api/cart/items',
      { method: 'POST', body: JSON.stringify({ dish_id: nonVegDish.id, quantity: 1 }) },
      token
    );
    assert.equal(badAdd.status, 400);
    assert.equal(badAdd.data.code, 'DIET_VIOLATION');
  }

  // 7. Add safe dish D0001 (Mysore Masala Dosa, veg, no allergens)
  const addOk = await req<{ total_amount: number; item_count: number }>(
    '/api/cart/items',
    { method: 'POST', body: JSON.stringify({ dish_id: 'D0001', quantity: 1 }) },
    token
  );
  assert.equal(addOk.status, 200);
  assert.equal(addOk.data.item_count, 1);

  // 8. Place order without confirmation_id must fail
  const noConf = await req<{ error: string }>(
    '/api/orders',
    { method: 'POST', body: JSON.stringify({}) },
    token
  );
  assert.equal(noConf.status, 400);

  // 9. Preview order -> Place order -> Track -> Cancel
  const preview = await req<{ confirmation_id: string }>(
    '/api/orders/preview',
    { method: 'POST' },
    token
  );
  assert.equal(preview.status, 200);
  assert.ok(preview.data.confirmation_id);

  const placed = await req<{ order_id: string; status: string }>(
    '/api/orders',
    {
      method: 'POST',
      body: JSON.stringify({ confirmation_id: preview.data.confirmation_id }),
    },
    token
  );
  assert.equal(placed.status, 201);
  assert.equal(placed.data.status, 'PLACED');

  const tracked = await req<{ order_id: string }>(
    `/api/orders/${placed.data.order_id}`,
    {},
    token
  );
  assert.equal(tracked.status, 200);

  const cancelled = await req<{ status: string }>(
    `/api/orders/${placed.data.order_id}/cancel`,
    { method: 'POST' },
    token
  );
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.data.status, 'CANCELLED');

  console.log('All API integration tests passed!');
}

run().catch((err) => {
  console.error('API test failed:', err);
  process.exit(1);
});

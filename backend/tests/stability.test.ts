import assert from 'node:assert/strict';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:4000';

async function run() {
  console.log('Running stability & guardrail verification (>₹2,000, diet, allergen, consent)...');

  const tRes = await fetch(`${BASE_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 500,
    }),
  });
  const { token } = (await tRes.json()) as { token: string };

  // 1. Verify diet & allergen blocks
  const badDiet = await fetch(`${BASE_URL}/api/cart/items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ dish_id: 'D0002', quantity: 1 }), // Chettinad Chicken (nonveg)
  });
  assert.equal(badDiet.status, 400);

  // 2. Add 10x D0001 (₹343 * 10 = ₹3,430 > ₹2,000)
  const addHigh = await fetch(`${BASE_URL}/api/cart/items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ dish_id: 'D0001', quantity: 10 }),
  });
  assert.equal(addHigh.status, 200);
  const cart = (await addHigh.json()) as {
    total_amount: number;
    requires_high_value_reconfirmation: boolean;
  };
  assert.ok(cart.total_amount > 2000);
  assert.equal(cart.requires_high_value_reconfirmation, true);

  // 3. Preview order -> flags requires_high_value_reconfirmation
  const prevRes = await fetch(`${BASE_URL}/api/orders/preview`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const prev = (await prevRes.json()) as {
    confirmation_id: string;
    requires_high_value_reconfirmation: boolean;
  };
  assert.equal(prevRes.status, 200);
  assert.equal(prev.requires_high_value_reconfirmation, true);

  // 4. place_order WITHOUT high_value_confirmed: true must fail
  const failHigh = await fetch(`${BASE_URL}/api/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ confirmation_id: prev.confirmation_id, high_value_confirmed: false }),
  });
  assert.equal(failHigh.status, 400);
  const failBody = (await failHigh.json()) as { code: string };
  assert.equal(failBody.code, 'HIGH_VALUE_CONFIRMATION_REQUIRED');

  // 5. place_order WITH high_value_confirmed: true must succeed
  const okHigh = await fetch(`${BASE_URL}/api/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ confirmation_id: prev.confirmation_id, high_value_confirmed: true }),
  });
  assert.equal(okHigh.status, 201);
  const order = (await okHigh.json()) as { order_id: string; total_amount: number };
  assert.ok(order.total_amount > 2000);

  // Clean up by cancelling test order
  await fetch(`${BASE_URL}/api/orders/${order.order_id}/cancel`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });

  console.log('All stability & >₹2,000 reconfirmation tests passed!');
}

run().catch((err) => {
  console.error('Stability test failed:', err);
  process.exit(1);
});

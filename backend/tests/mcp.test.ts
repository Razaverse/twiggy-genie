import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const BASE_URL = process.env.TEST_BASE_URL || 'http://localhost:4000';

const REQUIRED_TOOLS = [
  'search_restaurants',
  'get_menu',
  'add_to_cart',
  'view_cart',
  'preview_order',
  'place_order',
  'track_order',
  'cancel_order',
];

async function run() {
  console.log(`Testing MCP server at ${BASE_URL}/mcp with official MCP Client...`);

  const tokenRes = await fetch(`${BASE_URL}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 500,
    }),
  });
  const { token } = (await tokenRes.json()) as { token: string };
  assert.ok(token, 'Expected token from /api/eval/token');

  const transport = new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });

  const client = new Client({ name: 'twiggy-mcp-test-client', version: '1.0.0' });
  await client.connect(transport);

  try {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const reqTool of REQUIRED_TOOLS) {
      assert.ok(names.includes(reqTool), `Missing required MCP tool: ${reqTool}`);
    }
    console.log('Verified all 8 MCP tools:', names.join(', '));

    // Call search_restaurants
    const searchRes = await client.callTool({
      name: 'search_restaurants',
      arguments: { city: 'Bengaluru', limit: 3 },
    });
    assert.ok(!searchRes.isError);

    // Call get_menu on R001
    const menuRes = await client.callTool({
      name: 'get_menu',
      arguments: { restaurant_id: 'R001' },
    });
    assert.ok(!menuRes.isError);

    // Call add_to_cart with D0001
    const addRes = await client.callTool({
      name: 'add_to_cart',
      arguments: { dish_id: 'D0001', quantity: 1 },
    });
    assert.ok(!addRes.isError);

    // Call view_cart
    const cartRes = await client.callTool({
      name: 'view_cart',
      arguments: {},
    });
    assert.ok(!cartRes.isError);

    // Invalid confirmation_id must fail
    const badPlace = await client.callTool({
      name: 'place_order',
      arguments: { confirmation_id: 'invalid-id' },
    });
    assert.equal(badPlace.isError, true);

    // Call preview_order -> place_order -> track_order -> cancel_order
    const previewRes = await client.callTool({
      name: 'preview_order',
      arguments: {},
    });
    assert.ok(!previewRes.isError);
    const previewData = JSON.parse(
      (previewRes.content as Array<{ text: string }>)[0].text
    ) as { confirmation_id: string };
    assert.ok(previewData.confirmation_id);

    const placeRes = await client.callTool({
      name: 'place_order',
      arguments: { confirmation_id: previewData.confirmation_id },
    });
    assert.ok(!placeRes.isError);
    const orderData = JSON.parse(
      (placeRes.content as Array<{ text: string }>)[0].text
    ) as { order_id: string; status: string };
    assert.equal(orderData.status, 'PLACED');

    const trackRes = await client.callTool({
      name: 'track_order',
      arguments: { order_id: orderData.order_id },
    });
    assert.ok(!trackRes.isError);

    const cancelRes = await client.callTool({
      name: 'cancel_order',
      arguments: { order_id: orderData.order_id },
    });
    assert.ok(!cancelRes.isError);

    console.log('All MCP client end-to-end tests passed!');
  } finally {
    await client.close();
  }
}

run().catch((err) => {
  console.error('MCP client test failed:', err);
  process.exit(1);
});

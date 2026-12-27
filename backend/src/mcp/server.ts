import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { User } from '@prisma/client';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { resolveUserFromAuthHeader } from '../lib/auth.js';
import {
  CommerceError,
  addToCart,
  cancelOrder,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from '../services/commerce.js';

function toolResult(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  };
}

function toolError(err: unknown) {
  const payload =
    err instanceof CommerceError
      ? { error: err.message, code: err.code, details: err.details }
      : { error: err instanceof Error ? err.message : 'Unknown error' };
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
  };
}

export function createUserMcpServer(user: User): McpServer {
  const server = new McpServer({
    name: 'twiggy-genie-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'search_restaurants',
    {
      title: 'Search Restaurants',
      description:
        'Search open restaurants filtered by city, cuisine, dish/name query, max price, min rating, or max delivery ETA. Automatically respects the authenticated user diet and allergen profile.',
      inputSchema: {
        city: z.string().optional().describe('City name (e.g. Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune). Defaults to user city.'),
        cuisine: z.string().optional().describe('Cuisine filter (e.g. South Indian, North Indian, Biryani, Chinese, Healthy, Street Food, Seafood, Desserts).'),
        query: z.string().optional().describe('Search keyword for restaurant name or cuisine.'),
        max_price: z.number().positive().optional().describe('Maximum dish price in INR.'),
        min_rating: z.number().min(1).max(5).optional().describe('Minimum restaurant rating (1-5).'),
        max_eta_minutes: z.number().positive().optional().describe('Maximum delivery ETA in minutes.'),
        open_only: z.boolean().optional().default(true).describe('Whether to only return open restaurants (default true).'),
        limit: z.number().int().min(1).max(50).optional().default(10).describe('Max results to return.'),
      },
    },
    async (args) => {
      try {
        const res = await searchRestaurants(user, args);
        return toolResult(res);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'get_menu',
    {
      title: 'Get Restaurant Menu',
      description:
        'Get the menu of a specific restaurant by restaurant_id (e.g. R001). Filters dishes by price, spice level, or query, and flags/filters diet and allergen safety.',
      inputSchema: {
        restaurant_id: z.string().min(1).describe('Restaurant ID (e.g. R001).'),
        query: z.string().optional().describe('Filter dishes by name substring.'),
        max_price: z.number().positive().optional().describe('Maximum dish price in INR.'),
        max_spice_level: z.number().int().min(1).max(5).optional().describe('Maximum spice level (1-5).'),
        min_spice_level: z.number().int().min(1).max(5).optional().describe('Minimum spice level (1-5).'),
        safe_only: z.boolean().optional().default(true).describe('Only return dishes safe for the user diet and allergens (default true).'),
      },
    },
    async (args) => {
      try {
        const res = await getMenu(user, args);
        return toolResult(res);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'add_to_cart',
    {
      title: 'Add Dish to Cart',
      description:
        'Add a dish to the user cart by dish_id (e.g. D0001). Enforces open-restaurant, diet, and allergen guardrails in backend code.',
      inputSchema: {
        dish_id: z.string().min(1).describe('Dish ID (e.g. D0001).'),
        quantity: z.number().int().min(1).max(20).optional().default(1).describe('Quantity to add (1-20).'),
        replace_cart: z.boolean().optional().default(false).describe('If true, clears existing items from a different restaurant before adding.'),
      },
    },
    async (args) => {
      try {
        const res = await addToCart(user, args.dish_id, args.quantity, args.replace_cart);
        return toolResult(res);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'view_cart',
    {
      title: 'View Cart',
      description: 'View the current user cart, subtotal, estimated ETA, and budget warnings.',
      inputSchema: {},
    },
    async () => {
      try {
        const res = await viewCart(user);
        return toolResult(res);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'preview_order',
    {
      title: 'Preview Order',
      description:
        'Generate an order preview and a short-lived confirmation_id. Must be called before place_order. Flags if total exceeds ₹2,000.',
      inputSchema: {},
    },
    async () => {
      try {
        const res = await previewOrder(user);
        return toolResult(res);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'place_order',
    {
      title: 'Place Order',
      description:
        'Place the order using a valid, unexpired confirmation_id returned by preview_order. For orders above ₹2,000, high_value_confirmed must be true after explicit user reconfirmation.',
      inputSchema: {
        confirmation_id: z.string().min(1).describe('The confirmation_id returned by preview_order.'),
        high_value_confirmed: z.boolean().optional().default(false).describe('Must be true when order total exceeds ₹2,000.'),
      },
    },
    async (args) => {
      try {
        const res = await placeOrder(user, args.confirmation_id, args.high_value_confirmed);
        return toolResult(res);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'track_order',
    {
      title: 'Track Order',
      description: 'Track the status and ETA of an order by order_id, or the user most recent order if omitted.',
      inputSchema: {
        order_id: z.string().optional().describe('Order ID to track. Omit to track the latest order.'),
      },
    },
    async (args) => {
      try {
        const res = await trackOrder(user, args.order_id);
        return toolResult(res);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'cancel_order',
    {
      title: 'Cancel Order',
      description: 'Cancel an order if it has not yet gone out for delivery or been delivered.',
      inputSchema: {
        order_id: z.string().min(1).describe('Order ID to cancel.'),
      },
    },
    async (args) => {
      try {
        const res = await cancelOrder(user, args.order_id);
        return toolResult(res);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  return server;
}

export async function handleMcpRequest(req: Request, res: Response) {
  const user = await resolveUserFromAuthHeader(req.headers.authorization);
  if (!user) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: Bearer token required' },
      id: null,
    });
    return;
  }

  // Stateless Streamable HTTP transport per request
  if (req.method === 'GET' || req.method === 'DELETE') {
    res.status(405).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed in stateless MCP mode; use POST /mcp' },
      id: null,
    });
    return;
  }

  const server = createUserMcpServer(user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  res.on('close', () => {
    void transport.close();
    void server.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('MCP transport error:', err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal MCP server error' },
        id: null,
      });
    }
  }
}

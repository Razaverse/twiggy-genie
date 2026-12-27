import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAuth, resolveUserFromAuthHeader } from '../lib/auth.js';
import {
  CommerceError,
  addToCart,
  cancelOrder,
  clearCart,
  getMenu,
  listOrders,
  placeOrder,
  previewOrder,
  searchDishes,
  searchRestaurants,
  trackOrder,
  updateCartItemQuantity,
  viewCart,
} from '../services/commerce.js';
import { orderSimulator, type OrderUpdateEvent } from '../services/orderSimulator.js';

export const commerceRouter = Router();

function handleError(res: Response, err: unknown) {
  if (err instanceof CommerceError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code, details: err.details });
    return;
  }
  console.error('Commerce route error:', err);
  res.status(500).json({ error: 'Internal server error' });
}

commerceRouter.get('/restaurants', requireAuth, async (req: Request, res: Response) => {
  try {
    const q = req.query;
    const result = await searchRestaurants(req.user!, {
      city: typeof q.city === 'string' ? q.city : undefined,
      cuisine: typeof q.cuisine === 'string' ? q.cuisine : undefined,
      query: typeof q.query === 'string' ? q.query : undefined,
      max_price: q.max_price ? Number(q.max_price) : undefined,
      min_rating: q.min_rating ? Number(q.min_rating) : undefined,
      max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
      open_only: q.open_only !== undefined ? q.open_only === 'true' : true,
      diet: typeof q.diet === 'string' ? q.diet : undefined,
      limit: q.limit ? Number(q.limit) : undefined,
    });
    res.json(result);
  } catch (err) {
    handleError(res, err);
  }
});

commerceRouter.get('/dishes/search', requireAuth, async (req: Request, res: Response) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const city = typeof req.query.city === 'string' ? req.query.city : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    const result = await searchDishes(req.user!, { q, city, limit });
    res.json(result);
  } catch (err) {
    handleError(res, err);
  }
});

commerceRouter.get('/restaurants/:id/menu', requireAuth, async (req: Request, res: Response) => {
  try {
    const q = req.query;
    const result = await getMenu(req.user!, {
      restaurant_id: String(req.params.id),
      query: typeof q.query === 'string' ? q.query : undefined,
      max_price: q.max_price ? Number(q.max_price) : undefined,
      max_spice_level: q.max_spice_level ? Number(q.max_spice_level) : undefined,
      min_spice_level: q.min_spice_level ? Number(q.min_spice_level) : undefined,
      safe_only: q.safe_only !== undefined ? q.safe_only === 'true' : false,
    });
    res.json(result);
  } catch (err) {
    handleError(res, err);
  }
});

commerceRouter.get('/cart', requireAuth, async (req: Request, res: Response) => {
  try {
    const cart = await viewCart(req.user!);
    res.json(cart);
  } catch (err) {
    handleError(res, err);
  }
});

const addCartSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(20).default(1),
  replace_cart: z.boolean().default(false),
});

commerceRouter.post('/cart/items', requireAuth, async (req: Request, res: Response) => {
  try {
    const parsed = addCartSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid cart item payload', details: parsed.error.flatten() });
      return;
    }
    const cart = await addToCart(
      req.user!,
      parsed.data.dish_id,
      parsed.data.quantity,
      parsed.data.replace_cart
    );
    res.json(cart);
  } catch (err) {
    handleError(res, err);
  }
});

commerceRouter.patch('/cart/items/:dishId', requireAuth, async (req: Request, res: Response) => {
  try {
    const quantity = Number(req.body?.quantity);
    const cart = await updateCartItemQuantity(req.user!, String(req.params.dishId), quantity);
    res.json(cart);
  } catch (err) {
    handleError(res, err);
  }
});

commerceRouter.delete('/cart', requireAuth, async (req: Request, res: Response) => {
  try {
    const cart = await clearCart(req.user!);
    res.json(cart);
  } catch (err) {
    handleError(res, err);
  }
});

commerceRouter.post('/orders/preview', requireAuth, async (req: Request, res: Response) => {
  try {
    const preview = await previewOrder(req.user!);
    res.json(preview);
  } catch (err) {
    handleError(res, err);
  }
});

const placeOrderSchema = z.object({
  confirmation_id: z.string().min(1),
  high_value_confirmed: z.boolean().default(false),
});

commerceRouter.post('/orders', requireAuth, async (req: Request, res: Response) => {
  try {
    const parsed = placeOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'confirmation_id is required', details: parsed.error.flatten() });
      return;
    }
    const order = await placeOrder(
      req.user!,
      parsed.data.confirmation_id,
      parsed.data.high_value_confirmed
    );
    res.status(201).json(order);
  } catch (err) {
    handleError(res, err);
  }
});

commerceRouter.get('/orders', requireAuth, async (req: Request, res: Response) => {
  try {
    const orders = await listOrders(req.user!);
    res.json({ orders });
  } catch (err) {
    handleError(res, err);
  }
});

// SSE endpoint for live order updates (supports ?token=... for EventSource compatibility)
commerceRouter.get('/orders/stream', async (req, res) => {
  const tokenParam = typeof req.query.token === 'string' ? `Bearer ${req.query.token}` : undefined;
  const user = await resolveUserFromAuthHeader(req.headers.authorization ?? tokenParam);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const onUpdate = (event: OrderUpdateEvent) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  orderSimulator.on(`user:${user.id}`, onUpdate);

  const heartbeat = setInterval(() => {
    res.write(': ping\n\n');
  }, 15000);

  req.on('close', () => {
    clearInterval(heartbeat);
    orderSimulator.off(`user:${user.id}`, onUpdate);
  });
});

commerceRouter.get('/orders/:id', requireAuth, async (req: Request, res: Response) => {
  try {
    const order = await trackOrder(req.user!, String(req.params.id));
    res.json(order);
  } catch (err) {
    handleError(res, err);
  }
});

commerceRouter.post('/orders/:id/cancel', requireAuth, async (req: Request, res: Response) => {
  try {
    const order = await cancelOrder(req.user!, String(req.params.id));
    res.json(order);
  } catch (err) {
    handleError(res, err);
  }
});

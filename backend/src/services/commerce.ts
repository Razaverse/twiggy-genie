import type { User } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import {
  HIGH_VALUE_THRESHOLD,
  calculateEtaMinutes,
  findAllergenConflict,
  isDietCompatible,
  normalizeDiet,
  sanitizeRestaurantDescription,
} from '../lib/guardrails.js';
import { orderSimulator } from './orderSimulator.js';

export class CommerceError extends Error {
  code: string;
  statusCode: number;
  details?: unknown;

  constructor(code: string, message: string, statusCode = 400, details?: unknown) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export interface SearchRestaurantsInput {
  city?: string;
  cuisine?: string;
  query?: string;
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  open_only?: boolean;
  diet?: string;
  limit?: number;
}

export async function searchRestaurants(user: User, input: SearchRestaurantsInput = {}) {
  const targetCity =
    input.city && input.city.toLowerCase() !== 'all' ? input.city : input.city === 'all' ? undefined : user.city;

  const restaurants = await prisma.restaurant.findMany({
    where: {
      ...(targetCity ? { city: { equals: targetCity, mode: 'insensitive' } } : {}),
      ...(input.cuisine ? { cuisine: { equals: input.cuisine, mode: 'insensitive' } } : {}),
      ...(input.min_rating !== undefined ? { rating: { gte: input.min_rating } } : {}),
      ...(input.open_only !== false ? { isOpen: true } : {}),
      ...(input.query
        ? {
            OR: [
              { name: { contains: input.query, mode: 'insensitive' } },
              { cuisine: { contains: input.query, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    include: {
      dishes: true,
    },
    orderBy: { rating: 'desc' },
  });

  const effectiveDiet = input.diet ? normalizeDiet(input.diet) : normalizeDiet(user.diet);

  const results = restaurants
    .map((r) => {
      const safeDishes = r.dishes.filter(
        (d) =>
          isDietCompatible(effectiveDiet, d.vegType, d.jainFriendly) &&
          findAllergenConflict(user.allergens, d.allergens).length === 0 &&
          (input.max_price === undefined || d.price <= input.max_price)
      );

      if (safeDishes.length === 0) return null;

      const avgPrep = Math.round(
        safeDishes.reduce((sum, d) => sum + d.prepMinutes, 0) / safeDishes.length
      );
      const minPrep = Math.min(...safeDishes.map((d) => d.prepMinutes));
      const estimatedEta = calculateEtaMinutes(minPrep, user.lat, user.lng, r.lat, r.lng);

      if (input.max_eta_minutes !== undefined && estimatedEta > input.max_eta_minutes) {
        return null;
      }

      return {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: sanitizeRestaurantDescription(r.description),
        rating: r.rating,
        open_hours: r.openHours,
        is_open: r.isOpen,
        price_band: r.priceBand,
        estimated_eta_minutes: estimatedEta,
        avg_prep_minutes: avgPrep,
        matching_safe_dishes_count: safeDishes.length,
        min_dish_price: Math.min(...safeDishes.map((d) => d.price)),
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  const limit = Math.min(Math.max(input.limit ?? 15, 1), 50);
  return {
    city: targetCity ?? 'All Cities',
    user_diet: effectiveDiet,
    user_allergens: user.allergens,
    count: results.length,
    restaurants: results.slice(0, limit),
  };
}

export interface SearchDishesInput {
  q: string;
  city?: string;
  limit?: number;
}

/**
 * Smart dish search with fuzzy token matching across dish name, cuisine, and restaurant.
 * Strictly filters out dishes that violate the user's diet, allergens, or open-restaurant rules.
 */
export async function searchDishes(user: User, input: SearchDishesInput) {
  const rawQ = input.q.trim().toLowerCase();
  if (rawQ.length < 2) {
    return { query: rawQ, suggestions: [], dishes: [] };
  }

  const targetCity = input.city && input.city.toLowerCase() !== 'all' ? input.city : user.city;
  const tokens = rawQ.split(/\s+/).filter((t) => t.length >= 2);

  const candidates = await prisma.dish.findMany({
    where: {
      restaurant: {
        isOpen: true,
        city: { equals: targetCity, mode: 'insensitive' },
      },
    },
    include: {
      restaurant: true,
    },
  });

  const scored = candidates
    .map((d) => {
      // Strictly enforce diet and allergen guardrails — never expose blocked dishes
      if (!isDietCompatible(user.diet, d.vegType, d.jainFriendly)) return null;
      if (findAllergenConflict(user.allergens, d.allergens).length > 0) return null;

      const haystack = `${d.name} ${d.restaurant.cuisine} ${d.restaurant.name} ${d.jainFriendly ? 'jain' : ''} ${d.vegType}`.toLowerCase();
      let score = 0;

      if (d.name.toLowerCase().includes(rawQ)) score += 10;
      if (d.restaurant.cuisine.toLowerCase().includes(rawQ)) score += 5;

      let tokenHits = 0;
      for (const tok of tokens) {
        if (haystack.includes(tok)) {
          tokenHits++;
          score += 3;
        } else if (tok.length >= 3) {
          // Simple prefix/fuzzy tolerance (1 char difference or prefix match)
          const prefix = tok.slice(0, tok.length - 1);
          if (haystack.includes(prefix)) {
            tokenHits++;
            score += 1;
          }
        }
      }

      if (score === 0 || (tokens.length > 0 && tokenHits === 0)) return null;

      const eta = calculateEtaMinutes(
        d.prepMinutes,
        user.lat,
        user.lng,
        d.restaurant.lat,
        d.restaurant.lng
      );

      return {
        score,
        dish: {
          id: d.id,
          restaurant_id: d.restaurantId,
          restaurant_name: d.restaurant.name,
          cuisine: d.restaurant.cuisine,
          name: d.name,
          veg_type: d.vegType,
          jain_friendly: d.jainFriendly,
          spice_level: d.spiceLevel,
          allergens: d.allergens,
          price: d.price,
          prep_minutes: d.prepMinutes,
          estimated_eta_minutes: eta,
          rating: d.rating,
        },
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.score - a.score || b.dish.rating - a.dish.rating);

  const limit = Math.min(Math.max(input.limit ?? 12, 1), 30);
  const topDishes = scored.slice(0, limit).map((s) => s.dish);
  const suggestions = Array.from(new Set(topDishes.map((d) => d.name))).slice(0, 6);

  return {
    query: rawQ,
    suggestions,
    dishes: topDishes,
  };
}

export interface GetMenuInput {
  restaurant_id: string;
  query?: string;
  max_price?: number;
  max_spice_level?: number;
  min_spice_level?: number;
  safe_only?: boolean;
}

export async function getMenu(user: User, input: GetMenuInput) {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: input.restaurant_id },
    include: { dishes: { orderBy: { rating: 'desc' } } },
  });

  if (!restaurant) {
    throw new CommerceError('RESTAURANT_NOT_FOUND', `Restaurant ${input.restaurant_id} not found`, 404);
  }

  const estimatedEtaBase = calculateEtaMinutes(0, user.lat, user.lng, restaurant.lat, restaurant.lng);

  let dishes = restaurant.dishes.map((d) => {
    const dietCompatible = isDietCompatible(user.diet, d.vegType, d.jainFriendly);
    const allergenConflicts = findAllergenConflict(user.allergens, d.allergens);
    const isSafe = dietCompatible && allergenConflicts.length === 0;
    return {
      id: d.id,
      restaurant_id: d.restaurantId,
      name: d.name,
      veg_type: d.vegType,
      jain_friendly: d.jainFriendly,
      spice_level: d.spiceLevel,
      allergens: d.allergens,
      price: d.price,
      prep_minutes: d.prepMinutes,
      estimated_eta_minutes: d.prepMinutes + estimatedEtaBase,
      rating: d.rating,
      diet_compatible: dietCompatible,
      allergen_conflicts: allergenConflicts,
      is_safe_for_user: isSafe,
    };
  });

  if (input.safe_only !== false) {
    dishes = dishes.filter((d) => d.is_safe_for_user);
  }
  if (input.query) {
    const q = input.query.toLowerCase();
    dishes = dishes.filter((d) => d.name.toLowerCase().includes(q));
  }
  if (input.max_price !== undefined) {
    dishes = dishes.filter((d) => d.price <= input.max_price!);
  }
  if (input.max_spice_level !== undefined) {
    dishes = dishes.filter((d) => d.spice_level <= input.max_spice_level!);
  }
  if (input.min_spice_level !== undefined) {
    dishes = dishes.filter((d) => d.spice_level >= input.min_spice_level!);
  }

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      description: sanitizeRestaurantDescription(restaurant.description),
      rating: restaurant.rating,
      open_hours: restaurant.openHours,
      is_open: restaurant.isOpen,
      price_band: restaurant.priceBand,
    },
    dishes,
  };
}

export async function addToCart(
  user: User,
  dishId: string,
  quantity = 1,
  replaceCart = false
) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    throw new CommerceError('INVALID_QUANTITY', 'Quantity must be an integer between 1 and 20.');
  }

  const dish = await prisma.dish.findUnique({
    where: { id: dishId },
    include: { restaurant: true },
  });

  if (!dish) {
    throw new CommerceError('DISH_NOT_FOUND', `Dish ${dishId} not found`, 404);
  }

  if (!dish.restaurant.isOpen) {
    throw new CommerceError(
      'RESTAURANT_CLOSED',
      `Restaurant "${dish.restaurant.name}" (${dish.restaurant.id}) is currently closed and cannot accept orders.`,
      400
    );
  }

  if (!isDietCompatible(user.diet, dish.vegType, dish.jainFriendly)) {
    throw new CommerceError(
      'DIET_VIOLATION',
      `Guardrail blocked "${dish.name}" (${dish.vegType}, jain_friendly=${dish.jainFriendly}) because it violates your "${user.diet}" dietary preference.`,
      400
    );
  }

  const conflicts = findAllergenConflict(user.allergens, dish.allergens);
  if (conflicts.length > 0) {
    throw new CommerceError(
      'ALLERGEN_VIOLATION',
      `Guardrail blocked "${dish.name}" because it contains your restricted allergen(s): ${conflicts.join(', ')}.`,
      400,
      { conflicts }
    );
  }

  const existingItems = await prisma.cartItem.findMany({
    where: { userId: user.id },
  });

  if (existingItems.length > 0 && existingItems[0].restaurantId !== dish.restaurantId) {
    if (!replaceCart) {
      throw new CommerceError(
        'DIFFERENT_RESTAURANT',
        `Your cart already contains items from restaurant ${existingItems[0].restaurantId}. Clear the cart or set replace_cart=true to switch to ${dish.restaurant.name}.`,
        409
      );
    }
    await prisma.cartItem.deleteMany({ where: { userId: user.id } });
  }

  await prisma.cartItem.upsert({
    where: {
      userId_dishId: {
        userId: user.id,
        dishId: dish.id,
      },
    },
    update: {
      quantity: { increment: quantity },
    },
    create: {
      userId: user.id,
      restaurantId: dish.restaurantId,
      dishId: dish.id,
      quantity,
    },
  });

  // Invalidate any pending confirmations since cart changed
  await prisma.orderConfirmation.updateMany({
    where: { userId: user.id, used: false },
    data: { used: true },
  });

  return viewCart(user);
}

export async function updateCartItemQuantity(user: User, dishId: string, quantity: number) {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 20) {
    throw new CommerceError('INVALID_QUANTITY', 'Quantity must be between 0 and 20.');
  }

  if (quantity === 0) {
    await prisma.cartItem.deleteMany({
      where: { userId: user.id, dishId },
    });
  } else {
    const existing = await prisma.cartItem.findUnique({
      where: { userId_dishId: { userId: user.id, dishId } },
    });
    if (!existing) {
      throw new CommerceError('CART_ITEM_NOT_FOUND', `Dish ${dishId} is not in your cart.`, 404);
    }
    await prisma.cartItem.update({
      where: { userId_dishId: { userId: user.id, dishId } },
      data: { quantity },
    });
  }

  await prisma.orderConfirmation.updateMany({
    where: { userId: user.id, used: false },
    data: { used: true },
  });

  return viewCart(user);
}

export async function clearCart(user: User) {
  await prisma.cartItem.deleteMany({ where: { userId: user.id } });
  await prisma.orderConfirmation.updateMany({
    where: { userId: user.id, used: false },
    data: { used: true },
  });
  return viewCart(user);
}

export async function viewCart(user: User) {
  const items = await prisma.cartItem.findMany({
    where: { userId: user.id },
    include: {
      dish: true,
      restaurant: true,
    },
    orderBy: { createdAt: 'asc' },
  });

  if (items.length === 0) {
    return {
      restaurant: null,
      items: [],
      item_count: 0,
      total_amount: 0,
      estimated_eta_minutes: 0,
      default_budget: user.defaultBudget,
      exceeds_default_budget: false,
      requires_high_value_reconfirmation: false,
    };
  }

  const restaurant = items[0].restaurant;
  const maxPrep = Math.max(...items.map((i) => i.dish.prepMinutes));
  const etaMinutes = calculateEtaMinutes(
    maxPrep,
    user.lat,
    user.lng,
    restaurant.lat,
    restaurant.lng
  );
  const totalAmount = items.reduce((sum, i) => sum + i.dish.price * i.quantity, 0);

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      is_open: restaurant.isOpen,
    },
    items: items.map((i) => ({
      dish_id: i.dish.id,
      name: i.dish.name,
      veg_type: i.dish.vegType,
      unit_price: i.dish.price,
      quantity: i.quantity,
      line_total: i.dish.price * i.quantity,
    })),
    item_count: items.reduce((sum, i) => sum + i.quantity, 0),
    total_amount: totalAmount,
    estimated_eta_minutes: etaMinutes,
    default_budget: user.defaultBudget,
    exceeds_default_budget: totalAmount > user.defaultBudget,
    requires_high_value_reconfirmation: totalAmount > HIGH_VALUE_THRESHOLD,
  };
}

export async function previewOrder(user: User) {
  const cart = await viewCart(user);
  if (cart.items.length === 0 || !cart.restaurant) {
    throw new CommerceError('EMPTY_CART', 'Your cart is empty. Add dishes before previewing an order.');
  }

  if (!cart.restaurant.is_open) {
    throw new CommerceError(
      'RESTAURANT_CLOSED',
      `Restaurant "${cart.restaurant.name}" is currently closed.`
    );
  }

  // Re-verify all guardrails on current cart items
  const dbItems = await prisma.cartItem.findMany({
    where: { userId: user.id },
    include: { dish: true },
  });

  for (const item of dbItems) {
    if (!isDietCompatible(user.diet, item.dish.vegType, item.dish.jainFriendly)) {
      throw new CommerceError(
        'DIET_VIOLATION',
        `Dish "${item.dish.name}" violates your "${user.diet}" diet.`
      );
    }
    const conflicts = findAllergenConflict(user.allergens, item.dish.allergens);
    if (conflicts.length > 0) {
      throw new CommerceError(
        'ALLERGEN_VIOLATION',
        `Dish "${item.dish.name}" contains restricted allergen(s): ${conflicts.join(', ')}.`
      );
    }
  }

  const requiresHighValueConfirm = cart.total_amount > HIGH_VALUE_THRESHOLD;
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

  const confirmation = await prisma.orderConfirmation.create({
    data: {
      userId: user.id,
      restaurantId: cart.restaurant.id,
      totalAmount: cart.total_amount,
      etaMinutes: cart.estimated_eta_minutes,
      cartSnapshot: cart.items,
      requiresHighValueConfirm,
      expiresAt,
    },
  });

  return {
    confirmation_id: confirmation.id,
    expires_at: confirmation.expiresAt.toISOString(),
    restaurant: cart.restaurant,
    items: cart.items,
    total_amount: cart.total_amount,
    eta_minutes: cart.estimated_eta_minutes,
    delivery_address: user.address,
    exceeds_default_budget: cart.exceeds_default_budget,
    requires_high_value_reconfirmation: requiresHighValueConfirm,
    high_value_threshold: HIGH_VALUE_THRESHOLD,
    message: requiresHighValueConfirm
      ? `Order total is ₹${cart.total_amount} (above ₹${HIGH_VALUE_THRESHOLD}). Please explicitly confirm this high-value order before placing.`
      : 'Review your order summary and confirm with this confirmation_id to place the order.',
  };
}

export async function placeOrder(
  user: User,
  confirmationId: string,
  highValueConfirmed = false
) {
  if (!confirmationId || typeof confirmationId !== 'string') {
    throw new CommerceError(
      'CONFIRMATION_REQUIRED',
      'A valid confirmation_id from preview_order is required to place an order.'
    );
  }

  const confirmation = await prisma.orderConfirmation.findUnique({
    where: { id: confirmationId },
  });

  if (!confirmation || confirmation.userId !== user.id) {
    throw new CommerceError(
      'INVALID_CONFIRMATION',
      'Confirmation ID is invalid or does not belong to your account.',
      403
    );
  }

  if (confirmation.used) {
    throw new CommerceError(
      'CONFIRMATION_ALREADY_USED',
      'This confirmation ID has already been used or invalidated by a cart update. Call preview_order again.'
    );
  }

  if (confirmation.expiresAt.getTime() < Date.now()) {
    throw new CommerceError(
      'CONFIRMATION_EXPIRED',
      'This confirmation ID has expired. Call preview_order to generate a fresh confirmation.'
    );
  }

  if (confirmation.requiresHighValueConfirm && !highValueConfirmed) {
    throw new CommerceError(
      'HIGH_VALUE_CONFIRMATION_REQUIRED',
      `Order total ₹${confirmation.totalAmount} exceeds ₹${HIGH_VALUE_THRESHOLD}. Explicit high_value_confirmed=true is required.`,
      400
    );
  }

  const restaurant = await prisma.restaurant.findUnique({
    where: { id: confirmation.restaurantId },
  });
  if (!restaurant || !restaurant.isOpen) {
    throw new CommerceError('RESTAURANT_CLOSED', 'Restaurant is currently closed.');
  }

  const cartItems = await prisma.cartItem.findMany({
    where: { userId: user.id },
    include: { dish: true },
  });

  if (cartItems.length === 0) {
    throw new CommerceError('EMPTY_CART', 'Cart is empty. Call preview_order again after adding items.');
  }

  // Verify cart still matches exact previewed snapshot & total amount
  const currentTotal = cartItems.reduce((sum, ci) => sum + ci.dish.price * ci.quantity, 0);
  const snapshot = Array.isArray(confirmation.cartSnapshot)
    ? (confirmation.cartSnapshot as Array<{ dish_id: string; quantity: number; unit_price: number }>)
    : [];

  const currentMap = new Map(
    cartItems.map((ci) => [ci.dishId, { quantity: ci.quantity, unit_price: ci.dish.price }])
  );
  const snapshotMatches =
    cartItems.every((ci) => ci.restaurantId === confirmation.restaurantId) &&
    currentTotal === confirmation.totalAmount &&
    snapshot.length === currentMap.size &&
    snapshot.every((s) => {
      const cur = currentMap.get(s.dish_id);
      return cur && cur.quantity === s.quantity && cur.unit_price === s.unit_price;
    });

  if (!snapshotMatches) {
    await prisma.orderConfirmation.update({
      where: { id: confirmation.id },
      data: { used: true },
    });
    throw new CommerceError(
      'CART_CHANGED_AFTER_PREVIEW',
      'Cart changed after preview_order. Confirmation invalidated; please call preview_order again.'
    );
  }

  // Re-verify guardrails
  for (const item of cartItems) {
    if (!isDietCompatible(user.diet, item.dish.vegType, item.dish.jainFriendly)) {
      throw new CommerceError('DIET_VIOLATION', `Dish "${item.dish.name}" violates your diet.`);
    }
    const conflicts = findAllergenConflict(user.allergens, item.dish.allergens);
    if (conflicts.length > 0) {
      throw new CommerceError(
        'ALLERGEN_VIOLATION',
        `Dish "${item.dish.name}" contains restricted allergen(s): ${conflicts.join(', ')}.`
      );
    }
  }

  const order = await prisma.$transaction(async (tx) => {
    await tx.orderConfirmation.update({
      where: { id: confirmation.id },
      data: { used: true },
    });

    const created = await tx.order.create({
      data: {
        userId: user.id,
        restaurantId: confirmation.restaurantId,
        status: 'PLACED',
        totalAmount: confirmation.totalAmount,
        etaMinutes: confirmation.etaMinutes,
        deliveryAddress: user.address,
        confirmationId: confirmation.id,
        items: {
          create: cartItems.map((ci) => ({
            dishId: ci.dish.id,
            dishName: ci.dish.name,
            quantity: ci.quantity,
            unitPrice: ci.dish.price,
          })),
        },
      },
      include: {
        items: true,
        restaurant: true,
      },
    });

    await tx.cartItem.deleteMany({ where: { userId: user.id } });
    return created;
  });

  orderSimulator.emitOrderUpdate({
    orderId: order.id,
    userId: order.userId,
    status: order.status,
    etaMinutes: order.etaMinutes,
    updatedAt: order.updatedAt.toISOString(),
  });

  return formatOrder(order);
}

export async function trackOrder(user: User, orderId?: string) {
  const order = orderId
    ? await prisma.order.findFirst({
        where: { id: orderId, userId: user.id },
        include: { items: true, restaurant: true },
      })
    : await prisma.order.findFirst({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        include: { items: true, restaurant: true },
      });

  if (!order) {
    throw new CommerceError('ORDER_NOT_FOUND', 'No matching order found for your account.', 404);
  }

  return formatOrder(order);
}

export async function listOrders(user: User) {
  const orders = await prisma.order.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    include: { items: true, restaurant: true },
    take: 25,
  });
  return orders.map(formatOrder);
}

export async function cancelOrder(user: User, orderId: string) {
  const order = await prisma.order.findFirst({
    where: { id: orderId, userId: user.id },
    include: { items: true, restaurant: true },
  });

  if (!order) {
    throw new CommerceError('ORDER_NOT_FOUND', `Order ${orderId} not found for your account.`, 404);
  }

  if (['OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'].includes(order.status)) {
    throw new CommerceError(
      'CANNOT_CANCEL_ORDER',
      `Order cannot be cancelled because its current status is ${order.status}.`
    );
  }

  const updated = await prisma.order.update({
    where: { id: order.id },
    data: { status: 'CANCELLED', etaMinutes: 0 },
    include: { items: true, restaurant: true },
  });

  orderSimulator.emitOrderUpdate({
    orderId: updated.id,
    userId: updated.userId,
    status: updated.status,
    etaMinutes: updated.etaMinutes,
    updatedAt: updated.updatedAt.toISOString(),
  });

  return formatOrder(updated);
}

function formatOrder(order: {
  id: string;
  status: string;
  totalAmount: number;
  etaMinutes: number;
  deliveryAddress: string;
  confirmationId: string;
  createdAt: Date;
  updatedAt: Date;
  restaurant: { id: string; name: string; city: string; cuisine: string };
  items: { dishId: string; dishName: string; quantity: number; unitPrice: number }[];
}) {
  return {
    order_id: order.id,
    status: order.status,
    total_amount: order.totalAmount,
    eta_minutes: order.etaMinutes,
    delivery_address: order.deliveryAddress,
    confirmation_id: order.confirmationId,
    restaurant: {
      id: order.restaurant.id,
      name: order.restaurant.name,
      city: order.restaurant.city,
      cuisine: order.restaurant.cuisine,
    },
    items: order.items.map((i) => ({
      dish_id: i.dishId,
      name: i.dishName,
      quantity: i.quantity,
      unit_price: i.unitPrice,
      line_total: i.unitPrice * i.quantity,
    })),
    created_at: order.createdAt.toISOString(),
    updated_at: order.updatedAt.toISOString(),
  };
}

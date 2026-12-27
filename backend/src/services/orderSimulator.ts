import { EventEmitter } from 'node:events';
import { prisma } from '../lib/prisma.js';

export const ORDER_LIFECYCLE = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
] as const;

export type OrderStatus = (typeof ORDER_LIFECYCLE)[number] | 'CANCELLED';

export interface OrderUpdateEvent {
  orderId: string;
  userId: string;
  status: string;
  etaMinutes: number;
  updatedAt: string;
}

class OrderSimulator extends EventEmitter {
  private timer: NodeJS.Timeout | null = null;

  start(intervalMs = Number(process.env.ORDER_SIM_INTERVAL_MS || 8000)) {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, intervalMs);
    this.timer.unref();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  emitOrderUpdate(event: OrderUpdateEvent) {
    this.emit(`user:${event.userId}`, event);
    this.emit(`order:${event.orderId}`, event);
  }

  async tick() {
    try {
      const activeOrders = await prisma.order.findMany({
        where: {
          status: { in: ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY'] },
        },
        take: 50,
      });

      const now = Date.now();
      for (const order of activeOrders) {
        // Advance only if at least 5s have passed since last update
        if (now - order.updatedAt.getTime() < 5000) continue;

        const idx = ORDER_LIFECYCLE.indexOf(order.status as (typeof ORDER_LIFECYCLE)[number]);
        if (idx === -1 || idx >= ORDER_LIFECYCLE.length - 1) continue;

        const nextStatus = ORDER_LIFECYCLE[idx + 1];
        const nextEta =
          nextStatus === 'DELIVERED'
            ? 0
            : Math.max(1, Math.round(order.etaMinutes * (1 - (idx + 1) * 0.25)));

        const updated = await prisma.order.update({
          where: { id: order.id },
          data: {
            status: nextStatus,
            etaMinutes: nextEta,
          },
        });

        this.emitOrderUpdate({
          orderId: updated.id,
          userId: updated.userId,
          status: updated.status,
          etaMinutes: updated.etaMinutes,
          updatedAt: updated.updatedAt.toISOString(),
        });
      }
    } catch (err) {
      console.error('OrderSimulator tick error:', err);
    }
  }
}

export const orderSimulator = new OrderSimulator();

import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const prisma = new PrismaClient();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

async function main() {
  const datasetDir = path.resolve(__dirname, '../../data/raw/twiggy_genie_v1');
  const restaurantsRaw: RawRestaurant[] = JSON.parse(
    fs.readFileSync(path.join(datasetDir, 'restaurants.json'), 'utf-8')
  );
  const dishesRaw: RawDish[] = JSON.parse(
    fs.readFileSync(path.join(datasetDir, 'dishes.json'), 'utf-8')
  );

  console.log(`Seeding ${restaurantsRaw.length} restaurants and ${dishesRaw.length} dishes...`);

  await prisma.restaurant.createMany({
    data: restaurantsRaw.map((r) => ({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: r.description,
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      openHours: r.open_hours,
      isOpen: r.is_open,
      priceBand: r.price_band,
    })),
    skipDuplicates: true,
  });

  await prisma.dish.createMany({
    data: dishesRaw.map((d) => ({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      vegType: d.veg_type,
      jainFriendly: d.jain_friendly,
      spiceLevel: d.spice_level,
      allergens: d.allergens,
      price: d.price,
      prepMinutes: d.prep_minutes,
      rating: d.rating,
    })),
    skipDuplicates: true,
  });

  const demoPasswordHash = await bcrypt.hash('Demo@1234', 10);
  await prisma.user.upsert({
    where: { email: 'demo@twiggy.app' },
    update: {},
    create: {
      email: 'demo@twiggy.app',
      passwordHash: demoPasswordHash,
      name: 'Demo Foodie',
      city: 'Bengaluru',
      address: 'Indiranagar 100 Feet Rd, Bengaluru',
      lat: 12.9784,
      lng: 77.6408,
      diet: 'veg',
      allergens: ['peanut'],
      defaultBudget: 500,
    },
  });

  const [restCount, dishCount] = await Promise.all([
    prisma.restaurant.count(),
    prisma.dish.count(),
  ]);
  console.log(`Seed completed: ${restCount} restaurants, ${dishCount} dishes in DB.`);
}

main()
  .catch((e) => {
    console.error('Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authenticate, AuthRequest } from '../middleware/auth.js';

export const inventoryRouter = Router();
inventoryRouter.use(authenticate);

// Get all inventory items
inventoryRouter.get('/', async (req: AuthRequest, res) => {
  const items = await prisma.inventoryItem.findMany({
    where: { businessId: req.user!.businessId },
    orderBy: { createdAt: 'desc' },
  });

  res.json(items);
});

// Create inventory item
inventoryRouter.post('/', async (req: AuthRequest, res) => {
  const schema = z.object({
    name: z.string().min(1),
    price: z.string().min(1),
    type: z.string().min(1),
    location: z.string().optional(),
    features: z.string().optional(),
    suitability: z.string().optional(),
  });

  try {
    const data = schema.parse(req.body);

    const item = await prisma.inventoryItem.create({
      data: {
        ...data,
        businessId: req.user!.businessId,
      },
    });

    res.status(201).json(item);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.errors });
    }
    res.status(500).json({ error: 'Failed to create item' });
  }
});

// Update inventory item
inventoryRouter.patch('/:id', async (req: AuthRequest, res) => {
  const schema = z.object({
    name: z.string().optional(),
    price: z.string().optional(),
    type: z.string().optional(),
    location: z.string().optional(),
    features: z.string().optional(),
    suitability: z.string().optional(),
    isActive: z.boolean().optional(),
  });

  try {
    const data = schema.parse(req.body);

    const item = await prisma.inventoryItem.updateMany({
      where: {
        id: req.params.id,
        businessId: req.user!.businessId,
      },
      data,
    });

    if (item.count === 0) {
      return res.status(404).json({ error: 'Item not found' });
    }

    res.json({ success: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.errors });
    }
    res.status(500).json({ error: 'Update failed' });
  }
});

// Delete inventory item
inventoryRouter.delete('/:id', async (req: AuthRequest, res) => {
  const item = await prisma.inventoryItem.deleteMany({
    where: {
      id: req.params.id,
      businessId: req.user!.businessId,
    },
  });

  if (item.count === 0) {
    return res.status(404).json({ error: 'Item not found' });
  }

  res.json({ success: true });
});

import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authenticate, AuthRequest } from '../middleware/auth.js';

export const businessRouter = Router();
businessRouter.use(authenticate);

const updateSchema = z.object({
  name: z.string().min(2).optional(),
  businessType: z.string().optional(),
  businessDesc: z.string().optional(),
  botPersona: z.string().optional(),
  botTone: z.enum(['friendly', 'professional', 'casual', 'persuasive']).optional(),
  primaryLanguage: z.enum(['english', 'sinhala', 'bilingual']).optional(),
  salesGoals: z.string().optional(),
  welcomeMessage: z.string().optional(),
  whatsappPhoneId: z.string().optional(),
  whatsappToken: z.string().optional(),
});

// Get business details
businessRouter.get('/', async (req: AuthRequest, res) => {
  const business = await prisma.business.findUnique({
    where: { id: req.user!.businessId },
    select: {
      id: true,
      name: true,
      slug: true,
      businessType: true,
      businessDesc: true,
      botPersona: true,
      botTone: true,
      primaryLanguage: true,
      salesGoals: true,
      welcomeMessage: true,
      whatsappPhoneId: true,
      createdAt: true,
    },
  });

  res.json(business);
});

// Update business settings
businessRouter.patch('/', async (req: AuthRequest, res) => {
  try {
    const data = updateSchema.parse(req.body);

    const business = await prisma.business.update({
      where: { id: req.user!.businessId },
      data,
      select: {
        id: true,
        name: true,
        businessType: true,
        businessDesc: true,
        botPersona: true,
        botTone: true,
        primaryLanguage: true,
        salesGoals: true,
        welcomeMessage: true,
        whatsappPhoneId: true,
      },
    });

    res.json(business);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.errors });
    }
    res.status(500).json({ error: 'Update failed' });
  }
});

// Get business stats for dashboard
businessRouter.get('/stats', async (req: AuthRequest, res) => {
  const businessId = req.user!.businessId;

  const [totalChats, totalLeads, hotLeads, activeChats] = await Promise.all([
    prisma.chat.count({ where: { businessId } }),
    prisma.lead.count({ where: { businessId } }),
    prisma.lead.count({ where: { businessId, status: 'HOT' } }),
    prisma.chat.count({ where: { businessId, status: 'ACTIVE' } }),
  ]);

  res.json({
    totalChats,
    totalLeads,
    hotLeads,
    activeChats,
    conversionRate: totalChats > 0 ? ((totalLeads / totalChats) * 100).toFixed(1) : 0,
  });
});

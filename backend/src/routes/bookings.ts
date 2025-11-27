import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { authenticate, AuthRequest } from '../middleware/auth.js';

export const bookingsRouter = Router();
bookingsRouter.use(authenticate);

// Get all bookings for business
bookingsRouter.get('/', async (req: AuthRequest, res) => {
  try {
    const { status, type } = req.query;

    const where: any = { businessId: req.user!.businessId };

    if (status && status !== 'all') {
      where.status = status;
    }

    if (type && type !== 'all') {
      where.bookingType = type;
    }

    const bookings = await prisma.booking.findMany({
      where,
      include: {
        chat: {
          select: {
            id: true,
            customerName: true,
            customerPhone: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json(bookings);
  } catch (error) {
    console.error('Failed to get bookings:', error);
    res.status(500).json({ error: 'Failed to get bookings' });
  }
});

// Get booking stats
bookingsRouter.get('/stats', async (req: AuthRequest, res) => {
  try {
    const [pending, confirmed, completed, today] = await Promise.all([
      prisma.booking.count({
        where: { businessId: req.user!.businessId, status: 'PENDING' },
      }),
      prisma.booking.count({
        where: { businessId: req.user!.businessId, status: 'CONFIRMED' },
      }),
      prisma.booking.count({
        where: { businessId: req.user!.businessId, status: 'COMPLETED' },
      }),
      prisma.booking.count({
        where: {
          businessId: req.user!.businessId,
          createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
        },
      }),
    ]);

    res.json({ pending, confirmed, completed, today });
  } catch (error) {
    console.error('Failed to get booking stats:', error);
    res.status(500).json({ error: 'Failed to get stats' });
  }
});

// Get single booking
bookingsRouter.get('/:id', async (req: AuthRequest, res) => {
  try {
    const booking = await prisma.booking.findFirst({
      where: {
        id: req.params.id,
        businessId: req.user!.businessId,
      },
      include: {
        chat: {
          include: {
            messages: {
              orderBy: { createdAt: 'desc' },
              take: 20,
            },
          },
        },
      },
    });

    if (!booking) {
      return res.status(404).json({ error: 'Booking not found' });
    }

    res.json(booking);
  } catch (error) {
    console.error('Failed to get booking:', error);
    res.status(500).json({ error: 'Failed to get booking' });
  }
});

// Update booking status
bookingsRouter.patch('/:id', async (req: AuthRequest, res) => {
  try {
    const { status, notes, scheduledDate, scheduledTime } = req.body;

    const updateData: any = {};

    if (status) {
      updateData.status = status;

      if (status === 'CONFIRMED') {
        updateData.confirmedAt = new Date();
      } else if (status === 'COMPLETED') {
        updateData.completedAt = new Date();
      } else if (status === 'CANCELLED') {
        updateData.cancelledAt = new Date();
        updateData.cancelReason = req.body.cancelReason;
      }
    }

    if (notes !== undefined) updateData.notes = notes;
    if (scheduledDate) updateData.scheduledDate = new Date(scheduledDate);
    if (scheduledTime) updateData.scheduledTime = scheduledTime;

    const booking = await prisma.booking.update({
      where: { id: req.params.id },
      data: updateData,
    });

    res.json(booking);
  } catch (error) {
    console.error('Failed to update booking:', error);
    res.status(500).json({ error: 'Failed to update booking' });
  }
});

// Delete booking
bookingsRouter.delete('/:id', async (req: AuthRequest, res) => {
  try {
    await prisma.booking.delete({
      where: { id: req.params.id },
    });

    res.json({ success: true });
  } catch (error) {
    console.error('Failed to delete booking:', error);
    res.status(500).json({ error: 'Failed to delete booking' });
  }
});

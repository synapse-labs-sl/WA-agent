import { GoogleGenerativeAI } from '@google/generative-ai';
import { prisma } from '../lib/prisma.js';
import { Message, BookingType } from '@prisma/client';

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');

interface DetectedBooking {
  isBookingConfirmed: boolean;
  bookingType: string;
  customerName: string | null;
  scheduledDate: string | null;
  scheduledTime: string | null;
  items: string | null;
  totalAmount: string | null;
  notes: string | null;
  confidence: number;
}

// Map string to BookingType enum
function mapBookingType(type: string): BookingType {
  const typeMap: Record<string, BookingType> = {
    'order': 'ORDER',
    'appointment': 'APPOINTMENT',
    'site_visit': 'SITE_VISIT',
    'table_booking': 'TABLE_BOOKING',
    'test_drive': 'TEST_DRIVE',
    'consultation': 'CONSULTATION',
    'demo_class': 'DEMO_CLASS',
    'callback': 'CALLBACK',
  };
  return typeMap[type.toLowerCase()] || 'CUSTOM';
}

export async function detectBookingFromConversation(
  chatId: string,
  businessId: string,
  businessType: string,
  messages: Message[]
): Promise<void> {
  // Need at least a few messages to detect a booking
  if (messages.length < 4) return;

  // Only check recent messages (last 10)
  const recentMessages = messages.slice(-10);
  
  // Check if last message was from agent (potential confirmation)
  const lastMsg = recentMessages[recentMessages.length - 1];
  if (lastMsg.sender !== 'AGENT') return;

  try {
    const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });

    const conversation = recentMessages
      .map(m => `${m.sender === 'CUSTOMER' ? 'Customer' : 'Agent'}: ${m.content}`)
      .join('\n');

    const prompt = `Analyze this sales conversation and determine if a BOOKING, ORDER, or APPOINTMENT has been CONFIRMED.

BUSINESS TYPE: ${businessType}
CONVERSATION:
${conversation}

IMPORTANT: Only return isBookingConfirmed=true if:
1. The customer has AGREED to a specific booking/order/appointment
2. The agent has CONFIRMED it (said something like "booked", "confirmed", "reserved", "order placed")
3. There are specific details (date, time, items, etc.)

Do NOT mark as confirmed if:
- Customer is just asking questions
- Agent is just offering options
- No specific commitment was made

Respond ONLY with valid JSON:
{
  "isBookingConfirmed": true/false,
  "bookingType": "order" | "appointment" | "site_visit" | "table_booking" | "test_drive" | "consultation" | "demo_class" | "callback" | "custom",
  "customerName": "name if mentioned",
  "scheduledDate": "YYYY-MM-DD if mentioned, or null",
  "scheduledTime": "time if mentioned (e.g., '2:00 PM'), or null",
  "items": "what was ordered/booked (e.g., 'Chocolate Cake 2kg, 12 Cupcakes')",
  "totalAmount": "price if mentioned (e.g., 'Rs. 5,500'), or null",
  "notes": "any special requests or important details",
  "confidence": 0-100
}`;

    const result = await model.generateContent(prompt);
    const text = result.response.text();
    
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return;

    const detected: DetectedBooking = JSON.parse(jsonMatch[0]);

    // Only create booking if confirmed with high confidence
    if (!detected.isBookingConfirmed || detected.confidence < 70) return;

    // Check if we already have a recent booking for this chat
    const existingBooking = await prisma.booking.findFirst({
      where: {
        chatId,
        createdAt: { gte: new Date(Date.now() - 30 * 60 * 1000) }, // Last 30 mins
        status: { in: ['PENDING', 'CONFIRMED'] },
      },
    });

    if (existingBooking) {
      console.log(`Booking already exists for chat ${chatId}, skipping`);
      return;
    }

    // Get customer phone from chat
    const chat = await prisma.chat.findUnique({
      where: { id: chatId },
      select: { customerPhone: true, customerName: true },
    });

    if (!chat) return;

    // Parse scheduled date if provided
    let scheduledDate: Date | null = null;
    if (detected.scheduledDate) {
      try {
        scheduledDate = new Date(detected.scheduledDate);
      } catch {
        scheduledDate = null;
      }
    }

    // Create the booking
    const booking = await prisma.booking.create({
      data: {
        chatId,
        businessId,
        customerName: detected.customerName || chat.customerName,
        customerPhone: chat.customerPhone,
        bookingType: mapBookingType(detected.bookingType),
        scheduledDate,
        scheduledTime: detected.scheduledTime,
        items: detected.items,
        totalAmount: detected.totalAmount,
        notes: detected.notes,
        status: 'PENDING',
      },
    });

    console.log(`✅ Booking detected for chat ${chatId}: ${detected.bookingType} - ${detected.items || 'N/A'}`);

    // TODO: Send notification to business owner (email, push, etc.)
    // For now, they can see it in the dashboard

  } catch (error) {
    console.error('Booking detection failed:', error);
  }
}

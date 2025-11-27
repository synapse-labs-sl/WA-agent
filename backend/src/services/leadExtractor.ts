import { GoogleGenerativeAI } from '@google/generative-ai';
import { prisma } from '../lib/prisma.js';
import { Message } from '@prisma/client';

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');

interface ExtractedLead {
  name: string | null;
  budget: string | null;
  interest: string | null;
  email: string | null;
  confidence: number;
  shouldCreateLead: boolean;
}

interface LeadScore {
  score: number;
  status: 'HOT' | 'WARM' | 'COLD' | 'NEW';
  signals: string[];
  nextBestAction: string;
}

export async function extractLeadFromConversation(
  chatId: string,
  businessId: string,
  messages: Message[],
  precomputedScore?: LeadScore
): Promise<void> {
  if (messages.length < 3) return; // Need enough context

  try {
    const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });

    const conversation = messages
      .map(m => `${m.sender === 'CUSTOMER' ? 'Customer' : 'Agent'}: ${m.content}`)
      .join('\n');

    const prompt = `Analyze this sales conversation and extract lead information.

CONVERSATION:
${conversation}

Respond ONLY with valid JSON in this exact format:
{
  "name": "customer name if mentioned, or null",
  "budget": "budget if mentioned (e.g., '50M LKR'), or null",
  "interest": "what product/service they're interested in, or null",
  "email": "email if mentioned, or null",
  "confidence": 0-100 score of how likely they are to buy,
  "shouldCreateLead": true if this is a qualified lead worth tracking
}

Scoring Guide:
- 90-100: Ready to buy - asked about payment, booking, mentioned specific budget
- 70-89: Very interested - asked detailed questions, engaged actively
- 50-69: Interested - gathering information, responded to questions
- 30-49: Lukewarm - minimal engagement, vague responses
- 0-29: Not interested - just browsing, price objections, ghosting`;

    const result = await model.generateContent(prompt);
    const text = result.response.text();
    
    // Parse JSON from response
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return;

    const extracted: ExtractedLead = JSON.parse(jsonMatch[0]);

    // Use precomputed score if available, otherwise use extracted confidence
    const finalScore = precomputedScore?.score ?? extracted.confidence;
    const finalStatus = precomputedScore?.status ?? 
      (finalScore >= 80 ? 'HOT' : finalScore >= 60 ? 'WARM' : finalScore >= 40 ? 'NEW' : 'COLD');

    if (!extracted.shouldCreateLead && finalScore < 40) return;

    // Check if lead already exists for this chat
    const chat = await prisma.chat.findUnique({
      where: { id: chatId },
      include: { lead: true },
    });

    if (!chat) return;

    const leadNotes = precomputedScore 
      ? `Buying Signals: ${precomputedScore.signals.join(', ')}\nNext Action: ${precomputedScore.nextBestAction}`
      : null;

    if (chat.lead) {
      // Update existing lead
      await prisma.lead.update({
        where: { id: chat.lead.id },
        data: {
          name: extracted.name || chat.lead.name,
          budget: extracted.budget || chat.lead.budget,
          interest: extracted.interest || chat.lead.interest,
          email: extracted.email || chat.lead.email,
          confidence: finalScore,
          status: finalStatus,
          notes: leadNotes || chat.lead.notes,
        },
      });
    } else {
      // Create new lead
      const lead = await prisma.lead.create({
        data: {
          name: extracted.name || chat.customerName || 'Unknown',
          phone: chat.customerPhone,
          email: extracted.email,
          budget: extracted.budget,
          interest: extracted.interest,
          confidence: finalScore,
          status: finalStatus,
          notes: leadNotes,
          businessId,
        },
      });

      // Link lead to chat
      await prisma.chat.update({
        where: { id: chatId },
        data: { leadId: lead.id },
      });
    }

    console.log(`Lead extracted for chat ${chatId}: ${finalStatus} (${finalScore}%)`);
  } catch (error) {
    console.error('Lead extraction failed:', error);
  }
}

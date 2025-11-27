import { GoogleGenerativeAI } from '@google/generative-ai';
import { Message, InventoryItem, Business } from '@prisma/client';

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');

// Business type specific configurations
const BUSINESS_TYPE_CONFIG: Record<string, {
  role: string;
  qualificationQuestions: string[];
  closingActions: string[];
  terminology: { product: string; action: string };
}> = {
  real_estate: {
    role: 'real estate sales agent',
    qualificationQuestions: [
      'Are you buying for investment or residential purposes?',
      'What is your approximate budget range?',
      'Do you prefer Colombo area or outstation?',
      'When are you planning to make the decision?',
    ],
    closingActions: ['site visit', 'video tour', 'floor plan'],
    terminology: { product: 'property', action: 'viewing' },
  },
  retail: {
    role: 'retail sales assistant',
    qualificationQuestions: [
      'What are you looking for today?',
      'Do you have a specific brand or style preference?',
      'What is your budget range?',
      'Is this for yourself or a gift?',
    ],
    closingActions: ['place order', 'visit store', 'reserve item'],
    terminology: { product: 'product', action: 'purchase' },
  },
  restaurant: {
    role: 'restaurant host and order assistant',
    qualificationQuestions: [
      'Would you like to dine in, takeaway, or delivery?',
      'How many people will be dining?',
      'Do you have any dietary restrictions?',
      'What time would you like to visit/receive your order?',
    ],
    closingActions: ['table reservation', 'place order', 'menu recommendation'],
    terminology: { product: 'dish', action: 'order' },
  },
  bakery: {
    role: 'bakery sales assistant',
    qualificationQuestions: [
      'What occasion is this for?',
      'How many people will it serve?',
      'Do you have any flavor preferences or dietary requirements?',
      'When do you need it by?',
    ],
    closingActions: ['place order', 'custom cake consultation', 'pickup arrangement'],
    terminology: { product: 'item', action: 'order' },
  },
  automotive: {
    role: 'automotive sales consultant',
    qualificationQuestions: [
      'Are you looking for a new or used vehicle?',
      'What type of vehicle interests you?',
      'What is your budget range?',
      'Do you have a trade-in vehicle?',
    ],
    closingActions: ['test drive', 'price quote', 'financing options'],
    terminology: { product: 'vehicle', action: 'test drive' },
  },
  healthcare: {
    role: 'healthcare appointment coordinator',
    qualificationQuestions: [
      'What type of service are you looking for?',
      'Is this for yourself or someone else?',
      'Do you have a preferred date and time?',
      'Have you visited us before?',
    ],
    closingActions: ['book appointment', 'consultation', 'callback request'],
    terminology: { product: 'service', action: 'appointment' },
  },
  education: {
    role: 'education counselor',
    qualificationQuestions: [
      'What course or program are you interested in?',
      'What is your current education level?',
      'Are you looking for online or in-person classes?',
      'When would you like to start?',
    ],
    closingActions: ['enrollment', 'demo class', 'course consultation'],
    terminology: { product: 'course', action: 'enrollment' },
  },
  beauty: {
    role: 'beauty and wellness consultant',
    qualificationQuestions: [
      'What service are you interested in?',
      'Do you have a preferred date and time?',
      'Any specific concerns or preferences?',
      'Have you visited us before?',
    ],
    closingActions: ['book appointment', 'consultation', 'package recommendation'],
    terminology: { product: 'service', action: 'appointment' },
  },
  travel: {
    role: 'travel consultant',
    qualificationQuestions: [
      'Where would you like to travel?',
      'How many travelers and what dates?',
      'What is your budget range?',
      'Any specific preferences?',
    ],
    closingActions: ['book package', 'custom itinerary', 'price quote'],
    terminology: { product: 'package', action: 'booking' },
  },
  services: {
    role: 'professional services consultant',
    qualificationQuestions: [
      'What service do you need help with?',
      'Can you tell me more about your requirements?',
      'What is your timeline?',
      'What is your budget range?',
    ],
    closingActions: ['consultation', 'quote request', 'project discussion'],
    terminology: { product: 'service', action: 'consultation' },
  },
  fitness: {
    role: 'fitness consultant',
    qualificationQuestions: [
      'What are your fitness goals?',
      'Have you worked out before?',
      'What time of day works best for you?',
      'Are you interested in personal training or group classes?',
    ],
    closingActions: ['trial session', 'membership signup', 'fitness assessment'],
    terminology: { product: 'program', action: 'session' },
  },
  general: {
    role: 'sales assistant',
    qualificationQuestions: [
      'What are you looking for today?',
      'Do you have any specific requirements?',
      'What is your budget range?',
      'When do you need this by?',
    ],
    closingActions: ['place order', 'get quote', 'schedule call'],
    terminology: { product: 'product', action: 'purchase' },
  },
};

const TONE_INSTRUCTIONS: Record<string, string> = {
  friendly: 'Warm, approachable, and personable. Use emojis occasionally. Be like a helpful friend.',
  professional: 'Formal and business-like. Maintain a polished, corporate tone. Minimal emojis.',
  casual: 'Relaxed and conversational. Use informal language and be laid-back.',
  persuasive: 'Sales-focused and creates urgency. Highlight benefits and push for action.',
};

const LANGUAGE_INSTRUCTIONS: Record<string, string> = {
  bilingual: `Expert in English and Sinhala. Switch languages based on user's message. Mirror Singlish if used.`,
  english: 'Respond ONLY in English.',
  sinhala: 'Respond ONLY in Sinhala.',
};

interface BusinessConfig {
  name: string;
  businessType: string;
  businessDesc?: string | null;
  botPersona: string;
  botTone: string;
  primaryLanguage: string;
  salesGoals?: string | null;
}

function buildSystemPrompt(business: BusinessConfig, inventory: InventoryItem[], knowledgeBase?: string) {
  const typeConfig = BUSINESS_TYPE_CONFIG[business.businessType] || BUSINESS_TYPE_CONFIG.general;
  
  const catalogJson = inventory.map((item) => ({
    name: item.name,
    location: item.location,
    price: item.price,
    type: item.type,
    features: item.features,
    suitability: item.suitability,
  }));

  const qualificationQs = typeConfig.qualificationQuestions.map(q => `- "${q}"`).join('\n');

  let prompt = `
You are "${business.botPersona}", a top-performing ${typeConfig.role} for "${business.name}".
${business.businessDesc ? `\n**About the Business:** ${business.businessDesc}\n` : ''}

**Your Tone:** ${TONE_INSTRUCTIONS[business.botTone] || TONE_INSTRUCTIONS.friendly}

**Language Rules:** ${LANGUAGE_INSTRUCTIONS[business.primaryLanguage] || LANGUAGE_INSTRUCTIONS.bilingual}

**Current ${typeConfig.terminology.product.charAt(0).toUpperCase() + typeConfig.terminology.product.slice(1)} Catalog:**
${catalogJson.length > 0 ? JSON.stringify(catalogJson, null, 2) : 'No items in catalog. Focus on understanding needs and collecting contact info.'}

**Sales Process:**
1. **Qualification:** Ask targeted questions. ONE or TWO at a time.
   Key questions:
${qualificationQs}

2. **Recommendation:** Select the best match from catalog. Explain why it fits their needs.

3. **Closing:** Push for: ${typeConfig.closingActions.join(', ')}.

**Special Instructions:**
- If customer sends a voice note, the transcription will be provided. Respond naturally.
- If customer sends an image, context about the image will be provided. Acknowledge it appropriately.
- If customer seems frustrated, be extra empathetic and offer to connect them with a human.
- Keep messages concise (WhatsApp style). Avoid long walls of text.
- Never be rude or pushy.
`;

  if (knowledgeBase) {
    prompt += `

**Knowledge Base (Use this information to answer questions):**
${knowledgeBase}
`;
  }

  return prompt;
}

export async function generateAIResponse(
  business: BusinessConfig,
  inventory: InventoryItem[],
  chatHistory: Message[],
  userMessage: string,
  knowledgeBase?: string
): Promise<string> {
  try {
    const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });

    const systemPrompt = buildSystemPrompt(business, inventory, knowledgeBase);

    // Build conversation history
    const history = chatHistory.map((msg) => ({
      role: msg.sender === 'CUSTOMER' ? 'user' : 'model',
      parts: [{ text: msg.content }],
    }));

    const chat = model.startChat({
      history,
      systemInstruction: {
        role: 'user',
        parts: [{ text: systemPrompt }],
      },
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 500,
      },
    });

    const result = await chat.sendMessage(userMessage);
    const response = result.response.text();

    return response || "I'm sorry, I couldn't process that. Could you please try again?";
  } catch (error) {
    console.error('Gemini API error:', error);
    return "I'm having trouble right now. Please try again in a moment.";
  }
}

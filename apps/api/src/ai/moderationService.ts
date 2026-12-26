import { z } from 'zod';
import type { AiProvider } from './provider.js';

export class ModerationUnavailableError extends Error {
  constructor(message = 'Chat moderation service is temporarily unavailable') {
    super(message);
    this.name = 'ModerationUnavailableError';
  }
}

const ModerationOutputSchema = z.object({
  allowed: z.boolean(),
  category: z.enum(['clean', 'abuse', 'harassment', 'hate', 'spam']),
  reason: z.string().max(200)
});

export type ModerationResult = z.infer<typeof ModerationOutputSchema>;

const MODERATION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    allowed: { type: 'boolean' },
    category: {
      type: 'string',
      enum: ['clean', 'abuse', 'harassment', 'hate', 'spam']
    },
    reason: { type: 'string' }
  },
  required: ['allowed', 'category', 'reason']
};

// Deterministic local fallback filter for dev preview without a Gemini key
const LOCAL_ABUSE_PATTERNS = [
  /\b(fuck|shit|bitch|asshole|bastard|idiot|moron|stupid\s+loser|chutiya|madarchod|behenchod|bhosdike|harami|kamina)\b/i
];

export function evaluateLocalModeration(text: string): ModerationResult {
  for (const pattern of LOCAL_ABUSE_PATTERNS) {
    if (pattern.test(text)) {
      return {
        allowed: false,
        category: 'abuse',
        reason: 'Message contains abusive or offensive language'
      };
    }
  }
  return {
    allowed: true,
    category: 'clean',
    reason: 'clean'
  };
}

export async function moderateChatMessage(
  provider: AiProvider | null,
  text: string,
  options?: { allowLocalFallbackWhenNoProvider?: boolean }
): Promise<ModerationResult> {
  if (!provider) {
    if (options?.allowLocalFallbackWhenNoProvider) {
      return evaluateLocalModeration(text);
    }
    throw new ModerationUnavailableError();
  }

  const primaryModel =
    process.env.AI_MODERATION_MODEL ?? process.env.GEMINI_MODEL ?? 'gemini-3.5-flash';
  const candidateModels = [
    ...new Set([primaryModel, 'gemini-3.5-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'])
  ];

  for (const model of candidateModels) {
    try {
      const res = await provider.generateJson<unknown>({
        model,
        systemInstruction:
          'You moderate live cricket fan chat in English and Hindi/Hinglish. Allow normal cricket slang and excitement (e.g. "killer yorker", "bowler is on fire", "what a smash"). Reject abuse, slurs, harassment, hate speech, threats, or quoted abuse.',
        prompt: `Classify this chat message:\n${JSON.stringify(text)}`,
        jsonSchema: MODERATION_JSON_SCHEMA,
        timeoutMs: 4500
      });
      return ModerationOutputSchema.parse(res.data);
    } catch {
      // Try next fallback Gemini model on transient 503 demand spike or 429
    }
  }

  if (options?.allowLocalFallbackWhenNoProvider) {
    return evaluateLocalModeration(text);
  }

  throw new ModerationUnavailableError();
}

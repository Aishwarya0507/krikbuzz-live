import { GoogleGenAI } from '@google/genai';

export interface StructuredGenerateParams {
  model: string;
  systemInstruction: string;
  prompt: string;
  jsonSchema: Record<string, unknown>;
  timeoutMs?: number;
}

export interface StructuredGenerateResult<T> {
  data: T;
  provider: string;
  model: string;
}

export interface AiProvider {
  readonly name: string;
  generateJson<T>(params: StructuredGenerateParams): Promise<StructuredGenerateResult<T>>;
}

export class GeminiAiProvider implements AiProvider {
  readonly name = 'gemini';
  private readonly client: GoogleGenAI;

  constructor(apiKey: string) {
    this.client = new GoogleGenAI({ apiKey });
  }

  async generateJson<T>(params: StructuredGenerateParams): Promise<StructuredGenerateResult<T>> {
    const timeoutMs = params.timeoutMs ?? Number(process.env.AI_TIMEOUT_MS ?? 8000);

    const runPromise = this.client.models.generateContent({
      model: params.model,
      contents: params.prompt,
      config: {
        systemInstruction: params.systemInstruction,
        responseMimeType: 'application/json',
        responseJsonSchema: params.jsonSchema,
        temperature: 0.3
      }
    });

    const timeoutPromise = new Promise<never>((_, reject) => {
      const timer = setTimeout(() => {
        clearTimeout(timer);
        reject(new Error(`Gemini request timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });

    const response = await Promise.race([runPromise, timeoutPromise]);
    const text = response.text;
    if (!text) {
      throw new Error('Gemini returned empty response');
    }

    const data = JSON.parse(text) as T;
    return {
      data,
      provider: this.name,
      model: params.model
    };
  }
}

export function createAiProviderFromEnv(): AiProvider | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key.startsWith('replace-with-')) {
    return null;
  }
  return new GeminiAiProvider(key);
}

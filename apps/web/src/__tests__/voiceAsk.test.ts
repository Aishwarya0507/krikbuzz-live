import { describe, expect, it } from 'vitest';
import {
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported
} from '../hooks/useVoiceAsk.js';

describe('Module 13 — Voice Ask Feature Detection', () => {
  it('safely detects browser speech support without throwing in non-browser runtimes', () => {
    expect(isSpeechRecognitionSupported()).toBe(false);
    expect(isSpeechSynthesisSupported()).toBe(false);
  });
});

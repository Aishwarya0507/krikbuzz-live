import { describe, expect, it } from 'vitest';
import { calculatePredictionPoints, classifyOverRuns } from '../predictions.js';

describe('Module 06 — Prediction Scoring Rules', () => {
  it('classifies over totals into exact buckets', () => {
    expect(classifyOverRuns(0)).toBe('0-5');
    expect(classifyOverRuns(5)).toBe('0-5');
    expect(classifyOverRuns(6)).toBe('6-10');
    expect(classifyOverRuns(10)).toBe('6-10');
    expect(classifyOverRuns(11)).toBe('11+');
    expect(classifyOverRuns(24)).toBe('11+');
  });

  it('scores 10 for exact, 3 for adjacent, and 0 for opposite buckets', () => {
    expect(calculatePredictionPoints('0-5', 4)).toEqual({ points: 10, isExact: true, actualBucket: '0-5' });
    expect(calculatePredictionPoints('0-5', 8)).toEqual({ points: 3, isExact: false, actualBucket: '6-10' });
    expect(calculatePredictionPoints('0-5', 14)).toEqual({ points: 0, isExact: false, actualBucket: '11+' });

    expect(calculatePredictionPoints('6-10', 2)).toEqual({ points: 3, isExact: false, actualBucket: '0-5' });
    expect(calculatePredictionPoints('6-10', 9)).toEqual({ points: 10, isExact: true, actualBucket: '6-10' });
    expect(calculatePredictionPoints('6-10', 12)).toEqual({ points: 3, isExact: false, actualBucket: '11+' });

    expect(calculatePredictionPoints('11+', 3)).toEqual({ points: 0, isExact: false, actualBucket: '0-5' });
    expect(calculatePredictionPoints('11+', 7)).toEqual({ points: 3, isExact: false, actualBucket: '6-10' });
    expect(calculatePredictionPoints('11+', 15)).toEqual({ points: 10, isExact: true, actualBucket: '11+' });
  });
});

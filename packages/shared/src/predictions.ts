import type { PredictionBucket } from './contracts.js';

export function classifyOverRuns(totalRuns: number): PredictionBucket {
  if (totalRuns <= 5) return '0-5';
  if (totalRuns <= 10) return '6-10';
  return '11+';
}

const BUCKET_INDEX: Record<PredictionBucket, number> = {
  '0-5': 0,
  '6-10': 1,
  '11+': 2
};

export function calculatePredictionPoints(
  predicted: PredictionBucket,
  actualRuns: number,
  adjacentPoints = Number(process.env.PREDICTION_ADJACENT_POINTS ?? 3)
): { points: number; isExact: boolean; actualBucket: PredictionBucket } {
  const actualBucket = classifyOverRuns(actualRuns);
  const diff = Math.abs(BUCKET_INDEX[predicted] - BUCKET_INDEX[actualBucket]);

  if (diff === 0) {
    return { points: 10, isExact: true, actualBucket };
  }
  if (diff === 1) {
    return { points: adjacentPoints, isExact: false, actualBucket };
  }
  return { points: 0, isExact: false, actualBucket };
}

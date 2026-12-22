import { z } from 'zod';

// --- Common & Error Contracts ---

export const HealthResponseSchema = z.object({
  status: z.literal('ok')
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional()
  })
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

// --- Auth Contracts (M1) ---

export const UserRoleSchema = z.enum(['fan', 'admin']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const PublicUserSchema = z.object({
  id: z.string().min(1),
  email: z.string().email(),
  name: z.string().min(1),
  role: UserRoleSchema
});
export type PublicUser = z.infer<typeof PublicUserSchema>;

export const SignupRequestSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(80)
});
export type SignupRequest = z.infer<typeof SignupRequestSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128)
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AuthResponseSchema = z.object({
  token: z.string().min(1),
  user: PublicUserSchema
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

// --- Match & Ball Contracts (M2, M3) ---

export const ExtrasTypeSchema = z.enum(['none', 'wide', 'no_ball', 'bye', 'leg_bye']);
export type ExtrasType = z.infer<typeof ExtrasTypeSchema>;

export const DismissalTypeSchema = z.enum([
  'none',
  'bowled',
  'caught',
  'lbw',
  'run_out',
  'stumped',
  'hit_wicket'
]);
export type DismissalType = z.infer<typeof DismissalTypeSchema>;

export const ScoreSnapshotSchema = z.object({
  runs: z.number().int().nonnegative(),
  wickets: z.number().int().min(0).max(10),
  legalBalls: z.number().int().nonnegative(),
  oversDisplay: z.string().regex(/^\d+\.[0-5]$/),
  runRate: z.string(),
  target: z.number().int().positive().nullable().optional()
});
export type ScoreSnapshot = z.infer<typeof ScoreSnapshotSchema>;

export const MatchSummarySchema = z.object({
  id: z.string().min(1),
  roundId: z.string().min(1),
  title: z.string().min(1),
  isSimulated: z.literal(true),
  teamA: z.string().min(1),
  teamB: z.string().min(1),
  status: z.enum(['live', 'innings_break', 'completed']),
  lastSeq: z.number().int().nonnegative(),
  currentInnings: z.number().int().min(1).max(2),
  score: ScoreSnapshotSchema
});
export type MatchSummary = z.infer<typeof MatchSummarySchema>;

export const MatchesListResponseSchema = z.object({
  matches: z.array(MatchSummarySchema)
});
export type MatchesListResponse = z.infer<typeof MatchesListResponseSchema>;

export const BallEventSchema = z.object({
  type: z.literal('ball'),
  matchId: z.string().min(1),
  roundId: z.string().min(1),
  seq: z.number().int().positive(),
  innings: z.number().int().min(1).max(2),
  over: z.number().int().positive(),
  ballInOver: z.number().int().min(1).max(6),
  striker: z.string().min(1),
  nonStriker: z.string().min(1),
  bowler: z.string().min(1),
  batterRuns: z.number().int().min(0).max(6),
  extrasType: ExtrasTypeSchema,
  extrasRuns: z.number().int().nonnegative(),
  isLegal: z.boolean(),
  dismissalType: DismissalTypeSchema,
  dismissedPlayer: z.string().nullable(),
  scoreAfter: ScoreSnapshotSchema,
  createdAt: z.string().datetime()
});
export type BallEvent = z.infer<typeof BallEventSchema>;

export const BallsReplayResponseSchema = z.object({
  balls: z.array(BallEventSchema)
});
export type BallsReplayResponse = z.infer<typeof BallsReplayResponseSchema>;

export const SimulateDeliveryRequestSchema = z.object({
  batterRuns: z.number().int().min(0).max(6),
  extrasType: ExtrasTypeSchema.default('none'),
  extrasRuns: z.number().int().min(0).max(7).default(0),
  dismissalType: DismissalTypeSchema.default('none'),
  dismissedRole: z.enum(['striker', 'non_striker']).optional()
});
export type SimulateDeliveryRequest = z.infer<typeof SimulateDeliveryRequestSchema>;

// --- Predictions & Leaderboard Contracts (M4) ---

export const PredictionBucketSchema = z.enum(['0-5', '6-10', '11+']);
export type PredictionBucket = z.infer<typeof PredictionBucketSchema>;

export const CreatePredictionRequestSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().positive(),
  bucket: PredictionBucketSchema,
  roundId: z.string().min(1).optional()
});
export type CreatePredictionRequest = z.infer<typeof CreatePredictionRequestSchema>;

export const LeaderboardEntrySchema = z.object({
  rank: z.number().int().positive(),
  userId: z.string().min(1),
  name: z.string().min(1),
  points: z.number().int().nonnegative(),
  exactPredictions: z.number().int().nonnegative()
});
export type LeaderboardEntry = z.infer<typeof LeaderboardEntrySchema>;

export const LeaderboardResponseSchema = z.object({
  matchId: z.string().min(1),
  roundId: z.string().min(1),
  leaderboard: z.array(LeaderboardEntrySchema)
});
export type LeaderboardResponse = z.infer<typeof LeaderboardResponseSchema>;

// --- Chat Contracts (M5) ---

export const ChatRequestSchema = z.object({
  text: z.string().trim().min(1).max(500)
});
export type ChatRequest = z.infer<typeof ChatRequestSchema>;

export const ChatMessageSchema = z.object({
  id: z.string().min(1),
  matchId: z.string().min(1),
  userId: z.string().min(1),
  userName: z.string().min(1),
  text: z.string().min(1),
  createdAt: z.string().datetime()
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

// --- AI Ask, Commentary & Highlights Contracts (M6, G2) ---

export const AskRequestSchema = z.object({
  question: z.string().trim().min(1).max(300)
});
export type AskRequest = z.infer<typeof AskRequestSchema>;

export const AskEvidenceItemSchema = z.object({
  factId: z.string().min(1),
  label: z.string().min(1),
  value: z.string().min(1)
});
export type AskEvidenceItem = z.infer<typeof AskEvidenceItemSchema>;

export const AskResponseSchema = z.object({
  answer: z.string().min(1),
  asOfSeq: z.number().int().nonnegative().optional(),
  grounded: z.boolean().optional(),
  evidence: z.array(AskEvidenceItemSchema).optional()
});
export type AskResponse = z.infer<typeof AskResponseSchema>;

// --- WebSocket Server -> Client Messages ---

export const WsCommentaryEventSchema = z.object({
  type: z.literal('commentary'),
  matchId: z.string().min(1),
  ballSeq: z.number().int().positive(),
  text: z.string().min(1),
  status: z.enum(['ready', 'fallback'])
});

export const WsChatEventSchema = z.object({
  type: z.literal('chat'),
  message: ChatMessageSchema
});

export const WsLeaderboardEventSchema = z.object({
  type: z.literal('leaderboard'),
  matchId: z.string().min(1),
  roundId: z.string().min(1),
  leaderboard: z.array(LeaderboardEntrySchema)
});

export const WsInningsSummaryEventSchema = z.object({
  type: z.literal('innings_summary'),
  matchId: z.string().min(1),
  roundId: z.string().min(1),
  innings: z.number().int().min(1).max(2),
  highlights: z.array(z.string()).length(3)
});

export const WsServerMessageSchema = z.discriminatedUnion('type', [
  BallEventSchema,
  WsCommentaryEventSchema,
  WsChatEventSchema,
  WsLeaderboardEventSchema,
  WsInningsSummaryEventSchema
]);
export type WsServerMessage = z.infer<typeof WsServerMessageSchema>;

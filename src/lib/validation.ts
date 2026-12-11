import { z } from 'zod'

export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address.').max(200)

export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters.')
  .max(200, 'Use at most 200 characters.')
  .regex(/[a-zA-Z]/, 'Include at least one letter.')
  .regex(/[0-9]/, 'Include at least one number.')

export const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Use at least 3 characters.')
  .max(24, 'Use at most 24 characters.')
  .regex(/^[a-zA-Z0-9_]+$/, 'Use letters, numbers and underscores only.')

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  username: usernameSchema,
  displayName: z.string().trim().max(60).optional(),
})

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password.').max(200),
})

export const profileSchema = z.object({
  username: usernameSchema.optional(),
  displayName: z.string().trim().max(60).nullable().optional(),
  bio: z.string().trim().max(400).nullable().optional(),
  avatarUrl: z
    .string()
    .trim()
    .url('Enter a full image URL.')
    .refine((v) => v.startsWith('https://'), 'Use an https image URL.')
    .nullable()
    .optional(),
})

export const settingsSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).optional(),
  accent: z.enum(['ember', 'glacier', 'gold', 'violet']).optional(),
  density: z.enum(['comfortable', 'compact']).optional(),
  language: z.string().min(2).max(12).optional(),
  autoplayNext: z.boolean().optional(),
  rememberPosition: z.boolean().optional(),
  defaultSpeed: z.number().min(0.25).max(2).optional(),
  preferredSubtitle: z.string().max(20).nullable().optional(),
  preferredAudio: z.string().max(20).nullable().optional(),
  autoUpdateExtensions: z.boolean().optional(),
  keepHistory: z.boolean().optional(),
  storeSearchHistory: z.boolean().optional(),
  preferences: z.record(z.unknown()).optional(),
})

export const mediaTypeSchema = z.enum([
  'movie',
  'series',
  'anime',
  'documentary',
  'short',
  'other',
])

export const mediaInputSchema = z.object({
  extensionId: z.string().min(3).max(80),
  externalId: z.string().min(1).max(200),
  type: mediaTypeSchema.default('other'),
  title: z.string().trim().min(1).max(300),
  year: z.number().int().min(1870).max(2200).nullable().optional(),
  posterUrl: z.string().url().max(800).nullable().optional(),
  backdropUrl: z.string().url().max(800).nullable().optional(),
  description: z.string().max(4000).nullable().optional(),
  genres: z.array(z.string().max(40)).max(20).default([]),
  runtimeSeconds: z.number().int().min(0).max(200_000).nullable().optional(),
  identifiers: z.record(z.string().max(120)).optional(),
})

export const progressSchema = z.object({
  media: mediaInputSchema,
  episodeId: z.string().max(160).default(''),
  positionSeconds: z.number().min(0).max(400_000),
  durationSeconds: z.number().min(0).max(400_000).nullable().optional(),
  completed: z.boolean().default(false),
})

export const collectionSchema = z.object({
  name: z.string().trim().min(1, 'Name the collection.').max(60),
  description: z.string().trim().max(300).nullable().optional(),
})

export const repoUrlSchema = z
  .string()
  .trim()
  .min(3)
  .max(400)
  .refine(
    (v) =>
      /^(https:\/\/[\w.-]+(?::443)?\/[\w./%?=&:@+-]*|https?:\/\/github\.com\/[\w.-]+\/[\w.-]+|[\w.-]+\/[\w.-]+)$/i.test(
        v,
      ),
    'Use a GitHub repository URL, a repository JSON URL, or owner/repo.',
  )
  .refine((v) => !/^http:\/\//i.test(v), 'Repository URLs must use https.')

export const searchHistorySchema = z.object({
  query: z.string().trim().min(1).max(160),
  resultCount: z.number().int().min(0).max(10_000).default(0),
})

export function formatZodError(error: z.ZodError): string[] {
  return error.issues.slice(0, 6).map((issue) => {
    const path = issue.path.join('.')
    return path ? `${path}: ${issue.message}` : issue.message
  })
}

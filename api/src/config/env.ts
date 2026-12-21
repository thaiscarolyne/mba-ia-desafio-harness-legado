import { z } from 'zod'

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  JWT_SECRET: z.string().min(1).default('dev-secret'),
  AI_MODE: z.enum(['fake', 'openai']).default('fake'),
  OPENAI_API_KEY: z.string().default(''),
  UPLOAD_DIR: z.string().min(1),
  PORT: z.coerce.number().int().positive().default(4000),
  TRIAGE_INTERVAL_MS: z.coerce.number().int().positive().default(2000),
  WEB_ORIGIN: z.string().min(1),
})

type Env = z.infer<typeof schema>

export const env: Env = schema.parse(process.env)

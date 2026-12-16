// Every setting the app reads from the environment, in one place.
// Secrets come only from the environment (Codespaces secrets, Render env vars), never from files in git.
const env = process.env;

export const config = {
  port: Number(env.PORT ?? 3000),
  production: env.NODE_ENV === 'production',
  // postgres://... in production (Neon). Anything else is a PGlite location:
  // "memory://" for tests, a folder path for local development.
  databaseUrl: env.DATABASE_URL || '.data/pglite',
  publicBaseUrl: (env.PUBLIC_BASE_URL || `http://localhost:${env.PORT ?? 3000}`).replace(/\/$/, ''),
  sessionDays: 14,
  google: {
    clientId: env.GOOGLE_CLIENT_ID || '',
    clientSecret: env.GOOGLE_CLIENT_SECRET || '',
  },
  model: {
    apiKey: env.GEMINI_API_KEY || '',
    name: env.MODEL_NAME || 'gemini-3.5-flash-lite',
    timeoutMs: Number(env.MODEL_TIMEOUT_MS ?? 8000),
  },
  mcpToken: env.MCP_TOKEN || '',
};

export const googleRedirectUri = () => `${config.publicBaseUrl}/api/auth/google/callback`;

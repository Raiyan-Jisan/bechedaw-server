const stripTrailingSlash = (url = "") => url.trim().replace(/\/+$/, "");
const configuredBdtPerUsd = Number(process.env.BDT_PER_USD);

export const env = {
  port: Number(process.env.PORT) || 8000,
  nodeEnv: process.env.NODE_ENV || "development",
  isVercel: Boolean(process.env.VERCEL),
  mongodbUri: process.env.MONGODB_URI || "",
  mongodbDatabase: (process.env.MONGODB_DATABASE || "bechedaw").trim(),
  clientUrl: stripTrailingSlash(process.env.CLIENT_URL || "http://localhost:3000"),
  jwtIssuer: stripTrailingSlash(
    process.env.JWT_ISSUER || process.env.CLIENT_URL || "http://localhost:3000",
  ),
  jwtAudience: stripTrailingSlash(
    process.env.JWT_AUDIENCE || process.env.CLIENT_URL || "http://localhost:3000",
  ),
  imgbbApiKey: process.env.IMGBB_API_KEY || "",
  stripeSecretKey: process.env.STRIPE_SECRET_KEY || "",
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || "",
  geminiApiKey: process.env.GEMINI_API_KEY || "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-2.5-flash",
  bdtPerUsd: Number.isFinite(configuredBdtPerUsd) && configuredBdtPerUsd > 0
    ? configuredBdtPerUsd
    : 120,
};

export const getJwksUrl = () => new URL(`${env.clientUrl}/api/auth/jwks`);

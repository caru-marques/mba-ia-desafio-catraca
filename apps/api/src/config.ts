export const config = {
  port: Number(process.env.PORT || 3001),
  databaseUrl:
    process.env.DATABASE_URL || 'postgres://catraca:catraca@localhost:5432/catraca',
  gatewayUrl: process.env.GATEWAY_URL || 'http://localhost:3002',
  apiCallbackBase:
    process.env.API_CALLBACK_BASE || 'http://localhost:3001',
  partnerApiKey: process.env.PARTNER_API_KEY || 'catraca_partner_key_dev_123456',
  jwtSecret: process.env.JWT_SECRET || 'dev-jwt-secret-catraca',
  nodeEnv: process.env.NODE_ENV || 'development',
} as const;

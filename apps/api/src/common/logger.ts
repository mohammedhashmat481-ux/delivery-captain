import pino, { Logger } from 'pino';

export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-dc-signature"]',
  'res.headers["set-cookie"]',
  'req.body.password',
  'req.body.refreshToken',
  'req.body.totpCode',
  'req.body.totpSecret',
  'req.body.otp',
  'req.body.phone',
  'req.body.phoneE164',
  'req.body.email',
  'req.body.bankAccount',
  'req.body.pan',
  'req.body.aadhaar',
  '*.password',
  '*.passwordHash',
  '*.accessToken',
  '*.refreshToken',
  '*.refreshTokenHash',
  '*.jwt',
  '*.totpSecret',
  '*.totpSecretEnc',
  '*.otp',
  '*.authorization',
  '*.apiKey',
  '*.secret',
  '*.webhookSecret',
  '*.hmacSignature',
  '*.bankAccount',
  '*.ifsc',
  '*.upiId',
  '*.panNumber',
  '*.aadhaarNumber',
  '*.addressLine1',
];

export function createAppLogger(
  level = process.env.NODE_ENV === 'test' ? 'silent' : process.env.DC_LOG_LEVEL || 'info',
): Logger {
  return pino({
    name: 'deliverycaptain-api',
    level,
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}

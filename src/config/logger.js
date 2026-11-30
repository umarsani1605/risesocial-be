const env = process.env.NODE_ENV || 'development';

export function getLoggerConfig() {
  if (env === 'test') return false;
  if (env === 'production') {
    return {
      level: process.env.LOG_LEVEL || 'info',
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.body.password',
          'request.headers.authorization',
          'request.headers.cookie',
          'password',
          'token',
        ],
        censor: '[REDACTED]',
      },
    };
  }
  return {
    level: process.env.LOG_LEVEL || 'debug',
    transport: {
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'yyyy-mm-dd HH:MM:ss',
        ignore: 'pid,hostname',
      },
    },
  };
}

import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs-extra';

import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';

import { swaggerConfig, swaggerUiConfig } from './swagger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const uploadsPath = path.join(__dirname, '..', '..', 'uploads');

function buildAllowedOrigins() {
  const frontendUrls = (process.env.FRONTEND_URL || "http://localhost:3000")
    .split(",")
    .map(url => url.trim())
    .filter(Boolean);
  const port = process.env.PORT || 8000;
  const allowedOrigins = new Set(frontendUrls);

  for (const url of frontendUrls) {
    try {
      const parsed = new URL(url);
      allowedOrigins.add(parsed.origin);
      if (parsed.protocol === "https:") {
        allowedOrigins.add("http://" + parsed.host);
      } else if (parsed.protocol === "http:") {
        allowedOrigins.add("https://" + parsed.host);
      }
    } catch {
      // abaikan URL yang tidak valid
    }
  }

  allowedOrigins.add("http://localhost:" + port);
  allowedOrigins.add("http://127.0.0.1:" + port);
  allowedOrigins.add("http://0.0.0.0:" + port);

  if (process.env.NODE_ENV !== "production") {
    allowedOrigins.add('http://localhost:3000');
    allowedOrigins.add('http://127.0.0.1:3000');
    allowedOrigins.add('http://localhost:3001');
    allowedOrigins.add('http://127.0.0.1:3001');
  }

  return allowedOrigins;
}

function isAllowedOrigin(origin) {
  return !origin || buildAllowedOrigins().has(origin);
}

export async function registerPlugins(fastify) {
  fastify.addHook('onRequest', async (request) => {
    const origin = request.headers.origin;
    if (isAllowedOrigin(origin)) return;

    request.log.warn({
      channel: 'cors',
      event: 'cors.origin_rejected',
      request_id: request.id,
      method: request.method,
      url: request.url,
      origin,
      referer: request.headers.referer,
      user_agent: request.headers['user-agent'],
      access_control_request_method: request.headers['access-control-request-method'],
      access_control_request_headers: request.headers['access-control-request-headers'],
      ip: request.ip,
    }, '[cors] origin rejected');
  });

  // cors
  await fastify.register(cors, {
    origin: (origin, cb) => {
      if (isAllowedOrigin(origin)) {
        cb(null, true);
        return;
      }
      cb(new Error('Not allowed by CORS'), false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-POSTHOG-DISTINCT-ID',
      'X-POSTHOG-SESSION-ID',
      'X-POSTHOG-WINDOW-ID',
    ],
  });

  // Multipart (file uploads)
  await fastify.register(multipart, {
    limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  });

  await fs.ensureDir(uploadsPath);
  await fs.ensureDir(path.join(uploadsPath, 'images'));
  await fs.ensureDir(path.join(uploadsPath, 'images', 'academies'));
  await fs.ensureDir(path.join(uploadsPath, 'images', 'instructors'));
  await fs.ensureDir(path.join(uploadsPath, 'images', 'testimonials'));
  await fs.ensureDir(path.join(uploadsPath, 'documents'));

  // Static file serving
  await fastify.register(fastifyStatic, {
    root: uploadsPath,
    prefix: '/uploads/',
    decorateReply: false,
  });

  await fastify.register(fastifyStatic, {
    root: path.join(uploadsPath, 'images'),
    prefix: '/images/',
    decorateReply: false,
  });

  // JWT
  await fastify.register(jwt, {
    secret: process.env.JWT_SECRET || 'your-super-secret-jwt-key-for-development',
  });

  // Swagger
  await fastify.register(swagger, swaggerConfig);
  await fastify.register(swaggerUi, swaggerUiConfig);
}

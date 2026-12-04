import { createRequestHandler } from '../src/app.js';

let cachedHandle = null;

function getHandle() {
  if (!cachedHandle) {
    const { handle } = createRequestHandler({
      dbUrl: process.env.TURSO_DATABASE_URL,
      authToken: process.env.TURSO_AUTH_TOKEN,
      adminUsername: process.env.ADMIN_USERNAME,
      adminPassword: process.env.ADMIN_PASSWORD,
      authSecret: process.env.AUTH_SECRET,
      seedInitial: true,
      serveStatic: false,
    });
    cachedHandle = handle;
  }
  return cachedHandle;
}

export default async function handler(req, res) {
  return getHandle()(req, res);
}

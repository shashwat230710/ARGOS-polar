import { createApiApp } from '../server.ts';

// Cached Express handler for Vercel Serverless Functions (/api/*)
const app = createApiApp();

export default app;

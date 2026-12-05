import serverless from 'serverless-http';
import { app, ensureBackendReady, syncBackendToSupabase } from '../../server.ts';

const baseHandler = serverless(app);

export const handler = async (
  event: Record<string, unknown>,
  context: Record<string, unknown>
) => {
  await ensureBackendReady();

  const method = String(event?.httpMethod || 'GET').toUpperCase();
  const response = (await baseHandler(event, context)) as {
    statusCode?: number;
    headers?: Record<string, string | number | boolean>;
  };

  if (response && typeof response === 'object') {
    response.headers = {
      ...(response.headers || {}),
      'X-Cash-Api': '1',
      'X-Cash-Runtime': 'netlify',
    };
  }

  const statusCode = Number(response?.statusCode || 200);
  if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method) && statusCode < 400) {
    await syncBackendToSupabase();
  }

  return response;
};

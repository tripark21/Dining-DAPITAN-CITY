import { env } from '../config/env';

export function formatHealthResponse(schemaReady: boolean) {
  return {
    status: 'ok',
    service: 'dapitan-dine-backend',
    database: 'connected',
    schema_ready: schemaReady,
    storage_driver: env.storageDriver,
    timestamp: new Date().toISOString(),
  };
}

export function formatPoliciesResponse(policies: Record<string, unknown>) {
  return { policies };
}

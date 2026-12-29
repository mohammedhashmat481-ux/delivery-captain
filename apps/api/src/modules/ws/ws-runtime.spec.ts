import { describe, expect, it } from 'vitest';
import { loadAppConfig } from '../../config/env';
import { createWsRuntimeServer } from './ws-runtime';

describe('WebSocket Runtime Lifecycle Server (DC_RUNTIME_ROLE=ws)', () => {
  it('serves /ws/health/live (200) and /ws/health/ready (200 UP / 503 DOWN) and shuts down cleanly', async () => {
    const cfg = loadAppConfig({ DC_RUNTIME_ROLE: 'ws', DC_WS_PREFIX: '/ws' });
    let redisUp = true;
    const handle = await createWsRuntimeServer(cfg, async () => (redisUp ? 'UP' : 'DOWN'));

    const live = await handle.app.inject({ method: 'GET', url: '/ws/health/live' });
    expect(live.statusCode).toBe(200);
    expect(live.json().status).toBe('ALIVE');
    expect(live.json().runtimeRole).toBe('ws');

    const readyUp = await handle.app.inject({ method: 'GET', url: '/ws/health/ready' });
    expect(readyUp.statusCode).toBe(200);
    expect(readyUp.json().status).toBe('READY');

    redisUp = false;
    const readyDown = await handle.app.inject({ method: 'GET', url: '/ws/health/ready' });
    expect(readyDown.statusCode).toBe(503);
    expect(readyDown.json().status).toBe('DEGRADED');

    await handle.close();
  });
});

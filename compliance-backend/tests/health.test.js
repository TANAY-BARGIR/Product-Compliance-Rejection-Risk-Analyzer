const request = require('supertest');
const app = require('../src/index');
const db = require('../src/config/db');

describe('Health Check', () => {
  afterAll(async () => {
    await db.pool.end();
  });

  test('GET /health returns 200 and connected status', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', db: 'connected' });
  });
});

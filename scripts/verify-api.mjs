// verify-api.mjs — Node smoke-check of the RESTLab API logic (both versions).
// Usage: node scripts/verify-api.mjs
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
createRequire(import.meta.url)(path.join(root, 'api.js'));
const { RESTLab } = globalThis;

function make(version) {
  const api = RESTLab.createApi(version);
  return (method, p, body) => {
    const u = new URL(p, 'http://x');
    return api.handle(method, u.pathname, u.searchParams, body ?? null);
  };
}

let seq = 0;
const email = () => `auto.${Date.now()}.${++seq}@demo.kz`;
const cases = [
  ['TC-01', 200, (h) => h('GET', '/api/users')],
  ['TC-02', 200, (h) => h('GET', '/api/users/2')],
  ['TC-03', 404, (h) => h('GET', '/api/users/999')],
  ['TC-04', 400, (h) => h('GET', '/api/users/abc')],
  ['TC-05', 201, (h) => h('POST', '/api/users', { name: 'Auto', email: email(), age: 22 })],
  ['TC-06', 400, (h) => h('POST', '/api/users', { email: email(), age: 22 })],
  ['TC-07', 422, (h) => h('POST', '/api/users', { name: 'Test', email: 'auto@@demo', age: 22 })],
  ['TC-08', 409, (h) => h('POST', '/api/users', { name: 'Duplicate', email: 'aigerim@demo.kz', age: 30 })],
  ['TC-09', 200, (h) => h('PUT', '/api/users/3', { age: 18 })],
  ['TC-10', 422, (h) => h('POST', '/api/users', { name: 'Y', email: email(), age: 17 })],
  ['TC-11', 200, (h) => h('PUT', '/api/users/4', { age: 65 })],
  ['TC-12', 422, (h) => h('POST', '/api/users', { name: 'O', email: email(), age: 66 })],
  ['TC-13', 201, (h) => h('POST', '/api/users', { name: 'Plus', email: `user+tag.${Date.now()}@demo.kz`, age: 30 })],
];

let exit = 0;
for (const version of ['v1.0', 'v1.1']) {
  const h = make(version);
  let passed = 0;
  const lines = [];
  for (const [id, expect, fn] of cases) {
    const r = fn(h);
    const ok = r.status === expect;
    if (ok) passed++; else exit = 1;
    lines.push(`  ${ok ? 'PASS' : 'FAIL'}  ${id}  expect ${expect}, got ${r.status}`);
  }
  // TC-14: POST -> DELETE -> GET 404
  const create = h('POST', '/api/users', { name: 'Cycle', email: email(), age: 28 });
  const id = create.status === 201 ? create.body.id : null;
  const del = id !== null ? h('DELETE', `/api/users/${id}`) : { status: -1 };
  const get = id !== null ? h('GET', `/api/users/${id}`) : { status: -1 };
  const ok14 = create.status === 201 && del.status === 204 && get.status === 404;
  if (ok14) passed++; else exit = 1;
  lines.push(`  ${ok14 ? 'PASS' : 'FAIL'}  TC-14  expect 201/204/404, got ${create.status}/${del.status}/${get.status}`);
  console.log(`${version}: ${passed}/14 passed`);
  console.log(lines.join('\n'));
}
process.exit(exit);

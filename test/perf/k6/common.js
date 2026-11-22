import http from 'k6/http';
import { check, fail } from 'k6';

// Configuração por variável do k6 (-e): BASE_URL e PERF_PASSWORD, os mesmos da massa de carga.
export const BASE_URL = __ENV.BASE_URL ?? 'http://localhost:3000/v1';
export const PASSWORD = __ENV.PERF_PASSWORD ?? 'Carga!2026perf';
export const STUDENTS = Number(__ENV.PERF_STUDENTS ?? 200);

export function login(email) {
  const res = http.post(`${BASE_URL}/auth/login`, JSON.stringify({ email, password: PASSWORD }), {
    headers: { 'Content-Type': 'application/json' },
    tags: { name: 'login' },
  });
  if (!check(res, { 'login 200': (r) => r.status === 200 }))
    fail(`login de ${email}: ${res.status}`);
  return res.json('data.accessToken');
}

export const auth = (token) => ({
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
});

/** UUID v7 aproximado (tempo + aleatório), suficiente para ids de mutação do teste. */
export function uuid() {
  const time = Date.now().toString(16).padStart(12, '0');
  const rand = () =>
    Math.floor(Math.random() * 0x10000)
      .toString(16)
      .padStart(4, '0');
  const variant = (8 + Math.floor(Math.random() * 4)).toString(16);
  return `${time.slice(0, 8)}-${time.slice(8, 12)}-7${rand().slice(1)}-${variant}${rand().slice(1)}-${rand()}${rand()}${rand()}`;
}

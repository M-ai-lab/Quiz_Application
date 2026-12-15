import { QUIZZES } from './mockData.js';

const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';
const BASE = import.meta.env.VITE_API_URL;

/* ---------- Real backend (REST + JWT) ---------- */
async function request(path, options = {}) {
  const token = localStorage.getItem('qh_token');
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Something went wrong');
  return data;
}

const realApi = {
  register: (body) => request('/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  login: (body) => request('/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  getQuizzes: () => request('/quizzes'),
  getQuiz: (id) => request(`/quizzes/${id}`),
  submitQuiz: (id, answers) => request(`/quizzes/${id}/submit`, { method: 'POST', body: JSON.stringify({ answers }) }),
  getLeaderboard: () => request('/leaderboard'),
};

/* ---------- Mock backend (localStorage) ---------- */
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const delay = (v) => new Promise((r) => setTimeout(() => r(v), 200));

const mockApi = {
  async register({ name, email, password }) {
    const users = read('qh_users', []);
    if (users.some((u) => u.email === email)) throw new Error('Email already registered');
    const user = { id: crypto.randomUUID(), name, email, password };
    write('qh_users', [...users, user]);
    return delay({ user: { id: user.id, name, email }, token: 'mock-token' });
  },
  async login({ email, password }) {
    const u = read('qh_users', []).find((x) => x.email === email && x.password === password);
    if (!u) throw new Error('Invalid email or password');
    return delay({ user: { id: u.id, name: u.name, email }, token: 'mock-token' });
  },
  async getQuizzes() {
    return delay(QUIZZES.map(({ questions, ...q }) => ({ ...q, questionCount: questions.length })));
  },
  async getQuiz(id) {
    const q = QUIZZES.find((x) => x.id === id);
    if (!q) throw new Error('Quiz not found');
    // never send the correct answers to the client
    return delay({ ...q, questions: q.questions.map(({ correct, ...rest }) => rest) });
  },
  async submitQuiz(id, answers) {
    const q = QUIZZES.find((x) => x.id === id);
    const review = q.questions.map((qu) => ({
      questionId: qu.id, correct: qu.correct, selected: answers[qu.id] ?? null,
    }));
    const score = review.filter((r) => r.correct === r.selected).length;
    const user = read('qh_user', {});
    write('qh_scores', [
      ...read('qh_scores', []),
      { name: user.name || 'Guest', quiz: q.title, score, total: q.questions.length, date: new Date().toISOString() },
    ]);
    return delay({ score, total: q.questions.length, review });
  },
  async getLeaderboard() {
    const rows = read('qh_scores', []).sort((a, b) => b.score / b.total - a.score / a.total || new Date(b.date) - new Date(a.date));
    return delay(rows.slice(0, 20));
  },
};

export const api = USE_MOCK ? mockApi : realApi;

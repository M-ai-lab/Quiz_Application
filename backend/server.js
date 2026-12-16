const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('./db');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

const SECRET = process.env.JWT_SECRET || 'mysecret';

// ================= MIDDLEWARE =================
const authenticate = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Unauthorized' });
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
};

// ================= 1. STRICT SIGNUP =================
app.post('/api/auth/signup', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'All fields are required' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const existing = await pool.query(
      'SELECT id FROM users WHERE LOWER(email)=LOWER($1)',
      [cleanEmail]
    );
    if (existing.rows.length > 0) {
      return res.status(400).json({ error: 'Email already registered' });
    }

    const hash = await bcrypt.hash(password, 10);
    const r = await pool.query(
      'INSERT INTO users (name, email, password_hash, role) VALUES ($1,$2,$3,$4) RETURNING id,name,email,role',
      [name.trim(), cleanEmail, hash, 'student']
    );

    res.json(r.rows[0]);
  } catch (err) {
    console.error('SIGNUP ERROR:', err.message);
    res.status(400).json({ error: 'Signup failed' });
  }
});

// ================= 2. STRICT LOGIN =================
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const r = await pool.query(
      'SELECT * FROM users WHERE LOWER(email)=LOWER($1)',
      [cleanEmail]
    );
    const u = r.rows[0];

    if (!u) return res.status(401).json({ error: 'Invalid email or password' });

    const ok = await bcrypt.compare(password, u.password_hash);
    if (!ok) return res.status(401).json({ error: 'Invalid email or password' });

    const token = jwt.sign(
      { id: u.id, name: u.name, role: u.role },
      SECRET,
      { expiresIn: '1d' }
    );

    res.json({
      token,
      user: { id: u.id, name: u.name, email: u.email, role: u.role },
    });
  } catch (err) {
    console.error('LOGIN ERROR:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// ================= 3. DASHBOARD =================
app.get('/api/dashboard', async (_, res) => {
  try {
    const quizzes = await pool.query(`
      SELECT q.*, c.name AS category_name,
        (SELECT COUNT(*) FROM questions WHERE quiz_id=q.id) AS question_count
      FROM quizzes q
      JOIN categories c ON q.category_id=c.id
      ORDER BY q.id
    `);
    res.json({ quizzes: quizzes.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================= 4. TOPICS =================
app.get('/api/topics/:categoryId', async (req, res) => {
  try {
    const r = await pool.query(
      'SELECT * FROM topics WHERE category_id=$1 ORDER BY id',
      [req.params.categoryId]
    );
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================= 5. FETCH RANDOM QUESTIONS =================
app.get('/api/quizzes/:id', authenticate, async (req, res) => {
  try {
    const quizId = Number(req.params.id);
    const { topic } = req.query;

    const quizRes = await pool.query('SELECT * FROM quizzes WHERE id=$1', [quizId]);
    const quiz = quizRes.rows[0];
    if (!quiz) return res.status(404).json({ error: 'Quiz not found' });

    let topicId = null;
    if (topic && topic !== 'All') {
      const tRes = await pool.query(
        'SELECT id FROM topics WHERE category_id=$1 AND name=$2',
        [quiz.category_id, topic]
      );
      if (tRes.rows[0]) topicId = tRes.rows[0].id;
    }

    const qRes = topicId
      ? await pool.query(
          `SELECT id, question_text, option_a, option_b, option_c, option_d, correct_option
           FROM questions WHERE quiz_id=$1 AND topic_id=$2
           ORDER BY RANDOM() LIMIT 10`,
          [quizId, topicId]
        )
      : await pool.query(
          `SELECT id, question_text, option_a, option_b, option_c, option_d, correct_option
           FROM questions WHERE quiz_id=$1
           ORDER BY RANDOM() LIMIT 10`,
          [quizId]
        );

    if (qRes.rows.length === 0) {
      return res.status(404).json({ error: `No questions found for ${topic}` });
    }

    res.json({
      quiz: { ...quiz, duration_seconds: quiz.duration_seconds || 20 },
      questions: qRes.rows,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================= 6. SUBMIT QUIZ =================
app.post('/api/quizzes/:id/submit', authenticate, async (req, res) => {
  try {
    const { answers = {}, topic } = req.body;
    const userId = req.user.id;

    const questionIds = Object.keys(answers).map(Number).filter(Boolean);
    if (questionIds.length === 0) {
      return res.status(400).json({ error: 'No answers submitted' });
    }

    const qRes = await pool.query(
      'SELECT id, correct_option FROM questions WHERE id = ANY($1::int[])',
      [questionIds]
    );

    let correct = 0;
    let wrong = 0;
    let unanswered = 0;
    const review = [];

    qRes.rows.forEach((q) => {
      const ua = answers[q.id] || null;
      const ok = ua === q.correct_option;
      if (ok) correct++;
      else if (!ua) unanswered++;
      else wrong++;

      review.push({
        questionId: q.id,
        userAnswer: ua,
        correctAnswer: q.correct_option,
        isCorrect: ok,
      });
    });

    const total = qRes.rows.length;
    const percentage = total ? ((correct / total) * 100).toFixed(2) : 0;

    let topicId = null;
    if (topic) {
      const t = await pool.query('SELECT id FROM topics WHERE name=$1 LIMIT 1', [topic]);
      if (t.rows[0]) topicId = t.rows[0].id;
    }

    const attempt = await pool.query(
      `INSERT INTO attempts
       (user_id, quiz_id, topic_id, score, total_questions, correct_count, wrong_count, unanswered_count, percentage)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [userId, req.params.id, topicId, correct, total, correct, wrong, unanswered, percentage]
    );

    res.json({
      result: attempt.rows[0],
      score: correct,
      correct,
      wrong,
      unanswered,
      total,
      percentage,
      review,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================= 7. STUDENT HISTORY =================
app.get('/api/student/history', authenticate, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT a.id, q.title AS quiz_title, t.name AS topic_name,
              a.score, a.total_questions, a.correct_count, a.wrong_count,
              a.unanswered_count, a.percentage, a.completed_at
       FROM attempts a
       JOIN quizzes q ON a.quiz_id = q.id
       LEFT JOIN topics t ON a.topic_id = t.id
       WHERE a.user_id = $1
       ORDER BY a.completed_at DESC
       LIMIT 20`,
      [req.user.id]
    );
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================= 8. LEADERBOARD =================
app.get('/api/leaderboard', async (_, res) => {
  try {
    const r = await pool.query(`
      SELECT a.id, u.name, q.title AS quiz_title,
             a.score, a.total_questions, a.percentage, a.completed_at
      FROM attempts a
      JOIN users u ON a.user_id = u.id
      JOIN quizzes q ON a.quiz_id = q.id
      ORDER BY a.percentage DESC, a.completed_at ASC
      LIMIT 20
    `);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================= HEALTH =================
app.get('/api/health', (_, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Backend running on http://localhost:${PORT}`));
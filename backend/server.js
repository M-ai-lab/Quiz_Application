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

// ================= AUTH MIDDLEWARE =================
const authenticate = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Unauthorized' });
  try {
    req.user = jwt.verify(token, SECRET);
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid token' });
  }
};

// ================= 1. AUTH =================
app.post('/api/auth/signup', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    const hash = await bcrypt.hash(password, 10);
    const r = await pool.query(
      'INSERT INTO users (name,email,password_hash) VALUES ($1,$2,$3) RETURNING id,name,email,role',
      [name, email, hash]
    );
    res.json(r.rows[0]);
  } catch {
    res.status(400).json({ error: 'Email already exists' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const r = await pool.query('SELECT * FROM users WHERE email=$1', [email]);
    const u = r.rows[0];
    if (!u) return res.status(400).json({ error: 'User not found' });

    const ok = await bcrypt.compare(password, u.password_hash);
    if (!ok) return res.status(400).json({ error: 'Wrong password' });

    const token = jwt.sign({ id: u.id, name: u.name, role: u.role }, SECRET);
    res.json({
      token,
      user: { id: u.id, name: u.name, email: u.email, role: u.role },
    });
  } catch {
    res.status(500).json({ error: 'Server error' });
  }
});

// ================= 2. DASHBOARD =================
app.get('/api/dashboard', async (_, res) => {
  try {
    const quizzes = await pool.query(`
      SELECT q.*, c.name AS category_name,
        (SELECT COUNT(*) FROM questions WHERE quiz_id = q.id) AS question_count
      FROM quizzes q
      JOIN categories c ON q.category_id = c.id
      ORDER BY q.id
    `);
    res.json({ quizzes: quizzes.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================= 3. TOPICS BY CATEGORY =================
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

// ================= 4. FETCH RANDOM QUESTIONS FROM DB =================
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

    let qRes;
    if (topicId) {
      qRes = await pool.query(
        `SELECT id, question_text, option_a, option_b, option_c, option_d, correct_option
         FROM questions
         WHERE quiz_id=$1 AND topic_id=$2
         ORDER BY RANDOM() LIMIT 10`,
        [quizId, topicId]
      );
    } else {
      qRes = await pool.query(
        `SELECT id, question_text, option_a, option_b, option_c, option_d, correct_option
         FROM questions
         WHERE quiz_id=$1
         ORDER BY RANDOM() LIMIT 10`,
        [quizId]
      );
    }

    if (qRes.rows.length === 0) {
      return res.status(404).json({ error: `No questions found for topic ${topic}` });
    }

    res.json({
      quiz: { ...quiz, duration_seconds: quiz.duration_seconds || 20 },
      questions: qRes.rows,
    });
  } catch (err) {
    console.error('FETCH ERROR:', err);
    res.status(500).json({ error: err.message });
  }
});

// ================= 5. SUBMIT QUIZ =================
app.post('/api/quizzes/:id/submit', authenticate, async (req, res) => {
  try {
    const { answers = {} } = req.body;
    const questionIds = Object.keys(answers).map(Number).filter(Boolean);
    if (questionIds.length === 0) return res.status(400).json({ error: 'No answers submitted' });

    const qRes = await pool.query(
      'SELECT id, correct_option FROM questions WHERE id = ANY($1::int[])',
      [questionIds]
    );

    let score = 0;
    const review = [];
    qRes.rows.forEach((q) => {
      const ua = answers[q.id] || null;
      const ok = ua === q.correct_option;
      if (ok) score++;
      review.push({
        questionId: q.id,
        userAnswer: ua,
        correctAnswer: q.correct_option,
        isCorrect: ok,
      });
    });

    const total = qRes.rows.length;
    const percentage = total ? ((score / total) * 100).toFixed(2) : 0;

    const attempt = await pool.query(
      `INSERT INTO attempts (user_id,quiz_id,score,total_questions,percentage)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [req.user.id, req.params.id, score, total, percentage]
    );

    res.json({ result: attempt.rows[0], score, total, percentage, review });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================= 6. LEADERBOARD =================
app.get('/api/leaderboard', async (_, res) => {
  try {
    const r = await pool.query(`
      SELECT a.id, u.name, q.title AS quiz_title,
             a.score, a.total_questions, a.percentage, a.completed_at
      FROM attempts a
      JOIN users u ON a.user_id=u.id
      JOIN quizzes q ON a.quiz_id=q.id
      ORDER BY a.percentage DESC LIMIT 20
    `);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Backend running on http://localhost:${PORT}`));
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

// Dashboard works even without auth so quiz cards always show
app.get('/api/dashboard', async (req, res) => {
  try {
    const categories = await pool.query('SELECT * FROM categories');
    const quizzes = await pool.query(`
      SELECT q.*, c.name AS category_name,
        (SELECT COUNT(*) FROM questions WHERE quiz_id = q.id) AS question_count
      FROM quizzes q
      JOIN categories c ON q.category_id = c.id
      ORDER BY q.id
    `);
    res.json({ categories: categories.rows, quizzes: quizzes.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Return up to 10 questions for a quiz
app.get('/api/quizzes/:id', authenticate, async (req, res) => {
  try {
    const quiz = await pool.query('SELECT * FROM quizzes WHERE id=$1', [req.params.id]);
    const questions = await pool.query(
      `SELECT id, question_text, option_a, option_b, option_c, option_d
       FROM questions
       WHERE quiz_id = $1
       ORDER BY id
       LIMIT 10`,
      [req.params.id]
    );
    res.json({ quiz: quiz.rows[0], questions: questions.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/quizzes/:id/submit', authenticate, async (req, res) => {
  try {
    const { answers = {} } = req.body;
    const userId = req.user.id;
    const questionIds = Object.keys(answers).map(Number).filter(Boolean);

    const questions = await pool.query(
      'SELECT id, correct_option FROM questions WHERE quiz_id=$1 AND id = ANY($2::int[])',
      [req.params.id, questionIds]
    );

    let score = 0;
    const review = [];
    questions.rows.forEach((q) => {
      const userAnswer = answers[q.id] || null;
      const isCorrect = userAnswer === q.correct_option;
      if (isCorrect) score++;
      review.push({
        questionId: q.id,
        userAnswer,
        correctAnswer: q.correct_option,
        isCorrect,
      });
    });

    const total = questions.rows.length;
    const percentage = total ? ((score / total) * 100).toFixed(2) : 0;

    const attempt = await pool.query(
      `INSERT INTO attempts (user_id,quiz_id,score,total_questions,percentage)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [userId, req.params.id, score, total, percentage]
    );

    res.json({ result: attempt.rows[0], score, total, percentage, review });
  } catch (err) {
    console.error('SUBMIT ERROR:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/leaderboard', async (req, res) => {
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
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const axios = require('axios');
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

// ================= 1. REAL AUTHENTICATION =================
app.post('/api/auth/signup', async (req, res) => {
  try {
    const { name, email, password } = req.body;
    const hash = await bcrypt.hash(password, 10);
    const r = await pool.query(
      'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email, role',
      [name, email, hash]
    );
    res.json(r.rows[0]);
  } catch (err) {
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
app.get('/api/dashboard', async (req, res) => {
  try {
    const categories = await pool.query('SELECT * FROM categories');
    const quizzes = await pool.query(`
      SELECT q.*, c.name AS category_name
      FROM quizzes q
      JOIN categories c ON q.category_id = c.id
      ORDER BY q.id
    `);
    const quizzesWithCount = quizzes.rows.map((q) => ({
      ...q,
      question_count: 10,
      duration_seconds: q.duration_seconds || 20,
    }));
    res.json({ categories: categories.rows, quizzes: quizzesWithCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================= 3. ONLINE QUESTION FETCH =================
// Map quiz_id -> Open Trivia DB category ID
// 18 = Science: Computers, 19 = Science: Mathematics, 9 = General Knowledge
const categoryMap = {
  1: 18, // Java -> Computers
  2: 18, // Python -> Computers
  3: 18, // JavaScript -> Computers
  4: 19, // Aptitude -> Mathematics
  5: 18, // HTML -> Computers
  6: 18, // CSS -> Computers
};

const decodeHTML = (str = '') =>
  str
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&eacute;/g, 'é')
    .replace(/&rsquo;/g, "'")
    .replace(/&ldquo;/g, '"')
    .replace(/&rdquo;/g, '"');

app.get('/api/quizzes/:id', authenticate, async (req, res) => {
  try {
    const quizId = Number(req.params.id);
    const quiz = await pool.query('SELECT * FROM quizzes WHERE id=$1', [quizId]);
    const opentdbCat = categoryMap[quizId] || 18;

    const response = await axios.get(
      `https://opentdb.com/api.php?amount=10&category=${opentdbCat}&type=multiple`
    );

    const rawQuestions = response.data.results || [];

    if (rawQuestions.length === 0) {
      return res.status(502).json({ error: 'Online API returned no questions. Try again.' });
    }

    const questions = rawQuestions.map((item, idx) => {
      const options = [...item.incorrect_answers];
      const correctIndex = Math.floor(Math.random() * 4);
      options.splice(correctIndex, 0, item.correct_answer);
      const letters = ['A', 'B', 'C', 'D'];

      return {
        id: idx + 1,
        question_text: decodeHTML(item.question),
        option_a: decodeHTML(options[0]),
        option_b: decodeHTML(options[1]),
        option_c: decodeHTML(options[2]),
        option_d: decodeHTML(options[3]),
        correct_option: letters[correctIndex],
      };
    });

    res.json({ quiz: quiz.rows[0], questions });
  } catch (err) {
    console.error('TRIVIA FETCH ERROR:', err.message);
    res.status(500).json({ error: 'Failed to fetch questions from online API' });
  }
});

// ================= 4. SUBMIT QUIZ =================
app.post('/api/quizzes/:id/submit', authenticate, async (req, res) => {
  try {
    const { answers = {}, questions = [] } = req.body;
    const userId = req.user.id;

    let score = 0;
    const review = [];

    questions.forEach((q) => {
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

    const total = questions.length || 10;
    const percentage = total ? ((score / total) * 100).toFixed(2) : 0;

    const attempt = await pool.query(
      `INSERT INTO attempts (user_id, quiz_id, score, total_questions, percentage)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [userId, req.params.id, score, total, percentage]
    );

    res.json({ result: attempt.rows[0], score, total, percentage, review });
  } catch (err) {
    console.error('SUBMIT ERROR:', err);
    res.status(500).json({ error: err.message });
  }
});

// ================= 5. LEADERBOARD =================
app.get('/api/leaderboard', async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT a.id, u.name, q.title AS quiz_title,
             a.score, a.total_questions, a.percentage, a.completed_at
      FROM attempts a
      JOIN users u ON a.user_id=u.id
      JOIN quizzes q ON a.quiz_id=q.id
      ORDER BY a.percentage DESC
      LIMIT 20
    `);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Backend running on http://localhost:${PORT}`));
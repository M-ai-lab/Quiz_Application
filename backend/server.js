const express = require('express');
const cors = require('cors');
const admin = require('firebase-admin');
const path = require('path');
const pool = require('./db');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

// ================= FIREBASE ADMIN INIT =================
admin.initializeApp({
  credential: admin.credential.cert(
    path.resolve(__dirname, 'firebase-service-account.json')
  ),
});

// ================= MIDDLEWARE =================
const authenticate = async (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const decoded = await admin.auth().verifyIdToken(token);
    req.firebaseUid = decoded.uid;
    req.email = decoded.email;

    // Find or create user in PostgreSQL linked by firebase_uid
    let userRes = await pool.query(
      'SELECT * FROM users WHERE firebase_uid=$1 OR LOWER(email)=LOWER($2)',
      [decoded.uid, decoded.email]
    );

    if (userRes.rows.length === 0) {
      userRes = await pool.query(
        `INSERT INTO users (name, email, password_hash, role, firebase_uid)
         VALUES ($1, $2, 'firebase', 'student', $3) RETURNING *`,
        [decoded.name || decoded.email.split('@')[0], decoded.email, decoded.uid]
      );
    } else if (!userRes.rows[0].firebase_uid) {
      await pool.query(
        'UPDATE users SET firebase_uid=$1 WHERE id=$2',
        [decoded.uid, userRes.rows[0].id]
      );
    }

    req.user = userRes.rows[0];
    next();
  } catch (err) {
    console.error('Firebase verify error:', err.message);
    res.status(401).json({ error: 'Invalid token' });
  }
};

const requireFaculty = (req, res, next) => {
  if (req.user?.role !== 'faculty') {
    return res.status(403).json({ error: 'Faculty access required' });
  }
  next();
};

// ================= 1. PROFILE SYNC AFTER FIREBASE LOGIN =================
// Frontend calls this after Firebase signup/login to sync name/role in PostgreSQL
app.post('/api/auth/sync', authenticate, async (req, res) => {
  try {
    const { name, role } = req.body;
    const userId = req.user.id;

    const updated = await pool.query(
      `UPDATE users
       SET name = COALESCE($1, name),
           role = COALESCE($2, role)
       WHERE id = $3
       RETURNING id, name, email, role, firebase_uid`,
      [name || null, role === 'faculty' ? 'faculty' : role === 'student' ? 'student' : null, userId]
    );

    res.json(updated.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================= 2. DASHBOARD =================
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

// ================= 3. TOPICS =================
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

// ================= 4. FETCH RANDOM QUESTIONS =================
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

// ================= 5. SUBMIT QUIZ =================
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

// ================= 6. STUDENT HISTORY =================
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

// ================= 7. LEADERBOARD =================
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

// ================= 8. FACULTY CRUD =================
app.get('/api/faculty/questions', authenticate, requireFaculty, async (_, res) => {
  try {
    const r = await pool.query(`
      SELECT q.*, c.name AS category_name, t.name AS topic_name
      FROM questions q
      LEFT JOIN quizzes qz ON q.quiz_id = qz.id
      LEFT JOIN categories c ON qz.category_id = c.id
      LEFT JOIN topics t ON q.topic_id = t.id
      ORDER BY q.id DESC
    `);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/faculty/questions', authenticate, requireFaculty, async (req, res) => {
  try {
    const { quiz_id, topic_id, question_text, option_a, option_b, option_c, option_d, correct_option } = req.body;
    const r = await pool.query(
      `INSERT INTO questions (quiz_id, topic_id, question_text, option_a, option_b, option_c, option_d, correct_option)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [quiz_id, topic_id, question_text, option_a, option_b, option_c, option_d, correct_option]
    );
    res.json(r.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/faculty/questions/:id', authenticate, requireFaculty, async (req, res) => {
  try {
    const { quiz_id, topic_id, question_text, option_a, option_b, option_c, option_d, correct_option } = req.body;
    const r = await pool.query(
      `UPDATE questions SET quiz_id=$1, topic_id=$2, question_text=$3, option_a=$4,
       option_b=$5, option_c=$6, option_d=$7, correct_option=$8 WHERE id=$9 RETURNING *`,
      [quiz_id, topic_id, question_text, option_a, option_b, option_c, option_d, correct_option, req.params.id]
    );
    res.json(r.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/faculty/questions/:id', authenticate, requireFaculty, async (req, res) => {
  try {
    await pool.query('DELETE FROM questions WHERE id=$1', [req.params.id]);
    res.json({ message: 'Deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Backend running on http://localhost:${PORT}`));
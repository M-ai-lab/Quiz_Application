import React, { useState, useEffect } from 'react';
import axios from 'axios';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  updateProfile,
  signOut,
} from 'firebase/auth';
import { auth } from './firebase';
import {
  Trophy, LogOut, CheckCircle, XCircle, Bookmark, ArrowLeft, History
} from 'lucide-react';

const API = 'http://localhost:5000/api';

export default function App() {
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('user')) || null; }
    catch { return null; }
  });

  const [screen, setScreen] = useState('login');
  const [form, setForm] = useState({
    name: '', email: '', password: '', isLogin: true
  });

  const [quizzes, setQuizzes] = useState([]);
  const [topics, setTopics] = useState([]);
  const [selectedQuiz, setSelectedQuiz] = useState(null);
  const [selectedTopic, setSelectedTopic] = useState('');

  const [activeQuiz, setActiveQuiz] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [currentQ, setCurrentQ] = useState(0);
  const [answers, setAnswers] = useState({});
  const [bookmarks, setBookmarks] = useState({});
  const [revision, setRevision] = useState({});
  const [filterMode, setFilterMode] = useState('all');
  const [timeLeft, setTimeLeft] = useState(20);
  const [result, setResult] = useState(null);

  const [leaderboard, setLeaderboard] = useState([]);
  const [historyList, setHistoryList] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const token = localStorage.getItem('token');
  const authHeaders = token ? { headers: { Authorization: `Bearer ${token}` } } : {};

  useEffect(() => {
    if (user) {
      axios
        .get(`${API}/dashboard`, authHeaders)
        .then(res => setQuizzes(res.data.quizzes))
        .catch(err => console.error(err));
    }
  }, [user]);

  // Timer per question -> auto next when time runs out
  useEffect(() => {
    if (screen !== 'quiz' || questions.length === 0 || isSubmitting) return;
    if (timeLeft <= 0) {
      if (currentQ < questions.length - 1) {
        setCurrentQ(p => p + 1);
        setTimeLeft(activeQuiz?.duration_seconds || 20);
      } else {
        submitQuiz();
      }
      return;
    }
    const t = setInterval(() => setTimeLeft(p => p - 1), 1000);
    return () => clearInterval(t);
  }, [timeLeft, screen, currentQ, questions, isSubmitting]);

  // ================= FIREBASE AUTH =================
  const handleAuth = async (e) => {
    e.preventDefault();
    try {
      if (form.isLogin) {
        const cred = await signInWithEmailAndPassword(
          auth,
          form.email.trim(),
          form.password
        );
        const idToken = await cred.user.getIdToken();

        const { data: syncedUser } = await axios.post(
          `${API}/auth/sync`,
          { name: cred.user.displayName || form.email.split('@')[0] },
          { headers: { Authorization: `Bearer ${idToken}` } }
        );

        const userObj = {
          id: syncedUser.id,
          uid: cred.user.uid,
          name: syncedUser.name || cred.user.displayName || form.email.split('@')[0],
          email: syncedUser.email || cred.user.email,
          role: syncedUser.role,
        };

        localStorage.setItem('token', idToken);
        localStorage.setItem('user', JSON.stringify(userObj));
        setUser(userObj);
        setScreen('select');
      } else {
        const cred = await createUserWithEmailAndPassword(
          auth,
          form.email.trim(),
          form.password
        );
        await updateProfile(cred.user, { displayName: form.name.trim() });

        const idToken = await cred.user.getIdToken();
        await axios.post(
          `${API}/auth/sync`,
          { name: form.name.trim() },
          { headers: { Authorization: `Bearer ${idToken}` } }
        );

        alert('Account created! Please login now.');
        setForm({ ...form, isLogin: true });
      }
    } catch (err) {
      console.error(err);
      let msg = 'Invalid email or password';
      if (err.code === 'auth/user-not-found') msg = 'User not found';
      else if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential')
        msg = 'Wrong email or password';
      else if (err.code === 'auth/email-already-in-use') msg = 'Email already registered';
      else if (err.code === 'auth/invalid-email') msg = 'Invalid email format';
      else if (err.code === 'auth/weak-password') msg = 'Password must be at least 6 characters';
      else if (err.code === 'auth/operation-not-allowed') msg = 'Enable Email/Password in Firebase Console';
      else if (err.response?.data?.error) msg = err.response.data.error;
      alert(msg);
    }
  };

  const handleLogout = async () => {
    try { await signOut(auth); } catch {}
    localStorage.clear();
    setUser(null);
    setScreen('login');
  };

  const chooseQuiz = async (quiz) => {
    setSelectedQuiz(quiz);
    const { data } = await axios.get(`${API}/topics/${quiz.category_id}`);
    setTopics(data);
    setSelectedTopic(data[0]?.name || '');
    setScreen('topic');
  };

  const startQuiz = async () => {
    try {
      const { data } = await axios.get(
        `${API}/quizzes/${selectedQuiz.id}?topic=${encodeURIComponent(selectedTopic)}`,
        authHeaders
      );
      if (!data.questions?.length) return alert(`No questions found for ${selectedTopic}`);
      setActiveQuiz(data.quiz);
      setQuestions(data.questions);
      setCurrentQ(0);
      setAnswers({});
      setBookmarks({});
      setRevision({});
      setFilterMode('all');
      setTimeLeft(data.quiz?.duration_seconds || 20);
      setIsSubmitting(false);
      setScreen('quiz');
    } catch (err) {
      alert(err.response?.data?.error || 'Could not load questions');
    }
  };

  const submitQuiz = async () => {
    if (screen !== 'quiz' || isSubmitting) return;
    setIsSubmitting(true);
    try {
      const { data } = await axios.post(
        `${API}/quizzes/${activeQuiz.id}/submit`,
        { answers, topic: selectedTopic },
        authHeaders
      );
      setResult(data);
      setScreen('result');
    } catch (err) {
      alert('Error submitting quiz: ' + (err.response?.data?.error || err.message));
    } finally {
      setIsSubmitting(false);
    }
  };

  const loadLeaderboard = async () => {
    const { data } = await axios.get(`${API}/leaderboard`);
    setLeaderboard(data);
    setScreen('leaderboard');
  };

  const loadHistory = async () => {
    const { data } = await axios.get(`${API}/student/history`, authHeaders);
    setHistoryList(data);
    setScreen('history');
  };

  // ================= 1. LOGIN / SIGNUP =================
  if (!user || screen === 'login') {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-2xl w-full max-w-md shadow-xl">
          <h1 className="text-3xl font-extrabold text-center text-blue-600 mb-2">SSM Quiz</h1>
          <p className="text-center text-slate-500 mb-6">
            {form.isLogin ? 'Sign in to continue' : 'Create your account'}
          </p>
          <form onSubmit={handleAuth} className="space-y-4">
            {!form.isLogin && (
              <input
                required
                placeholder="Full Name"
                className="w-full border p-3 rounded-lg"
                value={form.name}
                onChange={e => setForm({ ...form, name: e.target.value })}
              />
            )}
            <input
              required
              type="email"
              placeholder="Email"
              className="w-full border p-3 rounded-lg"
              value={form.email}
              onChange={e => setForm({ ...form, email: e.target.value })}
            />
            <input
              required
              type="password"
              placeholder="Password"
              className="w-full border p-3 rounded-lg"
              value={form.password}
              onChange={e => setForm({ ...form, password: e.target.value })}
            />
            <button className="w-full bg-blue-600 text-white py-3 rounded-lg font-bold hover:bg-blue-700">
              {form.isLogin ? 'Login' : 'Sign Up'}
            </button>
          </form>
          <p
            className="text-center text-sm mt-4 cursor-pointer text-slate-600"
            onClick={() => setForm({ ...form, isLogin: !form.isLogin })}
          >
            {form.isLogin ? "Don't have an account? Sign up" : 'Already have an account? Login'}
          </p>
        </div>
      </div>
    );
  }

  // ================= 2. SELECT QUIZ TYPE =================
  if (screen === 'select') {
    return (
      <div className="min-h-screen bg-slate-50 p-8">
        <div className="max-w-5xl mx-auto">
          <div className="flex justify-between items-center mb-8">
            <h1 className="text-2xl font-bold text-slate-800">
              Welcome, {user.name}
            </h1>
            <div className="flex gap-4">
              <button
                onClick={loadHistory}
                className="flex items-center gap-2 bg-white px-4 py-2 rounded-lg border font-medium"
              >
                <History size={16} /> My History
              </button>
              <button
                onClick={loadLeaderboard}
                className="flex items-center gap-2 bg-white px-4 py-2 rounded-lg border font-medium"
              >
                <Trophy size={16} /> Leaderboard
              </button>
              <button
                onClick={handleLogout}
                className="flex items-center gap-2 text-red-500 font-medium"
              >
                <LogOut size={16} /> Logout
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {quizzes.map(q => (
              <div key={q.id} className="bg-white p-6 rounded-2xl shadow border border-slate-100">
                <span className="text-xs font-bold text-blue-600 uppercase">{q.category_name}</span>
                <h3 className="text-lg font-bold mt-1 mb-2 text-slate-800">{q.title}</h3>
                <p className="text-sm text-slate-500 mb-4">
                  {q.question_count} Questions • ⏱ {q.duration_seconds || 20}s per question
                </p>
                <button
                  onClick={() => chooseQuiz(q)}
                  className="w-full bg-[#1e6091] text-white py-2.5 rounded-xl font-semibold hover:bg-blue-800"
                >
                  Select Quiz
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ================= 3. SELECT TOPIC =================
  if (screen === 'topic') {
    return (
      <div className="min-h-screen bg-slate-50 p-8 flex items-center justify-center">
        <div className="bg-white p-8 rounded-2xl shadow max-w-xl w-full">
          <button
            onClick={() => setScreen('select')}
            className="flex items-center gap-2 text-slate-600 hover:text-indigo-600 font-medium mb-6"
          >
            <ArrowLeft size={18} /> Back to Quiz Types
          </button>
          <h2 className="text-2xl font-bold mb-1">{selectedQuiz?.title}</h2>
          <p className="text-slate-500 mb-6">Choose a Topic</p>
          <div className="flex flex-wrap gap-2 mb-8">
            {topics.map(t => (
              <button
                key={t.id}
                onClick={() => setSelectedTopic(t.name)}
                className={`px-4 py-2 rounded-full border font-medium ${
                  selectedTopic === t.name ? 'bg-indigo-600 text-white' : 'bg-white'
                }`}
              >
                {t.name}
              </button>
            ))}
          </div>
          <button
            onClick={startQuiz}
            className="w-full bg-indigo-600 text-white py-3 rounded-xl font-bold"
          >
            Start Quiz ({selectedTopic})
          </button>
        </div>
      </div>
    );
  }

  // ================= 4. QUIZ SCREEN =================
  if (screen === 'quiz' && questions.length > 0) {
    const currentQuestion = questions[currentQ];
    const isBookmarked = !!bookmarks[currentQuestion.id];
    const isRevision = !!revision[currentQuestion.id];

    const goToQuestion = (idx) => {
      if (idx >= 0 && idx < questions.length) {
        setCurrentQ(idx);
        setTimeLeft(activeQuiz?.duration_seconds || 20);
      }
    };

    const findNextFiltered = (startIdx, dir) => {
      let i = startIdx + dir;
      while (i >= 0 && i < questions.length) {
        const q = questions[i];
        if (filterMode === 'bookmarked' && bookmarks[q.id]) return i;
        if (filterMode === 'unanswered' && !answers[q.id]) return i;
        if (filterMode === 'revision' && revision[q.id]) return i;
        i += dir;
      }
      return -1;
    };

    const handleFilterClick = (mode) => {
      if (mode === filterMode) return setFilterMode('all');
      setFilterMode(mode);
      const idx = questions.findIndex(q => {
        if (mode === 'bookmarked') return bookmarks[q.id];
        if (mode === 'unanswered') return !answers[q.id];
        if (mode === 'revision') return revision[q.id];
        return true;
      });
      if (idx !== -1) { setCurrentQ(idx); setTimeLeft(activeQuiz?.duration_seconds || 20); }
      else alert(`No ${mode} questions found.`);
    };

    return (
      <div className="min-h-screen bg-slate-50 p-6">
        <div className="max-w-6xl mx-auto flex gap-6">
          <div className="flex-1 bg-white p-8 rounded-2xl shadow border border-slate-100">
            <button
              onClick={() => setScreen('topic')}
              className="flex items-center gap-2 text-slate-600 hover:text-indigo-600 text-sm font-medium mb-4"
            >
              <ArrowLeft size={16} /> Back to Topics
            </button>

            <div className="flex justify-between items-center mb-6">
              <div className="inline-block bg-slate-100 text-slate-700 text-xs font-bold px-3 py-1 rounded-full">
                Question: {currentQ + 1} / {questions.length}
              </div>
              {filterMode !== 'all' && (
                <span className="text-xs font-bold uppercase px-3 py-1 rounded-full bg-indigo-100 text-indigo-700">
                  Showing: {filterMode}
                </span>
              )}
            </div>

            <div className="flex justify-between items-start gap-4 mb-8">
              <h2 className="text-2xl font-bold text-slate-800">{currentQuestion.question_text}</h2>
              <button
                onClick={() => setBookmarks({ ...bookmarks, [currentQuestion.id]: !isBookmarked })}
                className={`p-2.5 rounded-full ${
                  isBookmarked ? 'bg-amber-100 text-amber-600' : 'bg-indigo-600 text-white'
                }`}
              >
                <Bookmark size={18} />
              </button>
            </div>

            <div className="space-y-4">
              {['A', 'B', 'C', 'D'].map(opt => {
                const selected = answers[currentQuestion.id] === opt;
                return (
                  <button
                    key={opt}
                    onClick={() => setAnswers({ ...answers, [currentQuestion.id]: opt })}
                    className={`w-full p-4 rounded-xl text-left font-medium flex items-center gap-4 border transition ${
                      selected
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`w-9 h-9 rounded-lg flex items-center justify-center font-bold ${
                        selected ? 'bg-white text-indigo-700' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {opt}
                    </span>
                    {currentQuestion[`option_${opt.toLowerCase()}`]}
                  </button>
                );
              })}
            </div>

            <div className="flex gap-3 mt-8">
              <button
                onClick={() => goToQuestion(0)}
                disabled={currentQ === 0}
                className="px-4 py-2 bg-slate-200 rounded-lg font-semibold disabled:opacity-40"
              >First</button>
              <button
                onClick={() => goToQuestion(currentQ - 1)}
                disabled={currentQ === 0}
                className="px-4 py-2 bg-slate-200 rounded-lg font-semibold disabled:opacity-40"
              >Back</button>
              {currentQ < questions.length - 1 ? (
                <button
                  onClick={() => {
                    const nextIdx = filterMode === 'all' ? currentQ + 1 : findNextFiltered(currentQ, 1);
                    goToQuestion(nextIdx === -1 ? currentQ + 1 : nextIdx);
                  }}
                  className="px-5 py-2 bg-indigo-600 text-white font-bold rounded-lg"
                >Next</button>
              ) : (
                <button
                  onClick={submitQuiz}
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-emerald-600 text-white font-bold rounded-lg"
                >
                  {isSubmitting ? 'Submitting...' : 'Submit Quiz'}
                </button>
              )}
              <button
                onClick={() => goToQuestion(questions.length - 1)}
                className="px-4 py-2 bg-slate-200 rounded-lg font-semibold"
              >Last</button>
            </div>
          </div>

          <div className="w-72 space-y-6">
            <div className="bg-white p-6 rounded-2xl shadow border border-slate-100 text-center">
              <div className="w-24 h-24 mx-auto rounded-full border-8 border-emerald-600 flex items-center justify-center text-2xl font-bold text-emerald-700 mb-3">
                0:{timeLeft.toString().padStart(2, '0')}
              </div>
              <p className="text-sm text-slate-600 font-medium">Timer Remaining:</p>
            </div>

            <div className="bg-white p-5 rounded-2xl shadow border border-slate-100 space-y-3">
              <button
                onClick={() => handleFilterClick('bookmarked')}
                className={`w-full py-2 rounded-full text-sm font-semibold ${
                  filterMode === 'bookmarked' ? 'bg-amber-500 text-white' : 'bg-indigo-600 text-white'
                }`}
              >
                View Bookmarked ({Object.values(bookmarks).filter(Boolean).length})
              </button>
              <button
                onClick={() => handleFilterClick('unanswered')}
                className={`w-full border py-2 rounded-full text-sm font-semibold ${
                  filterMode === 'unanswered'
                    ? 'bg-indigo-100 border-indigo-600 text-indigo-700'
                    : 'text-slate-700'
                }`}
              >
                View Un Answered ({questions.filter(q => !answers[q.id]).length})
              </button>
              <button
                onClick={() => setRevision({ ...revision, [currentQuestion.id]: !isRevision })}
                className={`w-full border py-2 rounded-full text-sm font-semibold ${
                  isRevision ? 'bg-emerald-600 text-white border-emerald-600' : 'text-slate-700'
                }`}
              >
                {isRevision ? 'Saved for Revision ✓' : 'Save for Revision'}
              </button>
              {filterMode !== 'all' && (
                <button
                  onClick={() => setFilterMode('all')}
                  className="w-full text-xs text-indigo-600 underline"
                >
                  Clear Filter (Show All)
                </button>
              )}
              <div className="flex flex-wrap gap-2 pt-2">
                {questions.map((q, idx) => {
                  const dimmed =
                    (filterMode === 'bookmarked' && !bookmarks[q.id]) ||
                    (filterMode === 'unanswered' && answers[q.id]) ||
                    (filterMode === 'revision' && !revision[q.id]);
                  return (
                    <button
                      key={idx}
                      onClick={() => goToQuestion(idx)}
                      className={`w-8 h-8 rounded-lg text-sm font-bold border ${
                        idx === currentQ
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : dimmed
                          ? 'bg-slate-100 text-slate-300 border-slate-100'
                          : revision[q.id]
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                          : 'bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ================= 5. RESULT SCREEN =================
  if (screen === 'result' && result) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4">
        <div className="bg-white max-w-lg w-full p-8 rounded-3xl shadow-xl">
          <button
            onClick={() => setScreen('select')}
            className="flex items-center gap-2 text-slate-600 hover:text-indigo-600 font-medium mb-4"
          >
            <ArrowLeft size={18} /> Back to Quiz List
          </button>

          <h2 className="text-3xl font-extrabold text-purple-700 text-center">Good Job!</h2>
          <p className="text-5xl font-black text-center my-4 text-slate-800">
            {Math.round(result.percentage)}%
          </p>

          <div className="flex justify-around mb-4 text-center">
            <div>
              <p className="text-xs text-slate-500">CORRECT</p>
              <p className="text-xl font-bold text-emerald-600">{result.correct}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">WRONG</p>
              <p className="text-xl font-bold text-rose-600">{result.wrong}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">UNANSWERED</p>
              <p className="text-xl font-bold text-slate-600">{result.unanswered}</p>
            </div>
          </div>

          <p className="text-center text-slate-600 mb-6">
            Score: {result.score} / {result.total}
          </p>

          <div className="space-y-2 mb-6 max-h-60 overflow-y-auto">
            {result.review?.map((r, i) => (
              <div
                key={i}
                className="flex justify-between items-center p-3 bg-slate-50 rounded-xl text-sm"
              >
                <span>Q{i + 1}</span>
                <span>
                  Your: <b>{r.userAnswer || 'N/A'}</b> • Correct: <b>{r.correctAnswer}</b>
                </span>
                {r.isCorrect ? (
                  <CheckCircle className="text-emerald-500" size={18} />
                ) : (
                  <XCircle className="text-rose-500" size={18} />
                )}
              </div>
            ))}
          </div>
          <button
            onClick={() => setScreen('select')}
            className="w-full bg-blue-600 text-white py-3 rounded-xl font-bold"
          >
            Back to Quiz List
          </button>
        </div>
      </div>
    );
  }

  // ================= 6. STUDENT HISTORY =================
  if (screen === 'history') {
    return (
      <div className="min-h-screen bg-slate-50 p-8">
        <div className="max-w-4xl mx-auto bg-white p-6 rounded-2xl shadow">
          <button
            onClick={() => setScreen('select')}
            className="flex items-center gap-2 text-slate-600 hover:text-indigo-600 font-medium mb-4"
          >
            <ArrowLeft size={18} /> Back to Quiz Types
          </button>
          <h2 className="text-xl font-bold mb-6">📜 My Quiz History</h2>
          {historyList.length === 0 && (
            <p className="text-slate-500">No attempts yet.</p>
          )}
          {historyList.map(h => (
            <div key={h.id} className="border-b py-3 flex justify-between items-center text-sm">
              <div>
                <p className="font-semibold">{h.quiz_title} — {h.topic_name || 'All'}</p>
                <p className="text-slate-500">
                  Correct: {h.correct_count}, Wrong: {h.wrong_count}, Unanswered: {h.unanswered_count}
                </p>
              </div>
              <div className="text-right">
                <p className="font-bold text-indigo-600">{Math.round(h.percentage)}%</p>
                <p className="text-xs text-slate-400">{h.score}/{h.total_questions}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ================= 7. LEADERBOARD =================
  if (screen === 'leaderboard') {
    return (
      <div className="min-h-screen bg-slate-50 p-8">
        <div className="max-w-3xl mx-auto bg-white p-6 rounded-2xl shadow">
          <button
            onClick={() => setScreen('select')}
            className="flex items-center gap-2 text-slate-600 hover:text-indigo-600 font-medium mb-4"
          >
            <ArrowLeft size={18} /> Back to Quiz Types
          </button>
          <h2 className="text-xl font-bold mb-6">🏆 Leaderboard</h2>
          {leaderboard.map((r, i) => (
            <div key={i} className="flex justify-between p-3 border-b">
              <span>#{i + 1} {r.name} — {r.quiz_title}</span>
              <b>{Math.round(r.percentage)}%</b>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return null;
}
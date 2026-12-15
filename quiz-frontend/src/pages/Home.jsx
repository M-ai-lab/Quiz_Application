import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../services/api.js';

export default function Home() {
  const [quizzes, setQuizzes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');

  useEffect(() => {
    api.getQuizzes().then(setQuizzes).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, []);

  const categories = useMemo(() => ['All', ...new Set(quizzes.map((q) => q.category))], [quizzes]);
  const visible = quizzes.filter(
    (q) => (category === 'All' || q.category === category) && q.title.toLowerCase().includes(search.toLowerCase())
  );

  if (loading) return <p className="muted">Loading quizzes…</p>;
  if (error) return <p className="error">{error}</p>;

  return (
    <>
      <h1>Pick a quiz</h1>
      <div className="toolbar">
        <input placeholder="Search quizzes" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          {categories.map((c) => <option key={c}>{c}</option>)}
        </select>
      </div>
      {visible.length === 0 && <p className="muted">No quizzes match your search. Try a different keyword or category.</p>}
      <div className="grid">
        {visible.map((q) => (
          <div className="card" key={q.id}>
            <span className="tag">{q.category}</span>
            <h2>{q.title}</h2>
            <p className="muted">{q.description}</p>
            <p className="muted">{q.questionCount} questions, {q.timeLimit}s</p>
            <Link className="btn" to={`/quiz/${q.id}`}>Start quiz</Link>
          </div>
        ))}
      </div>
    </>
  );
}

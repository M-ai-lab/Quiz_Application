import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../services/api.js';

export default function Quiz() {
  const { id } = useParams();
  const nav = useNavigate();
  const [quiz, setQuiz] = useState(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState({});
  const [left, setLeft] = useState(0);
  const [error, setError] = useState('');
  const submitted = useRef(false);
  const answersRef = useRef({});
  answersRef.current = answers;

  useEffect(() => {
    api.getQuiz(id).then((q) => { setQuiz(q); setLeft(q.timeLimit); }).catch((e) => setError(e.message));
  }, [id]);

  const submit = async () => {
    if (submitted.current) return;
    submitted.current = true;
    try {
      const result = await api.submitQuiz(quiz.id, answersRef.current);
      nav('/result', { state: { quiz, result } });
    } catch (e) {
      submitted.current = false;
      setError(e.message);
    }
  };

  // countdown; auto-submit at zero
  useEffect(() => {
    if (!quiz) return;
    if (left <= 0) { submit(); return; }
    const t = setTimeout(() => setLeft((l) => l - 1), 1000);
    return () => clearTimeout(t);
  }, [quiz, left]);

  if (error) return <p className="error">{error}</p>;
  if (!quiz) return <p className="muted">Loading quiz…</p>;

  const q = quiz.questions[index];
  const last = index === quiz.questions.length - 1;
  const progress = ((index + 1) / quiz.questions.length) * 100;

  return (
    <div className="card">
      <div className="quiz-head">
        <span>Question {index + 1} of {quiz.questions.length}</span>
        <span className={left <= 10 ? 'timer danger' : 'timer'}>{left}s</span>
      </div>
      <div className="bar"><div style={{ width: `${progress}%` }} /></div>
      <h2>{q.text}</h2>
      <div className="options">
        {q.options.map((opt, i) => (
          <button
            key={i}
            className={answers[q.id] === i ? 'option selected' : 'option'}
            onClick={() => setAnswers({ ...answers, [q.id]: i })}
          >
            {opt}
          </button>
        ))}
      </div>
      <div className="quiz-nav">
        <button className="btn btn-ghost" disabled={index === 0} onClick={() => setIndex(index - 1)}>Previous</button>
        {last
          ? <button className="btn" onClick={submit}>Finish quiz</button>
          : <button className="btn" onClick={() => setIndex(index + 1)}>Next</button>}
      </div>
    </div>
  );
}

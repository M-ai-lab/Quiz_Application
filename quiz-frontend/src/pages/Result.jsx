import { Link, Navigate, useLocation } from 'react-router-dom';

export default function Result() {
  const { state } = useLocation();
  if (!state) return <Navigate to="/" replace />;
  const { quiz, result } = state;
  const pct = Math.round((result.score / result.total) * 100);
  const message = pct >= 80 ? 'Excellent work!' : pct >= 50 ? 'Good effort, keep practising.' : 'Review the answers below and try again.';

  return (
    <>
      <div className="card center">
        <h1>{result.score} / {result.total}</h1>
        <p className="big">{pct}%</p>
        <p className="muted">{message}</p>
        <div className="row">
          <Link className="btn" to={`/quiz/${quiz.id}`}>Retry</Link>
          <Link className="btn btn-ghost" to="/leaderboard">Leaderboard</Link>
        </div>
      </div>

      <h2>Your answers</h2>
      {quiz.questions.map((q) => {
        const r = result.review.find((x) => x.questionId === q.id);
        const ok = r.selected === r.correct;
        return (
          <div className={ok ? 'card review ok' : 'card review bad'} key={q.id}>
            <h3>{q.text}</h3>
            <p>Your answer: {r.selected === null ? 'Not answered' : q.options[r.selected]}</p>
            {!ok && <p>Correct answer: <strong>{q.options[r.correct]}</strong></p>}
          </div>
        );
      })}
    </>
  );
}

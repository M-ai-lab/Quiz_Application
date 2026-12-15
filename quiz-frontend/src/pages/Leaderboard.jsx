import { useEffect, useState } from 'react';
import { api } from '../services/api.js';

export default function Leaderboard() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api.getLeaderboard().then(setRows).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, []);

  if (loading) return <p className="muted">Loading leaderboard…</p>;
  if (error) return <p className="error">{error}</p>;

  return (
    <>
      <h1>Leaderboard</h1>
      {rows.length === 0 ? (
        <p className="muted">No scores yet. Finish a quiz to appear here.</p>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead><tr><th>#</th><th>Player</th><th>Quiz</th><th>Score</th><th>Date</th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td>{i + 1}</td><td>{r.name}</td><td>{r.quiz}</td>
                  <td>{r.score}/{r.total}</td><td>{new Date(r.date).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

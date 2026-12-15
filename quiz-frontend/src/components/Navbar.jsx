import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function Navbar() {
  const { user, logout } = useAuth();
  const nav = useNavigate();

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <NavLink to="/" className="brand">QuizHub</NavLink>
        <nav>
          {user ? (
            <>
              <NavLink to="/">Quizzes</NavLink>
              <NavLink to="/leaderboard">Leaderboard</NavLink>
              <span className="muted">Hi, {user.name}</span>
              <button className="btn btn-ghost" onClick={() => { logout(); nav('/login'); }}>Log out</button>
            </>
          ) : (
            <>
              <NavLink to="/login">Log in</NavLink>
              <NavLink to="/register">Sign up</NavLink>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

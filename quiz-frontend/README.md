# QuizHub – Frontend

React + Vite quiz app. Works out of the box with a built-in demo backend.

## Run
```bash
npm install
npm run dev        # http://localhost:5173
```

## Features
- Sign up / log in (JWT-ready), protected routes
- Quiz list with search and category filter
- One-question-at-a-time quiz, progress bar, countdown timer with auto-submit
- Result page with score and answer review
- Leaderboard

## Folder structure
```
src/
  components/   Navbar, ProtectedRoute
  context/      AuthContext (user + token state)
  pages/        Auth, Home, Quiz, Result, Leaderboard
  services/     api.js (real + mock), mockData.js
  App.jsx       Routes
  main.jsx      Entry point
  index.css     Styles
```

## Connecting your real backend
In `.env` set `VITE_USE_MOCK=false` and `VITE_API_URL` to your server. Restart `npm run dev`.
Your backend must provide:

| Method | Endpoint | Body | Returns |
|---|---|---|---|
| POST | /auth/register | {name,email,password} | {user:{id,name,email}, token} |
| POST | /auth/login | {email,password} | {user, token} |
| GET | /quizzes | – | [{id,title,category,description,timeLimit,questionCount}] |
| GET | /quizzes/:id | – | {id,title,timeLimit,questions:[{id,text,options[]}]} (no answers!) |
| POST | /quizzes/:id/submit | {answers:{questionId:optionIndex}} | {score,total,review:[{questionId,correct,selected}]} |
| GET | /leaderboard | – | [{name,quiz,score,total,date}] |

Send the token as `Authorization: Bearer <token>`. Enable CORS for http://localhost:5173.

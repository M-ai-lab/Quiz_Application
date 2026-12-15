const { setGlobalOptions } = require("firebase-functions");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { randomUUID } = require("crypto");

initializeApp();

const db = getFirestore();

setGlobalOptions({
  maxInstances: 10,
  region: "asia-south1"
});

const QUESTIONS_PER_QUIZ = 15;

function requireAuth(request) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Please log in first.");
  }

  return request.auth.uid;
}

function shuffle(array) {
  const result = [...array];

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }

  return result;
}

// 1. Retrieve available quizzes
exports.getQuizzes = onCall(async (request) => {
  requireAuth(request);

  const snapshot = await db.collection("quizzes").get();

  return {
    quizzes: snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data()
    }))
  };
});

// 2. Start a quiz
exports.startQuiz = onCall(async (request) => {
  const uid = requireAuth(request);
  const { quizId } = request.data || {};

  if (!quizId || typeof quizId !== "string") {
    throw new HttpsError("invalid-argument", "Invalid quiz ID.");
  }

  const quizRef = db.collection("quizzes").doc(quizId);
  const quizSnap = await quizRef.get();

  if (!quizSnap.exists) {
    throw new HttpsError("not-found", "Quiz not found.");
  }

  const questionSnap = await db.collection("questions")
    .where("quizId", "==", quizId)
    .get();

  const pool = questionSnap.docs.map((doc) => ({
    id: doc.id,
    ...doc.data()
  }));

  if (pool.length < QUESTIONS_PER_QUIZ) {
    throw new HttpsError(
      "failed-precondition",
      "This quiz does not have enough questions yet."
    );
  }

  const historyRef = db.collection("questionHistory")
    .doc(`${uid}_${quizId}`);

  const historySnap = await historyRef.get();

  let attemptedIds = historySnap.exists
    ? historySnap.data().attemptedIds || []
    : [];

  let available = pool.filter(
    (q) => !attemptedIds.includes(q.id)
  );

  // Start a new cycle when all questions have been attempted.
  if (available.length < QUESTIONS_PER_QUIZ) {
    attemptedIds = [];
    available = pool;
  }

  const selected = shuffle(available).slice(
    0,
    QUESTIONS_PER_QUIZ
  );

  const attemptId = randomUUID();

  const storedQuestions = selected.map((question) => {
    if (
      !Array.isArray(question.options) ||
      question.options.length !== 4 ||
      !Number.isInteger(question.correctAnswer) ||
      question.correctAnswer < 0 ||
      question.correctAnswer > 3
    ) {
      throw new HttpsError(
        "failed-precondition",
        `Invalid question data: ${question.id}`
      );
    }

    const optionIndexes = shuffle([0, 1, 2, 3]);

    return {
      questionId: question.id,
      text: question.text,
      options: optionIndexes.map(
        (index) => question.options[index]
      ),
      correctAnswer: optionIndexes.indexOf(
        question.correctAnswer
      ),
      explanation: question.explanation || "",
      difficulty: question.difficulty || "Medium"
    };
  });

  const attemptRef = db.collection("attempts").doc(attemptId);

  await attemptRef.set({
    userId: uid,
    quizId,
    questions: storedQuestions,
    status: "active",
    createdAt: FieldValue.serverTimestamp()
  });

  return {
    attemptId,
    quiz: {
      id: quizId,
      title: quizSnap.data().title,
      category: quizSnap.data().category
    },
    questions: storedQuestions.map((question) => ({
      id: question.questionId,
      text: question.text,
      options: question.options,
      difficulty: question.difficulty
    })),
    total: QUESTIONS_PER_QUIZ,
    timePerQuestion: 30
  };
});

// 3. Submit answers and calculate score
exports.submitQuiz = onCall(async (request) => {
  const uid = requireAuth(request);

  const { attemptId, answers } = request.data || {};

  if (
    !attemptId ||
    !answers ||
    typeof answers !== "object" ||
    Array.isArray(answers)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Invalid submission."
    );
  }

  const attemptRef = db.collection("attempts").doc(attemptId);

  const attemptSnap = await attemptRef.get();

  if (!attemptSnap.exists) {
    throw new HttpsError("not-found", "Quiz attempt not found.");
  }

  const attempt = attemptSnap.data();

  if (attempt.userId !== uid) {
    throw new HttpsError(
      "permission-denied",
      "You cannot submit another user's quiz."
    );
  }

  if (attempt.status !== "active") {
    throw new HttpsError(
      "failed-precondition",
      "This quiz has already been submitted."
    );
  }

  const questions = attempt.questions;

  if (Object.keys(answers).some(
    (id) => !questions.some((q) => q.questionId === id)
  )) {
    throw new HttpsError(
      "invalid-argument",
      "Submission contains invalid question IDs."
    );
  }

  let score = 0;

  const review = questions.map((question) => {
    const selected = answers[question.questionId];

    const validSelection =
      Number.isInteger(selected) &&
      selected >= 0 &&
      selected < 4;

    const correct = validSelection
      && selected === question.correctAnswer;

    if (correct) score++;

    return {
      questionId: question.questionId,
      text: question.text,
      options: question.options,
      selected: validSelection ? selected : null,
      correct: question.correctAnswer,
      isCorrect: correct,
      explanation: question.explanation
    };
  });

  const total = questions.length;
  const percentage = Math.round((score / total) * 100);

  const resultRef = db.collection("results").doc();

  const historyRef = db.collection("questionHistory")
    .doc(`${uid}_${attempt.quizId}`);

  const batch = db.batch();

  batch.update(attemptRef, {
    status: "completed",
    submittedAt: FieldValue.serverTimestamp(),
    score
  });

  batch.set(resultRef, {
    userId: uid,
    quizId: attempt.quizId,
    score,
    total,
    percentage,
    submittedAt: FieldValue.serverTimestamp()
  });

  batch.set(historyRef, {
    userId: uid,
    quizId: attempt.quizId,
    attemptedIds: FieldValue.arrayUnion(
      ...questions.map((q) => q.questionId)
    )
  }, { merge: true });

  await batch.commit();

  const quizSnap = await db.collection("quizzes")
    .doc(attempt.quizId)
    .get();

  return {
    resultId: resultRef.id,
    quizId: attempt.quizId,
    quizTitle: quizSnap.exists
      ? quizSnap.data().title
      : "Quiz",
    score,
    total,
    percentage,
    review
  };
});

// 4. Retrieve leaderboard
exports.getLeaderboard = onCall(async (request) => {
  requireAuth(request);

  const snapshot = await db.collection("results")
    .orderBy("score", "desc")
    .limit(20)
    .get();

  const userIds = [
    ...new Set(snapshot.docs.map((doc) => doc.data().userId))
  ];

  const users = {};

  await Promise.all(
    userIds.map(async (uid) => {
      const userSnap = await db.collection("users").doc(uid).get();

      users[uid] = userSnap.exists
        ? userSnap.data().name
        : "Player";
    })
  );

  const quizIds = [
    ...new Set(snapshot.docs.map((doc) => doc.data().quizId))
  ];

  const quizzes = {};

  await Promise.all(
    quizIds.map(async (id) => {
      const quizSnap = await db.collection("quizzes").doc(id).get();

      quizzes[id] = quizSnap.exists
        ? quizSnap.data().title
        : "Quiz";
    })
  );

  return {
    leaderboard: snapshot.docs.map((doc) => {
      const data = doc.data();

      return {
        id: doc.id,
        name: users[data.userId] || "Player",
        quiz: quizzes[data.quizId] || "Quiz",
        score: data.score,
        total: data.total,
        percentage: data.percentage,
        date: data.submittedAt?.toDate().toISOString() || null
      };
    })
  };
});

// 5. Retrieve personal quiz history
exports.getQuizHistory = onCall(async (request) => {
  const uid = requireAuth(request);

  const snapshot = await db.collection("results")
    .where("userId", "==", uid)
    .get();

  return {
    history: snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
      submittedAt: doc.data().submittedAt?.toDate().toISOString() || null
    }))
  };
});
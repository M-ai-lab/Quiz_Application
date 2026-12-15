import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getFunctions } from "firebase/functions";

const firebaseConfig = {
  // For Firebase JS SDK v7.20.0 and later, measurementId is optional

  apiKey: "AIzaSyCyNh7gcbm3zlkwQK4Mf1znOzSfN3ntcjI",
  authDomain: "online-quiz-application-daa43.firebaseapp.com",
  projectId: "online-quiz-application-daa43",
  storageBucket: "online-quiz-application-daa43.firebasestorage.app",
  messagingSenderId: "256077112821",
  appId: "1:256077112821:web:4c9170033d88bb2959acbc",
  measurementId: "G-ELZW4X6DTH"

};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
export const functions = getFunctions(app);

export default app;
// Demo data used only when VITE_USE_MOCK=true. `correct` is the index of the right option.
export const QUIZZES = [
  {
    id: 'js', title: 'JavaScript Basics', category: 'Programming', timeLimit: 90,
    description: 'Variables, types, functions and the quirks everyone trips on.',
    questions: [
      { id: 'js1', text: 'Which keyword declares a block-scoped variable?', options: ['var', 'let', 'def', 'dim'], correct: 1 },
      { id: 'js2', text: 'What does typeof null return?', options: ['"null"', '"undefined"', '"object"', '"number"'], correct: 2 },
      { id: 'js3', text: 'Which method adds an item to the end of an array?', options: ['push()', 'pop()', 'shift()', 'unshift()'], correct: 0 },
      { id: 'js4', text: 'What is the result of "5" + 3?', options: ['8', '"53"', 'NaN', 'Error'], correct: 1 },
    ],
  },
  {
    id: 'geo', title: 'World Geography', category: 'General', timeLimit: 60,
    description: 'Capitals, rivers and continents.',
    questions: [
      { id: 'g1', text: 'What is the capital of Australia?', options: ['Sydney', 'Melbourne', 'Canberra', 'Perth'], correct: 2 },
      { id: 'g2', text: 'Which is the longest river in the world?', options: ['Amazon', 'Nile', 'Yangtze', 'Mississippi'], correct: 1 },
      { id: 'g3', text: 'Which country has the most people?', options: ['USA', 'Indonesia', 'India', 'Brazil'], correct: 2 },
      { id: 'g4', text: 'Mount Kilimanjaro is in which country?', options: ['Kenya', 'Tanzania', 'Uganda', 'Ethiopia'], correct: 1 },
    ],
  },
  {
    id: 'sci', title: 'Science Quick Fire', category: 'Science', timeLimit: 60,
    description: 'Physics, chemistry and biology in a few minutes.',
    questions: [
      { id: 's1', text: 'What is the chemical symbol for gold?', options: ['Ag', 'Au', 'Gd', 'Go'], correct: 1 },
      { id: 's2', text: 'Which planet is closest to the Sun?', options: ['Venus', 'Earth', 'Mercury', 'Mars'], correct: 2 },
      { id: 's3', text: 'What gas do plants absorb from the air?', options: ['Oxygen', 'Nitrogen', 'Carbon dioxide', 'Hydrogen'], correct: 2 },
      { id: 's4', text: 'What is the speed of light (approx.)?', options: ['300,000 km/s', '30,000 km/s', '3,000 km/s', '3,000,000 km/s'], correct: 0 },
    ],
  },
];

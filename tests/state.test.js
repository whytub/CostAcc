const assert = require("node:assert/strict");
const test = require("node:test");

const {
  addScore,
  createInitialState,
  deleteScore,
  getParticipantStats,
  getScoreAverage,
  normalizeState,
  recordAnswer,
  renameParticipant,
  undoLastHandRaise
} = require("../src/app");

test("records correct, incorrect, and unscored answers for each participant", () => {
  const firstDate = new Date("2026-05-26T18:00:00.000Z");
  const secondDate = new Date("2026-05-26T18:01:00.000Z");
  const thirdDate = new Date("2026-05-26T18:02:00.000Z");

  let state = createInitialState();
  state = recordAnswer(state, "me", "correct", firstDate);
  state = recordAnswer(state, "me", "incorrect", secondDate);
  state = recordAnswer(state, "me", "answered", thirdDate);

  assert.deepEqual(getParticipantStats(state, "me"), {
    answered: 3,
    correct: 1,
    incorrect: 1,
    answeredOnly: 1,
    graded: 2,
    accuracy: 0.5
  });
});

test("undo removes the most recent hand raise", () => {
  let state = createInitialState();
  state = recordAnswer(state, "peer-1", "correct", new Date("2026-05-26T18:00:00.000Z"));
  state = recordAnswer(state, "peer-1", "incorrect", new Date("2026-05-26T18:01:00.000Z"));

  const updated = undoLastHandRaise(state);

  assert.equal(updated.handRaises.length, 1);
  assert.equal(getParticipantStats(updated, "peer-1").incorrect, 0);
  assert.equal(getParticipantStats(updated, "peer-1").correct, 1);
});

test("renames the three fixed participant slots", () => {
  const state = renameParticipant(createInitialState(), "peer-2", "Sam");

  assert.equal(state.participants[2].name, "Sam");
});

test("adds, averages, and deletes quiz or exam scores", () => {
  let state = createInitialState();
  state = addScore(
    state,
    "quizzes",
    { name: "Quiz 1", score: 18, possible: 20 },
    new Date("2026-05-26T18:00:00.000Z")
  );
  state = addScore(
    state,
    "quizzes",
    { name: "Quiz 2", score: 9, possible: 10 },
    new Date("2026-05-26T18:01:00.000Z")
  );

  assert.deepEqual(getScoreAverage(state.scores.quizzes), {
    score: 27,
    possible: 30,
    percentage: 0.9
  });

  const [scoreToDelete] = state.scores.quizzes;
  state = deleteScore(state, "quizzes", scoreToDelete.id);

  assert.equal(state.scores.quizzes.length, 1);
  assert.equal(state.scores.quizzes[0].name, "Quiz 2");
});

test("normalizes imported data into the supported shape", () => {
  const state = normalizeState({
    participants: [{ name: "Alex" }, { name: "" }, { name: "Jordan" }, { name: "Extra" }],
    handRaises: [
      { id: "1", participantId: "me", outcome: "correct", createdAt: "2026-05-26T18:00:00.000Z" },
      { id: "2", participantId: "peer-8", outcome: "correct" },
      { id: "3", participantId: "peer-1", outcome: "maybe" }
    ],
    scores: {
      quizzes: [{ name: "Quiz", score: "10", possible: "12" }],
      exams: [{ name: "Bad exam", score: "10", possible: "0" }]
    }
  });

  assert.deepEqual(
    state.participants.map((participant) => participant.name),
    ["Alex", "Peer 1", "Jordan"]
  );
  assert.equal(state.handRaises.length, 1);
  assert.equal(state.scores.quizzes.length, 1);
  assert.equal(state.scores.quizzes[0].score, 10);
  assert.equal(state.scores.exams.length, 0);
});

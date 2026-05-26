(function initCostAccountingTracker(root) {
  "use strict";

  const STORAGE_KEY = "cost-accounting-tracker:v1";
  const VERSION = 1;
  const OUTCOMES = new Set(["answered", "correct", "incorrect"]);
  const SCORE_TYPES = new Set(["quizzes", "exams"]);

  function generateId(prefix) {
    const random =
      root.crypto && typeof root.crypto.randomUUID === "function"
        ? root.crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    return `${prefix}-${random}`;
  }

  function createInitialState() {
    return {
      version: VERSION,
      participants: [
        { id: "me", name: "Me" },
        { id: "peer-1", name: "Peer 1" },
        { id: "peer-2", name: "Peer 2" }
      ],
      handRaises: [],
      scores: {
        quizzes: [],
        exams: []
      }
    };
  }

  function cloneState(state) {
    return JSON.parse(JSON.stringify(state));
  }

  function normalizeState(rawState) {
    const initial = createInitialState();
    if (!rawState || typeof rawState !== "object") {
      return initial;
    }

    const existingParticipants = Array.isArray(rawState.participants)
      ? rawState.participants
      : [];
    const participants = initial.participants.map((participant, index) => {
      const existing = existingParticipants[index] || {};
      const name =
        typeof existing.name === "string" && existing.name.trim()
          ? existing.name.trim()
          : participant.name;
      return { ...participant, name };
    });
    const participantIds = new Set(participants.map((participant) => participant.id));

    const handRaises = Array.isArray(rawState.handRaises)
      ? rawState.handRaises
          .filter(
            (entry) =>
              entry &&
              participantIds.has(entry.participantId) &&
              OUTCOMES.has(entry.outcome)
          )
          .map((entry) => ({
            id: typeof entry.id === "string" ? entry.id : generateId("hand"),
            participantId: entry.participantId,
            outcome: entry.outcome,
            createdAt: typeof entry.createdAt === "string" ? entry.createdAt : new Date().toISOString()
          }))
      : [];

    return {
      version: VERSION,
      participants,
      handRaises,
      scores: {
        quizzes: normalizeScoreList(rawState.scores && rawState.scores.quizzes),
        exams: normalizeScoreList(rawState.scores && rawState.scores.exams)
      }
    };
  }

  function normalizeScoreList(scoreList) {
    if (!Array.isArray(scoreList)) {
      return [];
    }

    return scoreList
      .filter((score) => {
        const earned = Number(score && score.score);
        const possible = Number(score && score.possible);
        return score && Number.isFinite(earned) && Number.isFinite(possible) && possible > 0 && earned >= 0;
      })
      .map((score) => ({
        id: typeof score.id === "string" ? score.id : generateId("score"),
        name:
          typeof score.name === "string" && score.name.trim()
            ? score.name.trim()
            : "Untitled score",
        score: Number(score.score),
        possible: Number(score.possible),
        createdAt: typeof score.createdAt === "string" ? score.createdAt : new Date().toISOString()
      }));
  }

  function getParticipant(state, participantId) {
    return state.participants.find((participant) => participant.id === participantId);
  }

  function recordAnswer(state, participantId, outcome, now = new Date()) {
    if (!getParticipant(state, participantId)) {
      throw new Error(`Unknown participant: ${participantId}`);
    }

    if (!OUTCOMES.has(outcome)) {
      throw new Error(`Unknown answer outcome: ${outcome}`);
    }

    const nextState = cloneState(state);
    nextState.handRaises.push({
      id: generateId("hand"),
      participantId,
      outcome,
      createdAt: now.toISOString()
    });
    return nextState;
  }

  function undoLastHandRaise(state) {
    const nextState = cloneState(state);
    nextState.handRaises.pop();
    return nextState;
  }

  function renameParticipant(state, participantId, name) {
    if (!getParticipant(state, participantId)) {
      throw new Error(`Unknown participant: ${participantId}`);
    }

    const nextState = cloneState(state);
    nextState.participants = nextState.participants.map((participant) =>
      participant.id === participantId
        ? { ...participant, name: name.trim() || participant.name }
        : participant
    );
    return nextState;
  }

  function getParticipantStats(state, participantId) {
    const entries = state.handRaises.filter((entry) => entry.participantId === participantId);
    const correct = entries.filter((entry) => entry.outcome === "correct").length;
    const incorrect = entries.filter((entry) => entry.outcome === "incorrect").length;
    const answeredOnly = entries.filter((entry) => entry.outcome === "answered").length;
    const answered = correct + incorrect + answeredOnly;
    const graded = correct + incorrect;

    return {
      answered,
      correct,
      incorrect,
      answeredOnly,
      graded,
      accuracy: graded === 0 ? null : correct / graded
    };
  }

  function getAllParticipantStats(state) {
    return state.participants.map((participant) => ({
      ...participant,
      stats: getParticipantStats(state, participant.id)
    }));
  }

  function addScore(state, type, scoreInput, now = new Date()) {
    if (!SCORE_TYPES.has(type)) {
      throw new Error(`Unknown score type: ${type}`);
    }

    const name = String(scoreInput.name || "").trim();
    const score = Number(scoreInput.score);
    const possible = Number(scoreInput.possible);

    if (!name) {
      throw new Error("Score name is required.");
    }

    if (!Number.isFinite(score) || score < 0) {
      throw new Error("Score must be zero or greater.");
    }

    if (!Number.isFinite(possible) || possible <= 0) {
      throw new Error("Possible points must be greater than zero.");
    }

    const nextState = cloneState(state);
    nextState.scores[type].push({
      id: generateId("score"),
      name,
      score,
      possible,
      createdAt: now.toISOString()
    });
    return nextState;
  }

  function deleteScore(state, type, scoreId) {
    if (!SCORE_TYPES.has(type)) {
      throw new Error(`Unknown score type: ${type}`);
    }

    const nextState = cloneState(state);
    nextState.scores[type] = nextState.scores[type].filter((score) => score.id !== scoreId);
    return nextState;
  }

  function getScoreAverage(scores) {
    const totals = scores.reduce(
      (sum, score) => ({
        score: sum.score + Number(score.score),
        possible: sum.possible + Number(score.possible)
      }),
      { score: 0, possible: 0 }
    );

    return {
      score: totals.score,
      possible: totals.possible,
      percentage: totals.possible === 0 ? null : totals.score / totals.possible
    };
  }

  function formatPercentage(value) {
    if (value === null) {
      return "No graded answers yet";
    }

    return `${Math.round(value * 100)}%`;
  }

  function formatNumber(value) {
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
  }

  function saveState(state) {
    root.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function loadState() {
    try {
      return normalizeState(JSON.parse(root.localStorage.getItem(STORAGE_KEY)));
    } catch (error) {
      return createInitialState();
    }
  }

  function downloadJson(filename, payload) {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) {
      element.className = className;
    }

    if (text !== undefined) {
      element.textContent = text;
    }

    return element;
  }

  function setupBrowserApp() {
    let state = loadState();

    const summaryCards = document.querySelector("#summaryCards");
    const participantCards = document.querySelector("#participantCards");
    const activityLog = document.querySelector("#activityLog");
    const quizForm = document.querySelector("#quizForm");
    const examForm = document.querySelector("#examForm");
    const quizList = document.querySelector("#quizList");
    const examList = document.querySelector("#examList");
    const quizAverage = document.querySelector("#quizAverage");
    const examAverage = document.querySelector("#examAverage");
    const participantTemplate = document.querySelector("#participantTemplate");
    const undoLast = document.querySelector("#undoLast");
    const exportData = document.querySelector("#exportData");
    const importData = document.querySelector("#importData");
    const resetData = document.querySelector("#resetData");

    function persistAndRender(nextState) {
      state = normalizeState(nextState);
      saveState(state);
      render();
    }

    function render() {
      renderSummary();
      renderParticipants();
      renderScores("quizzes", quizList, quizAverage);
      renderScores("exams", examList, examAverage);
      renderActivityLog();
      undoLast.disabled = state.handRaises.length === 0;
    }

    function renderSummary() {
      summaryCards.replaceChildren();
      getAllParticipantStats(state).forEach((participant) => {
        const card = createElement("article", "summary-card");
        card.append(createElement("h3", "", participant.name));

        [
          ["Answered", participant.stats.answered],
          ["Correct", participant.stats.correct],
          ["Incorrect", participant.stats.incorrect],
          ["Answered only", participant.stats.answeredOnly],
          ["Accuracy", formatPercentage(participant.stats.accuracy)]
        ].forEach(([label, value]) => {
          const row = createElement("div", "summary-stat");
          row.append(createElement("span", "", label));
          row.append(createElement("strong", "", String(value)));
          card.append(row);
        });

        summaryCards.append(card);
      });
    }

    function renderParticipants() {
      participantCards.replaceChildren();
      state.participants.forEach((participant) => {
        const stats = getParticipantStats(state, participant.id);
        const card = participantTemplate.content.firstElementChild.cloneNode(true);
        const nameInput = card.querySelector(".participant-name");

        nameInput.value = participant.name;
        nameInput.addEventListener("change", () => {
          persistAndRender(renameParticipant(state, participant.id, nameInput.value));
        });

        card.querySelector(".rate-pill").textContent = formatPercentage(stats.accuracy);
        card.querySelector(".answered").textContent = stats.answered;
        card.querySelector(".correct").textContent = stats.correct;
        card.querySelector(".incorrect").textContent = stats.incorrect;
        card.querySelector(".correct-button").addEventListener("click", () => {
          persistAndRender(recordAnswer(state, participant.id, "correct"));
        });
        card.querySelector(".incorrect-button").addEventListener("click", () => {
          persistAndRender(recordAnswer(state, participant.id, "incorrect"));
        });
        card.querySelector(".answered-button").addEventListener("click", () => {
          persistAndRender(recordAnswer(state, participant.id, "answered"));
        });

        participantCards.append(card);
      });
    }

    function renderScores(type, container, averageContainer) {
      const scores = state.scores[type];
      const average = getScoreAverage(scores);
      const label = type === "quizzes" ? "quiz" : "exam";

      averageContainer.textContent =
        average.percentage === null
          ? `No ${label} scores yet.`
          : `Average: ${formatNumber(average.score)} / ${formatNumber(average.possible)} (${formatPercentage(
              average.percentage
            )})`;

      container.replaceChildren();
      if (scores.length === 0) {
        container.append(createElement("div", "empty-state", `Add your first ${label} score above.`));
        return;
      }

      scores
        .slice()
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
        .forEach((score) => {
          const item = createElement("article", "score-item");
          const details = createElement("div");
          details.append(createElement("strong", "", score.name));
          details.append(
            createElement(
              "span",
              "score-meta",
              `${formatNumber(score.score)} / ${formatNumber(score.possible)} (${formatPercentage(
                score.score / score.possible
              )})`
            )
          );

          const deleteButton = createElement("button", "delete-score danger ghost", "Delete");
          deleteButton.type = "button";
          deleteButton.addEventListener("click", () => {
            persistAndRender(deleteScore(state, type, score.id));
          });

          item.append(details, deleteButton);
          container.append(item);
        });
    }

    function renderActivityLog() {
      activityLog.replaceChildren();
      if (state.handRaises.length === 0) {
        activityLog.append(
          createElement("div", "empty-state", "Hand raises will appear here as you track them.")
        );
        return;
      }

      state.handRaises
        .slice()
        .reverse()
        .slice(0, 12)
        .forEach((entry) => {
          const participant = getParticipant(state, entry.participantId);
          const item = createElement("article", "log-item");
          const details = createElement("div");
          details.append(createElement("strong", "", participant ? participant.name : "Unknown"));
          details.append(
            createElement(
              "span",
              "log-meta",
              `${labelOutcome(entry.outcome)} at ${new Date(entry.createdAt).toLocaleString()}`
            )
          );
          item.append(details);
          activityLog.append(item);
        });
    }

    function labelOutcome(outcome) {
      if (outcome === "correct") {
        return "Answered correctly";
      }

      if (outcome === "incorrect") {
        return "Answered incorrectly";
      }

      return "Answered";
    }

    function handleScoreSubmit(type, form) {
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const formData = new FormData(form);
        try {
          persistAndRender(
            addScore(state, type, {
              name: formData.get("name"),
              score: formData.get("score"),
              possible: formData.get("possible")
            })
          );
          form.reset();
          form.querySelector("input").focus();
        } catch (error) {
          alert(error.message);
        }
      });
    }

    handleScoreSubmit("quizzes", quizForm);
    handleScoreSubmit("exams", examForm);

    undoLast.addEventListener("click", () => persistAndRender(undoLastHandRaise(state)));
    exportData.addEventListener("click", () => {
      downloadJson("cost-accounting-tracker-data.json", state);
    });
    importData.addEventListener("change", () => {
      const [file] = importData.files;
      if (!file) {
        return;
      }

      const reader = new FileReader();
      reader.addEventListener("load", () => {
        try {
          const importedState = normalizeState(JSON.parse(reader.result));
          persistAndRender(importedState);
        } catch (error) {
          alert("That file could not be imported. Please choose exported tracker data.");
        } finally {
          importData.value = "";
        }
      });
      reader.readAsText(file);
    });
    resetData.addEventListener("click", () => {
      if (confirm("Reset all participation and score data? This cannot be undone.")) {
        persistAndRender(createInitialState());
      }
    });

    render();
  }

  const api = {
    STORAGE_KEY,
    createInitialState,
    normalizeState,
    recordAnswer,
    undoLastHandRaise,
    renameParticipant,
    getParticipantStats,
    getAllParticipantStats,
    addScore,
    deleteScore,
    getScoreAverage
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }

  root.CostAccountingTracker = api;

  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", setupBrowserApp);
  }
})(typeof globalThis !== "undefined" ? globalThis : window);

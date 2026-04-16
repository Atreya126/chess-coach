console.log("JS loaded");

const game = new Chess();
const moveSound = new Audio('https://cdn.jsdelivr.net/gh/lichess-org/lila@master/public/sound/standard/Move.ogg');
const captureSound = new Audio('https://cdn.jsdelivr.net/gh/lichess-org/lila@master/public/sound/standard/Capture.ogg');
const checkSound = new Audio('https://actions.google.com/sounds/v1/alarms/beep_short.ogg');
var board = Chessboard('board', {
  draggable: false,
  position: 'start',
  pieceTheme: 'https://chessboardjs.com/img/chesspieces/alpha/{piece}.png'
});

// 🔥 TWO ENGINES (fixes infinite thinking)
const aiEngine = new Worker("stockfish.js");
const evalEngine = new Worker("stockfish.js");

// Initialize engines
aiEngine.postMessage("uci");
evalEngine.postMessage("uci");

// State
let evalStage = null;
let evalBefore = null;
let pendingMove = null;
let selectedSquare = null;
let currentTheme = 0;

const themes = [
  "theme-default",
  "theme-green",
  "theme-dark",
  "theme-blue",
  "theme-glass",
  "theme-sunset",
  "theme-ocean",
  "theme-gold"
];

function changeTheme() {
  const boardEl = document.getElementById("board");

  themes.forEach(t => boardEl.classList.remove(t));

  currentTheme = (currentTheme + 1) % themes.length;

  boardEl.classList.add(themes[currentTheme]);

  document.getElementById("theme-name").innerText =
    "Theme: " + themes[currentTheme].replace("theme-", "");
}

// Create Sound Handler
function playSound(move) {
  try {
    if (move.captured) {
      captureSound.currentTime = 0;
      captureSound.play();
    } else {
      moveSound.currentTime = 0;
      moveSound.play();
    }

    if (game.in_check()) {
      checkSound.currentTime = 0;
      checkSound.play();
    }
  } catch (e) {
    console.log("Sound error:", e);
  }
}

// click function
$('#board').on('click', '.square-55d63', function () {

  const square = $(this).attr('data-square');

  if (square === selectedSquare) {
    removeHighlights();
    selectedSquare = null;
    return;
  }

  if (!selectedSquare || square === selectedSquare) {
    const piece = game.get(square);
    if (!piece || piece.color !== game.turn()) return;

    selectedSquare = square;

    getBestMoveSuggestion(); // ✅ ADD THIS LINE

    removeHighlights();

    const moves = game.moves({
      square: square,
      verbose: true
    });
    highlightMoves(moves);
    $(this).addClass('highlight-selected');
  }

  else {

    const from = selectedSquare;
    const to = square;

    const beforeFen = game.fen();

    const piece = game.get(square);

    // If clicking another own piece → switch selection
    if (piece && piece.color === game.turn()) {
      selectedSquare = square;

      removeHighlights();

      const moves = game.moves({
        square: square,
        verbose: true
      });

      highlightMoves(moves);
      $('#board .square-' + square).addClass('highlight-selected');
      return;
    }

    const move = game.move({
      from: from,
      to: to,
      promotion: 'q'
    });


    if (move === null) return;
    removeHighlights();
    selectedSquare = null;

    if (move.captured) {
      addCapturedPiece(move.color + move.captured.toUpperCase());
    }

    playSound(move);
    board.position(game.fen());
    highlightCheck();

    clearLastMove(); // ✅ ADD THIS
    $('#board .square-' + from).addClass('highlight-last');
    $('#board .square-' + to).addClass('highlight-last');

    updateStatus();

    if (game.game_over()) return;

    pendingMove = {
      before: beforeFen,
      after: game.fen()
    };

    evalStage = "before";
    evalEngine.postMessage("position fen " + beforeFen);
    evalEngine.postMessage("go depth 10");
  }
});
// AI MOVE SUGGESTION
function getBestMoveSuggestion() {
  evalEngine.postMessage("position fen " + game.fen());
  evalEngine.postMessage("go depth 12");
}

// HIGHLIGHT KING CHECK
function highlightCheck() {
  // remove old check highlight
  $('.square-55d63').removeClass('highlight-check');

  if (game.in_check()) {
    // find king position
    const boardState = game.board();

    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const piece = boardState[row][col];

        if (piece && piece.type === 'k' && piece.color === game.turn()) {
          const file = 'abcdefgh'[col];
          const rank = 8 - row;
          const square = file + rank;

          $('#board .square-' + square).addClass('highlight-check');
        }
      }
    }
  }
}

// Move Highlighting
function removeHighlights() {
  $('#board .square-55d63')
    .removeClass('highlight-move highlight-selected highlight-capture');
}

function clearLastMove() {
  $('#board .square-55d63').removeClass('highlight-last');
}

function highlightMoves(moves) {

  moves.forEach(move => {

    const squareEl = $('#board .square-' + move.to);

    // If capture move
    if (move.captured) {
      squareEl.addClass('highlight-capture');
    }
    // Normal move
    else {
      squareEl.addClass('highlight-move');
    }
  });
}

// 🔥 Evaluation engine (coach only)
evalEngine.onmessage = function (event) {
  const line = event.data;

  // 🧠 HANDLE BEST MOVE FIRST
  if (line.startsWith("bestmove")) {
    const bestMove = line.split(" ")[1];
    showBestMove(bestMove);
    return;
  }

  // 👇 THEN evaluation logic
  if (!line.includes("score cp")) return;

  const match = line.match(/score cp (-?\d+)/);
  if (!match) return;

  const evalScore = parseInt(match[1]);

  if (evalStage === "before") {
    evalBefore = evalScore;

    evalStage = "after";
    evalEngine.postMessage("position fen " + pendingMove.after);
    evalEngine.postMessage("go depth 10");
  }

  else if (evalStage === "after") {
    const diff = evalBefore - evalScore;

    showCoachMessage(diff);

    evalStage = null;
    evalBefore = null;

    setTimeout(makeAIMove, 200);
  }
};

// SHOW BEST MOVES
function showBestMove(move) {
  const from = move.substring(0, 2);
  const to = move.substring(2, 4);

  const explanation = explainMove(from, to);

  document.getElementById("coach-text").innerText =
    `💡 Best move: ${from} → ${to}\n${explanation}`;
}

// 🔥 AI engine (moves only)
function makeAIMove() {

  // 🚫 Stop if game ended
  if (game.game_over()) return;

  aiEngine.postMessage("position fen " + game.fen());
  aiEngine.postMessage("go depth 12");
}

aiEngine.onmessage = function (event) {
  const line = event.data;

  if (!line.startsWith("bestmove")) return;

  // 🚫 Stop if game ended during thinking
  if (game.game_over()) return;

  const move = line.split(" ")[1];

  const from = move.substring(0, 2);
  const to = move.substring(2, 4);

  const moveObj = game.move({
    from: from,
    to: to,
    promotion: 'q'
  });

  board.position(game.fen());
  highlightCheck();
  // ✅ VERY IMPORTANT (same highlight here)
  removeHighlights();

  clearLastMove(); // ✅ ADD THIS
  $('#board .square-' + from).addClass('highlight-last');
  $('#board .square-' + to).addClass('highlight-last');

  playSound(moveObj); // ✅ SOUND HERE

  updateStatus();
};

// 🧠 Coach feedback
function showCoachMessage(diff) {
  let message = "";

  if (diff > 300) {
    message = "❌ Blunder! You lost a lot of advantage.";
  } else if (diff > 100) {
    message = "⚠️ Inaccuracy. There was a better move.";
  } else if (diff > 50) {
    message = "🤔 Slightly suboptimal move.";
  } else {
    message = "✅ Good move!";
  }

  document.getElementById("coach-text").innerText = message;
}

// EXPLANATION FUNCTION
function explainMove(from, to) {
  let reasons = [];

  const moveObj = game.move({
    from: from,
    to: to,
    promotion: 'q'
  });

  if (!moveObj) return "";

  // 🎯 Capture
  if (moveObj.captured) {
    reasons.push("⚔️ Captures an opponent piece");
  }

  // 👑 Check
  if (game.in_check()) {
    reasons.push("👑 Puts the king in check");
  }

  // 🧠 Center control
  if (["d4", "d5", "e4", "e5"].includes(to)) {
    reasons.push("🎯 Controls the center");
  }

  // 🚀 Development (simple logic)
  if (moveObj.piece === "n" || moveObj.piece === "b") {
    reasons.push("🚀 Develops a piece");
  }

  // 🛡️ Pawn push
  if (moveObj.piece === "p" && (to[1] === "4" || to[1] === "5")) {
    reasons.push("🛡️ Gains space in the center");
  }

  // Undo move (VERY IMPORTANT)
  game.undo();

  if (reasons.length === 0) {
    return "♟️ Improves position";
  }

  return reasons.join(", ");
}
// 📊 Status updates
function updateStatus() {
  let status = "";

  if (game.in_checkmate()) {
    status = "Checkmate! " + (game.turn() === 'w' ? "Black wins" : "White wins");
  } else if (game.in_draw()) {
    status = "Game drawn";
  } else {
    status = game.turn() === 'w' ? "Your move" : "AI thinking...";
  }

  document.getElementById("status").innerText = status;
}
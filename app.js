const SIZE = 15;
const EMPTY = 0;
const BLACK = 1;
const WHITE = 2;
const DIRECTIONS = [[1, 0], [0, 1], [1, 1], [1, -1]];

const modeText = {
  ai: '单机对战完整可玩。你执黑先手，白棋由 AI 根据所选棋力自动应手。',
  ranked: '天梯排位为本地模拟赛：禁手默认开启，胜负会调整本地 ELO 与段位展示。',
  friend: '好友约战生成 6 位房间码与邀请文本。当前原型支持同屏双人轮流落子。',
  puzzle: '残局挑战预置三步胜题。限定步数内找到黑棋胜法，即可破局。'
};

const difficultyNames = ['初学棋童', '街头棋客', '省队教练', '九段大师'];
const rankNames = ['青铜棋童', '白银棋客', '黄金棋师', '铂金棋王', '钻石棋圣', '最强王者'];

const puzzle = {
  limit: 3,
  stones: [
    [7, 7, BLACK], [7, 8, BLACK], [7, 9, BLACK], [7, 11, BLACK],
    [6, 8, WHITE], [8, 8, WHITE], [6, 10, WHITE], [8, 10, WHITE]
  ]
};

const state = {
  board: [],
  currentPlayer: BLACK,
  mode: 'ai',
  difficulty: 1,
  forbiddenEnabled: false,
  moveHistory: [],
  gameOver: false,
  winner: null,
  lastMove: null,
  winningLine: [],
  elo: Number(localStorage.getItem('gomoku-elo') || 1200),
  roomCode: '',
  puzzleMovesLeft: puzzle.limit,
  aiThinking: false,
  deferredInstallPrompt: null
};

const el = {
  board: document.getElementById('board'),
  lens: document.getElementById('lens'),
  turnLabel: document.getElementById('turnLabel'),
  statusLabel: document.getElementById('statusLabel'),
  moveCount: document.getElementById('moveCount'),
  history: document.getElementById('history'),
  modeDescription: document.getElementById('modeDescription'),
  difficulty: document.getElementById('difficulty'),
  forbiddenToggle: document.getElementById('forbiddenToggle'),
  roomCode: document.getElementById('roomCode'),
  copyRoomBtn: document.getElementById('copyRoomBtn'),
  installBtn: document.getElementById('installBtn'),
  newGameBtn: document.getElementById('newGameBtn'),
  undoBtn: document.getElementById('undoBtn'),
  resignBtn: document.getElementById('resignBtn'),
  copySgfBtn: document.getElementById('copySgfBtn'),
  eloValue: document.getElementById('eloValue'),
  toast: document.getElementById('toast')
};

function createEmptyBoard() {
  return Array.from({ length: SIZE }, () => Array(SIZE).fill(EMPTY));
}

function initGame() {
  state.board = createEmptyBoard();
  state.currentPlayer = BLACK;
  state.moveHistory = [];
  state.gameOver = false;
  state.winner = null;
  state.lastMove = null;
  state.winningLine = [];
  state.aiThinking = false;
  state.puzzleMovesLeft = puzzle.limit;

  if (state.mode === 'ranked') state.forbiddenEnabled = true;
  if (state.mode === 'friend') state.roomCode = makeRoomCode();
  if (state.mode === 'puzzle') {
    state.forbiddenEnabled = false;
    puzzle.stones.forEach(([row, col, player]) => state.board[row][col] = player);
  }

  el.forbiddenToggle.checked = state.forbiddenEnabled;
  el.roomCode.textContent = state.mode === 'friend' ? state.roomCode : '——';
  renderBoard();
  updatePanels();
}

function renderBoard() {
  el.board.innerHTML = '';
  const winSet = new Set(state.winningLine.map(pointKey));
  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) {
      const button = document.createElement('button');
      button.className = 'point';
      button.type = 'button';
      button.dataset.row = String(row);
      button.dataset.col = String(col);
      button.setAttribute('role', 'gridcell');
      button.setAttribute('aria-label', `${coordinate(row, col)} ${state.board[row][col] ? playerName(state.board[row][col]) : '空位'}`);
      if (state.lastMove && state.lastMove.row === row && state.lastMove.col === col) button.classList.add('last');
      if (winSet.has(pointKey({ row, col }))) button.classList.add('win');
      if (state.board[row][col]) {
        const stone = document.createElement('span');
        stone.className = `stone ${state.board[row][col] === BLACK ? 'black' : 'white'}`;
        button.appendChild(stone);
      }
      button.addEventListener('click', () => handlePoint(row, col));
      button.addEventListener('pointerenter', () => showPreview(button, row, col));
      button.addEventListener('pointerleave', hidePreview);
      button.addEventListener('pointermove', event => moveLens(event, row, col));
      el.board.appendChild(button);
    }
  }
}

function handlePoint(row, col) {
  if (state.aiThinking || state.gameOver) return;
  if (state.mode === 'ai' && state.currentPlayer === WHITE) return;
  if (state.mode === 'puzzle' && state.currentPlayer === WHITE) return;
  placeStone(row, col, state.currentPlayer, true);
}

function placeStone(row, col, player, allowAi) {
  if (!inside(row, col) || state.board[row][col] !== EMPTY || state.gameOver) return false;

  if (state.forbiddenEnabled && player === BLACK) {
    const forbidden = detectForbidden(row, col, player);
    if (forbidden) {
      finishGame(WHITE, `黑棋触发${forbidden}，白棋胜`);
      return false;
    }
  }

  state.board[row][col] = player;
  state.lastMove = { row, col };
  state.moveHistory.push({ row, col, player, moveNumber: state.moveHistory.length + 1 });

  const win = checkWin(row, col, player);
  if (win.win) {
    state.winningLine = win.line;
    finishGame(player, `${playerName(player)}五连，乾坤已定`);
    renderBoard();
    updatePanels();
    return true;
  }

  if (isBoardFull()) {
    state.gameOver = true;
    state.statusLabel = '和棋';
  }

  if (state.mode === 'puzzle' && player === BLACK) {
    state.puzzleMovesLeft -= 1;
    if (state.puzzleMovesLeft <= 0 && !state.gameOver) {
      finishGame(WHITE, '步数用尽，残局未破');
    }
  }

  if (state.mode === 'puzzle' && !state.gameOver) {
    state.currentPlayer = BLACK;
  } else {
    state.currentPlayer = player === BLACK ? WHITE : BLACK;
  }
  renderBoard();
  updatePanels();

  if (allowAi && shouldAiMove()) {
    state.aiThinking = true;
    updatePanels('AI 正在审局…');
    window.setTimeout(() => {
      const move = chooseAiMove();
      state.aiThinking = false;
      if (move) placeStone(move.row, move.col, WHITE, false);
    }, 360);
  }
  return true;
}

function shouldAiMove() {
  return state.mode === 'ai' && !state.gameOver && state.currentPlayer === WHITE;
}

function finishGame(winner, message) {
  state.gameOver = true;
  state.winner = winner;
  if (state.mode === 'ranked') {
    state.elo += winner === BLACK ? 18 : -14;
    state.elo = Math.max(800, state.elo);
    localStorage.setItem('gomoku-elo', String(state.elo));
  }
  showToast(message);
}

function checkWin(row, col, player) {
  for (const [dr, dc] of DIRECTIONS) {
    const line = [{ row, col }];
    line.push(...collect(row, col, dr, dc, player));
    line.push(...collect(row, col, -dr, -dc, player));
    if (line.length >= 5) {
      return { win: true, line: line.slice(0, 5) };
    }
  }
  return { win: false, line: [] };
}

function collect(row, col, dr, dc, player) {
  const points = [];
  let r = row + dr;
  let c = col + dc;
  while (inside(r, c) && state.board[r][c] === player) {
    points.push({ row: r, col: c });
    r += dr;
    c += dc;
  }
  return points;
}

function detectForbidden(row, col, player) {
  state.board[row][col] = player;
  const longest = Math.max(...DIRECTIONS.map(([dr, dc]) => 1 + collect(row, col, dr, dc, player).length + collect(row, col, -dr, -dc, player).length));
  const openThrees = DIRECTIONS.filter(([dr, dc]) => patternOpen(row, col, dr, dc, player, 3)).length;
  const fours = DIRECTIONS.filter(([dr, dc]) => patternFour(row, col, dr, dc, player)).length;
  state.board[row][col] = EMPTY;
  if (longest >= 6) return '长连禁手';
  if (openThrees >= 2) return '三三禁手模拟';
  if (fours >= 2) return '四四禁手模拟';
  return '';
}

function patternOpen(row, col, dr, dc, player, target) {
  const forward = collect(row, col, dr, dc, player);
  const backward = collect(row, col, -dr, -dc, player);
  const count = 1 + forward.length + backward.length;
  const endA = { row: row + dr * (forward.length + 1), col: col + dc * (forward.length + 1) };
  const endB = { row: row - dr * (backward.length + 1), col: col - dc * (backward.length + 1) };
  return count === target && isEmpty(endA.row, endA.col) && isEmpty(endB.row, endB.col);
}

function patternFour(row, col, dr, dc, player) {
  const count = 1 + collect(row, col, dr, dc, player).length + collect(row, col, -dr, -dc, player).length;
  return count === 4 || patternOpen(row, col, dr, dc, player, 4);
}

function chooseAiMove() {
  const candidates = getCandidates();
  if (!candidates.length) return null;

  if (state.difficulty === 0) {
    const nearCenter = candidates.sort((a, b) => centerDistance(a) - centerDistance(b)).slice(0, 18);
    return nearCenter[Math.floor(Math.random() * nearCenter.length)];
  }

  const whiteWin = findImmediate(WHITE);
  if (whiteWin) return whiteWin;
  const blackWin = findImmediate(BLACK);
  if (blackWin) return blackWin;

  if (state.difficulty === 1) {
    return candidates.sort((a, b) => scoreMove(b, WHITE) - scoreMove(a, WHITE))[0];
  }

  const scored = candidates.map(move => ({ ...move, score: scoreMove(move, WHITE) + scoreMove(move, BLACK) * 0.86 }));
  if (state.difficulty >= 3) {
    scored.forEach(move => {
      state.board[move.row][move.col] = WHITE;
      const reply = bestReplyScore(BLACK);
      state.board[move.row][move.col] = EMPTY;
      move.score -= reply * 0.35;
      move.score += countThreats(move, WHITE) * 900;
    });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored[0];
}

function getCandidates() {
  const hasMoves = state.board.some(row => row.some(Boolean));
  if (!hasMoves) return [{ row: 7, col: 7 }];
  const set = new Map();
  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) {
      if (state.board[row][col] === EMPTY) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const r = row + dr;
          const c = col + dc;
          if (isEmpty(r, c)) set.set(`${r},${c}`, { row: r, col: c });
        }
      }
    }
  }
  return Array.from(set.values());
}

function findImmediate(player) {
  return getCandidates().find(move => {
    state.board[move.row][move.col] = player;
    const wins = checkWin(move.row, move.col, player).win;
    state.board[move.row][move.col] = EMPTY;
    return wins;
  });
}

function scoreMove(move, player) {
  state.board[move.row][move.col] = player;
  let score = 18 - centerDistance(move);
  for (const [dr, dc] of DIRECTIONS) {
    const forward = collect(move.row, move.col, dr, dc, player);
    const backward = collect(move.row, move.col, -dr, -dc, player);
    const count = 1 + forward.length + backward.length;
    const openA = isEmpty(move.row + dr * (forward.length + 1), move.col + dc * (forward.length + 1));
    const openB = isEmpty(move.row - dr * (backward.length + 1), move.col - dc * (backward.length + 1));
    const open = Number(openA) + Number(openB);
    if (count >= 5) score += 100000;
    else if (count === 4 && open === 2) score += 12000;
    else if (count === 4 && open === 1) score += 5000;
    else if (count === 3 && open === 2) score += 1400;
    else if (count === 3 && open === 1) score += 260;
    else if (count === 2 && open === 2) score += 80;
  }
  state.board[move.row][move.col] = EMPTY;
  return score;
}

function bestReplyScore(player) {
  return Math.max(...getCandidates().map(move => scoreMove(move, player)), 0);
}

function countThreats(move, player) {
  state.board[move.row][move.col] = player;
  const threats = DIRECTIONS.filter(([dr, dc]) => patternOpen(move.row, move.col, dr, dc, player, 3) || patternFour(move.row, move.col, dr, dc, player)).length;
  state.board[move.row][move.col] = EMPTY;
  return threats;
}

function undoMove() {
  if (!state.moveHistory.length || state.aiThinking) return showToast('当前没有可悔的棋');
  const undoCount = state.mode === 'ai' ? Math.min(2, state.moveHistory.length) : 1;
  for (let i = 0; i < undoCount; i++) {
    const move = state.moveHistory.pop();
    state.board[move.row][move.col] = EMPTY;
  }
  state.gameOver = false;
  state.winner = null;
  state.winningLine = [];
  state.lastMove = state.moveHistory.at(-1) || null;
  state.currentPlayer = state.moveHistory.length % 2 === 0 ? BLACK : WHITE;
  if (state.mode === 'puzzle') state.puzzleMovesLeft = Math.max(0, puzzle.limit - state.moveHistory.filter(m => m.player === BLACK).length);
  renderBoard();
  updatePanels();
}

function exportSGF() {
  const body = state.moveHistory.map(move => `;${move.player === BLACK ? 'B' : 'W'}[${String.fromCharCode(97 + move.col)}${String.fromCharCode(97 + move.row)}]`).join('');
  return `(;GM[4]FF[4]SZ[15]GN[弈定乾坤]${body})`;
}

async function copyText(text, success) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(success);
  } catch {
    showToast('浏览器未允许复制，请手动选择文本');
  }
}

function updatePanels(overrideStatus) {
  el.turnLabel.textContent = state.gameOver ? '对局结束' : `${playerName(state.currentPlayer)}落子`;
  el.statusLabel.textContent = overrideStatus || statusText();
  el.moveCount.textContent = String(state.moveHistory.length);
  el.eloValue.textContent = String(state.elo);
  el.modeDescription.innerHTML = `<h2>当前规则</h2><p>${modeText[state.mode]}</p>${state.mode === 'puzzle' ? `<p>剩余黑棋步数：${state.puzzleMovesLeft}</p>` : ''}`;
  renderHistory();
  updateRank();
}

function statusText() {
  if (state.gameOver) return state.winner ? `${playerName(state.winner)}胜` : '和棋';
  if (state.mode === 'ai') return `${difficultyNames[state.difficulty]}应战中`;
  if (state.forbiddenEnabled) return '黑棋禁手模拟已开启';
  return '落子无悔，静候佳着';
}

function renderHistory() {
  if (!state.moveHistory.length) {
    el.history.innerHTML = '<p class="muted">尚无落子。棋谱将在这里逐手记录。</p>';
    return;
  }
  el.history.innerHTML = state.moveHistory.map(move => `
    <div class="history-item">
      <span>#${String(move.moveNumber).padStart(2, '0')} ${playerName(move.player)}</span>
      <strong>${coordinate(move.row, move.col)}</strong>
    </div>
  `).join('');
}

function updateRank() {
  const index = Math.min(rankNames.length - 1, Math.max(0, Math.floor((state.elo - 1000) / 180)));
  document.querySelectorAll('.rank-ladder li').forEach((li, i) => li.classList.toggle('active', i === index));
}

function showPreview(button, row, col) {
  if (!isEmpty(row, col) || state.gameOver) return;
  button.classList.add('preview');
  el.lens.textContent = coordinate(row, col);
}

function hidePreview(event) {
  event.currentTarget.classList.remove('preview');
  el.lens.classList.remove('visible');
}

function moveLens(event, row, col) {
  if (!isEmpty(row, col) || state.gameOver) return;
  const rect = el.board.getBoundingClientRect();
  el.lens.style.left = `${event.clientX - rect.left}px`;
  el.lens.style.top = `${event.clientY - rect.top}px`;
  el.lens.textContent = coordinate(row, col);
  el.lens.classList.add('visible');
}

function showToast(message) {
  el.toast.textContent = message;
  el.toast.classList.add('show');
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => el.toast.classList.remove('show'), 2400);
}

function coordinate(row, col) {
  return `${String.fromCharCode(65 + col)}${row + 1}`;
}

function playerName(player) {
  return player === BLACK ? '黑棋' : '白棋';
}

function pointKey(point) {
  return `${point.row},${point.col}`;
}

function centerDistance(move) {
  return Math.abs(move.row - 7) + Math.abs(move.col - 7);
}

function inside(row, col) {
  return row >= 0 && row < SIZE && col >= 0 && col < SIZE;
}

function isEmpty(row, col) {
  return inside(row, col) && state.board[row][col] === EMPTY;
}

function isBoardFull() {
  return state.board.every(row => row.every(Boolean));
}

function makeRoomCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function bindEvents() {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    state.deferredInstallPrompt = event;
    el.installBtn.hidden = false;
    showToast('可以点击“添加到桌面”安装应用');
  });

  window.addEventListener('appinstalled', () => {
    state.deferredInstallPrompt = null;
    el.installBtn.hidden = true;
    showToast('已添加到桌面');
  });

  el.installBtn.addEventListener('click', async () => {
    if (!state.deferredInstallPrompt) {
      showToast('当前浏览器暂未提供安装入口，请使用 Chrome/Edge 的菜单添加');
      return;
    }
    state.deferredInstallPrompt.prompt();
    const choice = await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    el.installBtn.hidden = true;
    showToast(choice.outcome === 'accepted' ? '正在添加到桌面' : '已取消添加');
  });

  document.querySelectorAll('.mode-card').forEach(card => {
    card.addEventListener('click', () => {
      document.querySelectorAll('.mode-card').forEach(item => item.classList.remove('active'));
      card.classList.add('active');
      state.mode = card.dataset.mode;
      initGame();
    });
  });
  el.difficulty.addEventListener('change', () => {
    state.difficulty = Number(el.difficulty.value);
    updatePanels();
  });
  el.forbiddenToggle.addEventListener('change', () => {
    if (state.mode === 'ranked' && !el.forbiddenToggle.checked) {
      el.forbiddenToggle.checked = true;
      return showToast('排位模式默认强制开启禁手');
    }
    state.forbiddenEnabled = el.forbiddenToggle.checked;
    updatePanels();
  });
  el.newGameBtn.addEventListener('click', initGame);
  el.undoBtn.addEventListener('click', undoMove);
  el.resignBtn.addEventListener('click', () => {
    if (state.gameOver) return;
    finishGame(state.currentPlayer === BLACK ? WHITE : BLACK, `${playerName(state.currentPlayer)}认输`);
    updatePanels();
  });
  el.copySgfBtn.addEventListener('click', () => copyText(exportSGF(), '棋谱 SGF 已复制'));
  el.copyRoomBtn.addEventListener('click', () => {
    if (state.mode !== 'friend') return showToast('切换到好友约战后生成房间码');
    copyText(`来弈定乾坤对局：房间码 ${state.roomCode}，链接 ${location.href}`, '邀请文本已复制');
  });
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}

bindEvents();
initGame();
registerServiceWorker();

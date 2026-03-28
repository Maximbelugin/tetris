'use strict';

// ============================================================
// CONSTANTS
// ============================================================
const COLS = 10;
const ROWS = 20;
const CELL = 30;

const COLORS = [
  null,
  '#ff4444', // I
  '#44aaff', // O
  '#ffaa00', // T
  '#44ff88', // S
  '#ff6688', // Z
  '#aa44ff', // J
  '#ffff44', // L
];

const PIECES = [
  null,
  [[1,1,1,1]],                         // I
  [[2,2],[2,2]],                        // O
  [[0,3,0],[3,3,3]],                    // T
  [[0,4,4],[4,4,0]],                    // S
  [[5,5,0],[0,5,5]],                    // Z
  [[6,0],[6,0],[6,6]],                  // J
  [[0,7],[0,7],[7,7]],                  // L
];

// ============================================================
// STATE
// ============================================================
const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');
const nextCanvas = document.getElementById('nextCanvas');
const nextCtx = nextCanvas.getContext('2d');
const holdCanvas = document.getElementById('holdCanvas');
const holdCtx = holdCanvas.getContext('2d');

let board, piece, nextPiece, holdPiece, canHold;
let score, level, lines, combo;
let gravityDir; // 0=down, 1=left, 2=right
let dropTimer, dropInterval;
let running, gameOver;

// Special modes
let chaosMode = false;
let mirrorMode = false;
let darkMode = false;
let chaosTimer = null;

// Particles for visual effects
let particles = [];
let flashCells = []; // cells to flash on clear

// ============================================================
// BOARD HELPERS
// ============================================================
function createBoard() {
  return Array.from({ length: ROWS }, () => Array(COLS).fill(0));
}

function rotate(matrix, times = 1) {
  let m = matrix;
  for (let t = 0; t < times; t++) {
    m = m[0].map((_, i) => m.map(r => r[i]).reverse());
  }
  return m;
}

function randomPiece() {
  const id = Math.floor(Math.random() * 7) + 1;
  const shape = PIECES[id].map(r => [...r]);
  return { id, shape, x: Math.floor((COLS - shape[0].length) / 2), y: 0 };
}

function collides(b, p, dx = 0, dy = 0, shape = p.shape) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nr = p.y + r + dy;
      const nc = p.x + c + dx;
      if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) return true;
      if (b[nr][nc]) return true;
    }
  }
  return false;
}

function lock(b, p) {
  for (let r = 0; r < p.shape.length; r++) {
    for (let c = 0; c < p.shape[r].length; c++) {
      if (p.shape[r][c]) {
        b[p.y + r][p.x + c] = p.shape[r][c];
      }
    }
  }
}

// ============================================================
// GRAVITY DIRECTIONS
// ============================================================
// We simulate directional gravity by rotating the board perspective.
// Gravity "left" = pieces fall to the left (x decreases)
// Gravity "right" = pieces fall to the right (x increases)

function gravityDelta() {
  if (gravityDir === 0) return { dx: 0, dy: 1 };
  if (gravityDir === 1) return { dx: -1, dy: 0 };
  if (gravityDir === 2) return { dx: 1, dy: 0 };
}

function collidesGrav(dx, dy) {
  return collides(board, piece, dx, dy);
}

function dropPiece() {
  const { dx, dy } = gravityDelta();
  if (!collidesGrav(dx, dy)) {
    piece.x += dx;
    piece.y += dy;
  } else {
    lockPiece();
  }
}

function lockPiece() {
  lock(board, piece);
  clearLines();
  piece = nextPiece;
  nextPiece = randomPiece();
  canHold = true;

  if (collides(board, piece)) {
    endGame();
    return;
  }

  dropInterval = Math.max(100, 800 - (level - 1) * 70);
}

// ============================================================
// LINE CLEARING (supports gravity direction)
// ============================================================
function clearLines() {
  let cleared = [];

  if (gravityDir === 0) {
    // Normal: clear full rows
    for (let r = ROWS - 1; r >= 0; r--) {
      if (board[r].every(v => v !== 0)) cleared.push(r);
    }
    for (const r of cleared) {
      flashCells.push(...board[r].map((_, c) => ({ r, c, t: 1 })));
      board.splice(r, 1);
      board.unshift(Array(COLS).fill(0));
    }
  } else if (gravityDir === 1) {
    // Left gravity: clear full columns (left edge is "floor")
    for (let c = 0; c < COLS; c++) {
      if (board.every(row => row[c] !== 0)) cleared.push(c);
    }
    for (const c of cleared) {
      for (let r = 0; r < ROWS; r++) {
        flashCells.push({ r, c, t: 1 });
        board[r].splice(c, 1);
        board[r].push(0);
      }
    }
  } else if (gravityDir === 2) {
    // Right gravity: clear full columns (right edge is "floor")
    for (let c = COLS - 1; c >= 0; c--) {
      if (board.every(row => row[c] !== 0)) cleared.push(c);
    }
    for (const c of cleared) {
      for (let r = 0; r < ROWS; r++) {
        flashCells.push({ r, c, t: 1 });
        board[r].splice(c, 1);
        board[r].unshift(0);
      }
    }
  }

  if (cleared.length > 0) {
    combo++;
    const pts = [0, 100, 300, 500, 800][Math.min(cleared.length, 4)] * level;
    const comboBonus = combo > 1 ? combo * 50 : 0;
    score += pts + comboBonus;
    lines += cleared.length;
    level = Math.floor(lines / 10) + 1;
    updateUI();
    if (combo > 1) showCombo(combo);
  } else {
    combo = 0;
  }
}

// ============================================================
// HARD DROP & GHOST
// ============================================================
function ghostPiece() {
  const ghost = { ...piece, shape: piece.shape };
  const { dx, dy } = gravityDelta();
  while (!collides(board, ghost, dx, dy)) {
    ghost.x += dx;
    ghost.y += dy;
  }
  return ghost;
}

function hardDrop() {
  const ghost = ghostPiece();
  const distY = Math.abs(ghost.y - piece.y);
  const distX = Math.abs(ghost.x - piece.x);
  score += (distY + distX) * 2;
  piece.x = ghost.x;
  piece.y = ghost.y;
  lockPiece();
  updateUI();
}

// ============================================================
// HOLD
// ============================================================
function holdPieceAction() {
  if (!canHold) return;
  if (holdPiece) {
    const tmp = holdPiece;
    holdPiece = { id: piece.id, shape: piece.shape };
    piece = { ...tmp, x: Math.floor((COLS - tmp.shape[0].length) / 2), y: 0 };
  } else {
    holdPiece = { id: piece.id, shape: piece.shape };
    piece = nextPiece;
    nextPiece = randomPiece();
  }
  canHold = false;
}

// ============================================================
// CHAOS MODE — random cell explosions
// ============================================================
function startChaos() {
  chaosTimer = setInterval(() => {
    if (!running) return;
    // Pick random filled cells and destroy them
    const filled = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (board[r][c]) filled.push({ r, c });
      }
    }
    if (filled.length === 0) return;
    const count = Math.min(3, Math.ceil(filled.length * 0.05));
    for (let i = 0; i < count; i++) {
      const idx = Math.floor(Math.random() * filled.length);
      const { r, c } = filled[idx];
      board[r][c] = 0;
      particles.push({ x: c * CELL + CELL / 2, y: r * CELL + CELL / 2, vx: (Math.random() - 0.5) * 8, vy: (Math.random() - 0.5) * 8, life: 1, color: COLORS[Math.floor(Math.random() * 7) + 1] });
      filled.splice(idx, 1);
    }
    clearLines();
  }, 3000);
}

function stopChaos() {
  clearInterval(chaosTimer);
  chaosTimer = null;
}

// ============================================================
// ROTATE WITH WALL KICK
// ============================================================
function tryRotate() {
  const rotated = rotate(piece.shape);
  const kicks = [0, 1, -1, 2, -2];
  for (const kick of kicks) {
    if (!collides(board, { ...piece, x: piece.x + kick }, 0, 0, rotated)) {
      piece.shape = rotated;
      piece.x += kick;
      return;
    }
  }
}

// ============================================================
// DRAWING
// ============================================================
function drawCell(context, c, r, colorId, alpha = 1) {
  if (!colorId) return;
  const color = COLORS[colorId];
  context.save();
  context.globalAlpha = alpha;

  if (darkMode) {
    // Only outlines in dark mode
    context.strokeStyle = color;
    context.lineWidth = 2;
    context.strokeRect(c * CELL + 1, r * CELL + 1, CELL - 2, CELL - 2);
  } else {
    context.fillStyle = color;
    context.fillRect(c * CELL, r * CELL, CELL, CELL);
    // Highlight
    context.fillStyle = 'rgba(255,255,255,0.25)';
    context.fillRect(c * CELL, r * CELL, CELL, 4);
    context.fillRect(c * CELL, r * CELL, 4, CELL);
    // Shadow
    context.fillStyle = 'rgba(0,0,0,0.3)';
    context.fillRect(c * CELL, r * CELL + CELL - 4, CELL, 4);
    context.fillRect(c * CELL + CELL - 4, r * CELL, 4, CELL);
  }
  context.restore();
}

function drawGrid() {
  ctx.strokeStyle = '#1a1a3a';
  ctx.lineWidth = 0.5;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      ctx.strokeRect(c * CELL, r * CELL, CELL, CELL);
    }
  }
}

function drawBoard() {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const v = mirrorMode ? board[r][COLS - 1 - c] : board[r][c];
      if (v) drawCell(ctx, c, r, v);
    }
  }
}

function drawPiece(p, context = ctx, offsetX = 0, offsetY = 0, alpha = 1) {
  for (let r = 0; r < p.shape.length; r++) {
    for (let c = 0; c < p.shape[r].length; c++) {
      if (p.shape[r][c]) {
        drawCell(context, p.x + c + offsetX, p.y + r + offsetY, p.shape[r][c], alpha);
      }
    }
  }
}

function drawGhost() {
  const ghost = ghostPiece();
  for (let r = 0; r < ghost.shape.length; r++) {
    for (let c = 0; c < ghost.shape[r].length; c++) {
      if (ghost.shape[r][c]) {
        ctx.save();
        ctx.globalAlpha = 0.25;
        ctx.strokeStyle = COLORS[ghost.shape[r][c]];
        ctx.lineWidth = 2;
        ctx.strokeRect((ghost.x + c) * CELL + 1, (ghost.y + r) * CELL + 1, CELL - 2, CELL - 2);
        ctx.restore();
      }
    }
  }
}

function drawFlashCells() {
  flashCells = flashCells.filter(fc => fc.t > 0);
  for (const fc of flashCells) {
    ctx.save();
    ctx.globalAlpha = fc.t;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(fc.c * CELL, fc.r * CELL, CELL, CELL);
    ctx.restore();
    fc.t -= 0.08;
  }
}

function drawParticles() {
  particles = particles.filter(p => p.life > 0);
  for (const p of particles) {
    ctx.save();
    ctx.globalAlpha = p.life;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5 * p.life, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.3;
    p.life -= 0.04;
  }
}

function drawGravityIndicator() {
  const arrows = ['↓ Вниз', '← Влево', '→ Вправо'];
  document.getElementById('gravity-dir').textContent = arrows[gravityDir];
}

function drawPreview(context, p, label) {
  context.clearRect(0, 0, 120, 120);
  if (!p) return;
  const offX = Math.floor((4 - p.shape[0].length) / 2);
  const offY = Math.floor((4 - p.shape.length) / 2);
  for (let r = 0; r < p.shape.length; r++) {
    for (let c = 0; c < p.shape[r].length; c++) {
      if (p.shape[r][c]) {
        drawCell(context, c + offX, r + offY, p.shape[r][c]);
      }
    }
  }
}

// ============================================================
// MAIN LOOP
// ============================================================
let lastTime = 0;
let elapsed = 0;

function gameLoop(ts) {
  if (!running) return;

  const dt = ts - lastTime;
  lastTime = ts;
  elapsed += dt;

  if (elapsed >= dropInterval) {
    dropPiece();
    elapsed = 0;
  }

  // Draw
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();
  drawBoard();
  drawGhost();
  drawPiece(piece);
  drawFlashCells();
  drawParticles();
  drawPreview(nextCtx, nextPiece);
  drawPreview(holdCtx, holdPiece);

  requestAnimationFrame(gameLoop);
}

// ============================================================
// UI
// ============================================================
function updateUI() {
  document.getElementById('score').textContent = score.toLocaleString();
  document.getElementById('level').textContent = level;
  document.getElementById('lines').textContent = lines;
  drawGravityIndicator();
}

function showCombo(n) {
  const el = document.getElementById('combo-display');
  const txt = document.getElementById('combo-text');
  txt.textContent = `${n}x КОМБО!`;
  el.classList.remove('hidden');
  // Restart animation
  txt.style.animation = 'none';
  txt.offsetHeight; // reflow
  txt.style.animation = '';
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.add('hidden'), 1500);
}

function showOverlay(text, btnText = 'НАЧАТЬ') {
  document.getElementById('overlay-text').textContent = text;
  document.getElementById('overlay-btn').textContent = btnText;
  document.getElementById('overlay').classList.remove('hidden');
}

function hideOverlay() {
  document.getElementById('overlay').classList.add('hidden');
}

// ============================================================
// GAME START / END
// ============================================================
function startGame() {
  board = createBoard();
  piece = randomPiece();
  nextPiece = randomPiece();
  holdPiece = null;
  canHold = true;
  score = 0;
  level = 1;
  lines = 0;
  combo = 0;
  gravityDir = 0;
  dropInterval = 800;
  particles = [];
  flashCells = [];
  gameOver = false;
  running = true;
  hideOverlay();
  updateUI();

  if (chaosMode) startChaos();

  lastTime = performance.now();
  requestAnimationFrame(gameLoop);
}

function endGame() {
  running = false;
  gameOver = true;
  if (chaosTimer) stopChaos();
  showOverlay(`ИГРА ОКОНЧЕНА\nСчёт: ${score.toLocaleString()}`, 'СНОВА');
}

// ============================================================
// INPUT
// ============================================================
document.addEventListener('keydown', e => {
  if (!running && !gameOver) return;

  switch (e.code) {
    case 'ArrowLeft':
      if (!collidesGrav(-1, 0)) piece.x--;
      break;
    case 'ArrowRight':
      if (!collidesGrav(1, 0)) piece.x++;
      break;
    case 'ArrowDown':
      dropPiece();
      score++;
      elapsed = 0;
      updateUI();
      break;
    case 'ArrowUp':
      tryRotate();
      break;
    case 'Space':
      hardDrop();
      break;
    case 'KeyC':
      holdPieceAction();
      break;
    case 'KeyG':
      gravityDir = (gravityDir + 1) % 3;
      // Reset piece to spawn position for new direction
      piece.x = Math.floor((COLS - piece.shape[0].length) / 2);
      piece.y = 0;
      drawGravityIndicator();
      break;
    default:
      return;
  }
  e.preventDefault();
});

document.getElementById('overlay-btn').addEventListener('click', startGame);

// Mode buttons
document.getElementById('btn-chaos').addEventListener('click', () => {
  chaosMode = !chaosMode;
  document.getElementById('btn-chaos').classList.toggle('active', chaosMode);
  if (running) {
    if (chaosMode) startChaos();
    else stopChaos();
  }
});

document.getElementById('btn-mirror').addEventListener('click', () => {
  mirrorMode = !mirrorMode;
  document.getElementById('btn-mirror').classList.toggle('active', mirrorMode);
});

document.getElementById('btn-dark').addEventListener('click', () => {
  darkMode = !darkMode;
  document.getElementById('btn-dark').classList.toggle('active', darkMode);
  document.body.classList.toggle('dark-mode', darkMode);
});

// ============================================================
// INIT — show start screen
// ============================================================
showOverlay('SUPER TETRIS', 'НАЧАТЬ');

"use strict";

(() => {
  /* =========================================================
   * 1. 설정
   * ========================================================= */
  const CONFIG = {
    cols: 10,
    rows: 20,
    cell: 32,            // 블록 한 칸 크기 (논리 픽셀)
    lockDelay: 500,      // 바닥에 닿은 뒤 고정까지 대기(ms)
    maxLockResets: 15,   // 바닥에서 움직여 고정을 미룰 수 있는 횟수
    clearDuration: 300,  // 줄 제거 애니메이션(ms)
    das: 160,            // 키를 누르고 있을 때 연속 이동 시작까지(ms)
    arr: 40,             // 연속 이동 간격(ms)
    softDropRate: 35,    // ↓ 누르고 있을 때 내려가는 간격(ms)
    previewCount: 5,
    storageKey: "blockdrop-best",
  };

  const PIECES = {
    I: { color: "#22d3ee", shape: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]] },
    O: { color: "#facc15", shape: [[1, 1], [1, 1]] },
    T: { color: "#a855f7", shape: [[0, 1, 0], [1, 1, 1], [0, 0, 0]] },
    S: { color: "#22c55e", shape: [[0, 1, 1], [1, 1, 0], [0, 0, 0]] },
    Z: { color: "#f43f5e", shape: [[1, 1, 0], [0, 1, 1], [0, 0, 0]] },
    J: { color: "#3b82f6", shape: [[1, 0, 0], [1, 1, 1], [0, 0, 0]] },
    L: { color: "#fb923c", shape: [[0, 0, 1], [1, 1, 1], [0, 0, 0]] },
  };
  const TYPES = Object.keys(PIECES);

  // 회전 시 벽/블록에 막히면 시도할 위치 (SRS 방식, y는 위쪽이 +)
  const KICKS = {
    "0>1": [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    "1>0": [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    "1>2": [[0, 0], [1, 0], [1, -1], [0, 2], [1, 2]],
    "2>1": [[0, 0], [-1, 0], [-1, 1], [0, -2], [-1, -2]],
    "2>3": [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
    "3>2": [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    "3>0": [[0, 0], [-1, 0], [-1, -1], [0, 2], [-1, 2]],
    "0>3": [[0, 0], [1, 0], [1, 1], [0, -2], [1, -2]],
  };
  const KICKS_I = {
    "0>1": [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
    "1>0": [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
    "1>2": [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
    "2>1": [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
    "2>3": [[0, 0], [2, 0], [-1, 0], [2, 1], [-1, -2]],
    "3>2": [[0, 0], [-2, 0], [1, 0], [-2, -1], [1, 2]],
    "3>0": [[0, 0], [1, 0], [-2, 0], [1, -2], [-2, 1]],
    "0>3": [[0, 0], [-1, 0], [2, 0], [-1, 2], [2, -1]],
  };

  const LINE_SCORES = [0, 100, 300, 500, 800];
  const LINE_LABELS = ["", "SINGLE", "DOUBLE", "TRIPLE", "QUAD!"];

  /* =========================================================
   * 2. DOM
   * ========================================================= */
  const $ = (id) => document.getElementById(id);
  const el = {
    stage: $("stage"),
    score: $("score"),
    level: $("level"),
    lines: $("lines"),
    best: $("best"),
    levelProgress: $("level-progress"),
    pauseBtn: $("btn-pause"),
    quitBtn: $("btn-quit"),
    toast: $("toast"),
    titleBest: $("title-best"),
    overTitle: $("over-title"),
    overRecord: $("over-record"),
    overScore: $("over-score"),
    overLines: $("over-lines"),
    overLevel: $("over-level"),
    screens: {
      title: $("screen-title"),
      pause: $("screen-pause"),
      confirm: $("screen-confirm"),
      over: $("screen-over"),
    },
  };

  /* 고해상도 화면에서도 선명하게 그리도록 캔버스 설정 */
  function setupCanvas(canvas, w, h) {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  const view = {
    board: setupCanvas($("board"), CONFIG.cols * CONFIG.cell, CONFIG.rows * CONFIG.cell),
    hold: setupCanvas($("hold"), 140, 90),
    next: setupCanvas($("next"), 140, 300),
  };

  /* =========================================================
   * 3. 상태
   * ========================================================= */
  const game = {
    state: "title", // title | playing | paused | confirm | over
    board: emptyBoard(),
    piece: null,
    bag: [],
    queue: [],
    hold: null,
    canHold: true,
    score: 0,
    lines: 0,
    level: 1,
    best: loadBest(),
    bestAtStart: 0,
    dropTimer: 0,
    lockTimer: 0,
    lockResets: 0,
    clearing: null, // { rows: number[], t: number }
  };

  const input = { left: false, right: false, soft: false, dir: 0, dasTimer: 0, arrTimer: 0, softTimer: 0 };

  function loadBest() {
    try { return parseInt(localStorage.getItem(CONFIG.storageKey), 10) || 0; } catch { return 0; }
  }
  function saveBest() {
    try { localStorage.setItem(CONFIG.storageKey, String(game.best)); } catch { /* 저장 불가 환경 */ }
  }

  /* =========================================================
   * 4. 게임 로직
   * ========================================================= */
  function emptyBoard() {
    return Array.from({ length: CONFIG.rows }, () => Array(CONFIG.cols).fill(null));
  }

  const rotateCW = (m) => m[0].map((_, i) => m.map((row) => row[i]).reverse());
  const rotateCCW = (m) => m[0].map((_, i) => m.map((row) => row[row.length - 1 - i]));

  function refillBag() {
    const set = TYPES.slice();
    for (let i = set.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [set[i], set[j]] = [set[j], set[i]];
    }
    game.bag.push(...set);
  }

  function takeNextType() {
    while (game.queue.length <= CONFIG.previewCount) {
      if (!game.bag.length) refillBag();
      game.queue.push(game.bag.shift());
    }
    return game.queue.shift();
  }

  function createPiece(type) {
    const shape = PIECES[type].shape.map((r) => r.slice());
    return {
      type,
      shape,
      rot: 0,
      x: Math.floor((CONFIG.cols - shape[0].length) / 2),
      y: type === "I" ? -1 : 0,
    };
  }

  function collides(shape, x, y) {
    for (let r = 0; r < shape.length; r++) {
      for (let c = 0; c < shape[r].length; c++) {
        if (!shape[r][c]) continue;
        const nx = x + c;
        const ny = y + r;
        if (nx < 0 || nx >= CONFIG.cols || ny >= CONFIG.rows) return true;
        if (ny >= 0 && game.board[ny][nx]) return true;
      }
    }
    return false;
  }

  const onGround = () => collides(game.piece.shape, game.piece.x, game.piece.y + 1);

  function ghostY() {
    const p = game.piece;
    let y = p.y;
    while (!collides(p.shape, p.x, y + 1)) y++;
    return y;
  }

  /* 바닥에서 움직이면 고정 타이머를 초기화 (횟수 제한 있음) */
  function resetLockTimer() {
    if (game.lockTimer > 0 && game.lockResets < CONFIG.maxLockResets) {
      game.lockTimer = 0;
      game.lockResets++;
    }
  }

  function move(dx) {
    const p = game.piece;
    if (collides(p.shape, p.x + dx, p.y)) return false;
    p.x += dx;
    resetLockTimer();
    return true;
  }

  function rotate(dir) {
    const p = game.piece;
    if (p.type === "O") return;
    const shape = dir > 0 ? rotateCW(p.shape) : rotateCCW(p.shape);
    const rot = (p.rot + (dir > 0 ? 1 : 3)) % 4;
    const kicks = (p.type === "I" ? KICKS_I : KICKS)[`${p.rot}>${rot}`];
    for (const [kx, ky] of kicks) {
      if (!collides(shape, p.x + kx, p.y - ky)) {
        Object.assign(p, { shape, rot, x: p.x + kx, y: p.y - ky });
        resetLockTimer();
        return;
      }
    }
  }

  function softDrop() {
    const p = game.piece;
    if (collides(p.shape, p.x, p.y + 1)) return;
    p.y++;
    game.score += 1;
    game.dropTimer = 0;
    updateHUD();
  }

  function hardDrop() {
    const p = game.piece;
    let dist = 0;
    while (!collides(p.shape, p.x, p.y + 1)) { p.y++; dist++; }
    game.score += dist * 2;
    lockPiece();
  }

  function holdPiece() {
    if (!game.canHold) return;
    const current = game.piece.type;
    game.piece = createPiece(game.hold || takeNextType());
    game.hold = current;
    game.canHold = false;
    game.lockTimer = 0;
    game.lockResets = 0;
    game.dropTimer = 0;
    renderSide();
  }

  function spawn() {
    game.piece = createPiece(takeNextType());
    game.canHold = true;
    game.lockTimer = 0;
    game.lockResets = 0;
    game.dropTimer = 0;
    renderSide();
    if (collides(game.piece.shape, game.piece.x, game.piece.y)) endGame("topout");
  }

  function lockPiece() {
    const p = game.piece;
    let aboveTop = false;

    p.shape.forEach((row, r) => row.forEach((v, c) => {
      if (!v) return;
      const y = p.y + r;
      if (y < 0) aboveTop = true;
      else game.board[y][p.x + c] = p.type;
    }));

    if (aboveTop) { endGame("topout"); return; }

    const full = [];
    game.board.forEach((row, r) => { if (row.every(Boolean)) full.push(r); });

    if (full.length) {
      game.piece = null;
      game.clearing = { rows: full, t: 0 };
    } else {
      spawn();
    }
    updateDanger();
    updateHUD();
  }

  function finishClear() {
    const { rows } = game.clearing;
    game.board = game.board.filter((_, i) => !rows.includes(i));
    while (game.board.length < CONFIG.rows) game.board.unshift(Array(CONFIG.cols).fill(null));

    const prevLevel = game.level;
    const points = LINE_SCORES[rows.length] * game.level;
    game.lines += rows.length;
    game.score += points;
    game.level = Math.floor(game.lines / 10) + 1;
    game.clearing = null;

    const levelUp = game.level > prevLevel;
    showToast(LINE_LABELS[rows.length], `+${points}${levelUp ? `  ·  LEVEL ${game.level}` : ""}`);

    updateDanger();
    updateHUD();
    spawn();
  }

  function dropInterval() {
    const lv = game.level - 1;
    return Math.max(50, 1000 * Math.pow(0.8 - lv * 0.007, lv));
  }

  function update(dt) {
    if (game.clearing) {
      game.clearing.t += dt;
      if (game.clearing.t >= CONFIG.clearDuration) finishClear();
      return;
    }
    if (!game.piece) return;

    handleHeldKeys(dt);
    if (!game.piece || game.state !== "playing") return;

    if (onGround()) {
      game.lockTimer += dt;
      if (game.lockTimer >= CONFIG.lockDelay || game.lockResets >= CONFIG.maxLockResets) lockPiece();
    } else {
      game.lockTimer = 0;
      game.dropTimer += dt;
      const interval = dropInterval();
      while (game.dropTimer >= interval && !onGround()) {
        game.piece.y++;
        game.dropTimer -= interval;
      }
    }
  }

  /* =========================================================
   * 5. 게임 흐름 (시작 / 일시정지 / 종료)
   * ========================================================= */
  function setState(state) {
    game.state = state;
    document.body.dataset.state = state;
    const active = state === "playing" || state === "paused" || state === "confirm";
    el.pauseBtn.disabled = !active;
    el.quitBtn.disabled = !active;
    el.pauseBtn.textContent = state === "paused" || state === "confirm" ? "계속하기" : "일시정지";
  }

  function showScreen(name) {
    for (const [key, screen] of Object.entries(el.screens)) screen.hidden = key !== name;
  }

  function startGame() {
    Object.assign(game, {
      board: emptyBoard(),
      piece: null,
      bag: [],
      queue: [],
      hold: null,
      canHold: true,
      score: 0,
      lines: 0,
      level: 1,
      bestAtStart: game.best,
      clearing: null,
    });
    resetInput();
    setState("playing");
    showScreen(null);
    updateDanger();
    updateHUD();
    spawn();
  }

  function pauseGame() {
    if (game.state !== "playing") return;
    setState("paused");
    showScreen("pause");
  }

  function resumeGame() {
    if (game.state !== "paused" && game.state !== "confirm") return;
    resetInput();
    setState("playing");
    showScreen(null);
  }

  function requestQuit() {
    if (game.state !== "playing" && game.state !== "paused") return;
    setState("confirm");
    showScreen("confirm");
  }

  function endGame(reason) {
    game.piece = null;
    game.clearing = null;
    saveBest();

    el.overTitle.textContent = reason === "quit" ? "게임 종료" : "GAME OVER";
    el.overScore.textContent = game.score.toLocaleString();
    el.overLines.textContent = game.lines;
    el.overLevel.textContent = game.level;
    el.overRecord.hidden = !(game.score > game.bestAtStart && game.score > 0);

    setState("over");
    showScreen("over");
  }

  function goToTitle() {
    Object.assign(game, { board: emptyBoard(), piece: null, hold: null, queue: [], score: 0, lines: 0, level: 1 });
    el.titleBest.textContent = game.best.toLocaleString();
    updateDanger();
    updateHUD();
    renderSide();
    setState("title");
    showScreen("title");
  }

  /* =========================================================
   * 6. 화면 갱신 (HUD)
   * ========================================================= */
  function updateHUD() {
    if (game.score > game.best) game.best = game.score;
    el.score.textContent = game.score.toLocaleString();
    el.level.textContent = game.level;
    el.lines.textContent = game.lines;
    el.best.textContent = game.best.toLocaleString();
    el.levelProgress.style.width = `${(game.lines % 10) * 10}%`;
  }

  /* 블록이 위쪽 4줄까지 쌓이면 경고 표시 */
  function updateDanger() {
    const high = game.board.slice(0, 4).some((row) => row.some(Boolean));
    el.stage.classList.toggle("danger", high);
  }

  function showToast(main, sub) {
    el.toast.querySelector("strong").textContent = main;
    el.toast.querySelector("span").textContent = sub;
    el.toast.classList.remove("show");
    void el.toast.offsetWidth; // 애니메이션 재시작
    el.toast.classList.add("show");
  }

  /* =========================================================
   * 7. 그리기
   * ========================================================= */
  function mix(hex, amount) {
    const n = parseInt(hex.slice(1), 16);
    const target = amount < 0 ? 0 : 255;
    const t = Math.abs(amount);
    const ch = (v) => Math.round(v + (target - v) * t);
    return `rgb(${ch(n >> 16)}, ${ch((n >> 8) & 255)}, ${ch(n & 255)})`;
  }
  for (const p of Object.values(PIECES)) {
    p.light = mix(p.color, 0.3);
    p.dark = mix(p.color, -0.2);
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function drawCell(c, x, y, size, type, alpha = 1) {
    const p = PIECES[type];
    const pad = size * 0.06;
    const s = size - pad * 2;
    const r = size * 0.18;

    c.globalAlpha = alpha;
    const g = c.createLinearGradient(x, y, x, y + size);
    g.addColorStop(0, p.light);
    g.addColorStop(1, p.dark);
    c.fillStyle = g;
    roundRect(c, x + pad, y + pad, s, s, r);
    c.fill();

    // 윗부분 반사광
    c.fillStyle = "rgba(255, 255, 255, 0.25)";
    roundRect(c, x + pad * 2.5, y + pad * 2.5, s - pad * 3, s * 0.3, r * 0.6);
    c.fill();
    c.globalAlpha = 1;
  }

  function drawGhost(c, x, y, size, type) {
    const pad = size * 0.1;
    const color = PIECES[type].color;
    roundRect(c, x + pad, y + pad, size - pad * 2, size - pad * 2, size * 0.16);
    c.globalAlpha = 0.12;
    c.fillStyle = color;
    c.fill();
    c.globalAlpha = 0.6;
    c.strokeStyle = color;
    c.lineWidth = 1.5;
    c.stroke();
    c.globalAlpha = 1;
  }

  function renderBoard() {
    const { ctx: c, w, h } = view.board;
    const { cols, rows, cell } = CONFIG;
    c.clearRect(0, 0, w, h);

    // 배경 격자
    c.fillStyle = "rgba(255, 255, 255, 0.022)";
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        roundRect(c, x * cell + 2, y * cell + 2, cell - 4, cell - 4, 5);
        c.fill();
      }
    }

    // 쌓인 블록
    const clearing = game.clearing;
    const progress = clearing ? clearing.t / CONFIG.clearDuration : 0;
    for (let y = 0; y < rows; y++) {
      const isClearing = clearing && clearing.rows.includes(y);
      for (let x = 0; x < cols; x++) {
        const type = game.board[y][x];
        if (!type) continue;
        if (isClearing) {
          const s = cell * (1 - progress);
          const off = (cell - s) / 2;
          drawCell(c, x * cell + off, y * cell + off, s, type, 1 - progress * 0.5);
        } else {
          drawCell(c, x * cell, y * cell, cell, type);
        }
      }
      if (isClearing) {
        c.fillStyle = `rgba(255, 255, 255, ${0.7 * (1 - progress)})`;
        c.fillRect(0, y * cell, w, cell);
      }
    }

    // 고스트 + 현재 블록
    const p = game.piece;
    if (p) {
      const gy = ghostY();
      p.shape.forEach((row, r) => row.forEach((v, cIdx) => {
        if (!v) return;
        const px = (p.x + cIdx) * cell;
        if (gy !== p.y && gy + r >= 0) drawGhost(c, px, (gy + r) * cell, cell, p.type);
      }));
      p.shape.forEach((row, r) => row.forEach((v, cIdx) => {
        if (v && p.y + r >= 0) drawCell(c, (p.x + cIdx) * cell, (p.y + r) * cell, cell, p.type);
      }));
    }
  }

  /* 미니 캔버스에 블록 하나를 가운데 정렬해서 그림 */
  function drawMiniPiece(c, type, cx, cy, size, alpha = 1) {
    const shape = PIECES[type].shape;
    const cells = [];
    shape.forEach((row, r) => row.forEach((v, col) => { if (v) cells.push([r, col]); }));
    const minR = Math.min(...cells.map((p) => p[0]));
    const maxR = Math.max(...cells.map((p) => p[0]));
    const minC = Math.min(...cells.map((p) => p[1]));
    const maxC = Math.max(...cells.map((p) => p[1]));
    const left = cx - ((maxC - minC + 1) * size) / 2;
    const top = cy - ((maxR - minR + 1) * size) / 2;
    for (const [r, col] of cells) drawCell(c, left + (col - minC) * size, top + (r - minR) * size, size, type, alpha);
  }

  function renderSide() {
    const hold = view.hold;
    hold.ctx.clearRect(0, 0, hold.w, hold.h);
    if (game.hold) drawMiniPiece(hold.ctx, game.hold, hold.w / 2, hold.h / 2, 24, game.canHold ? 1 : 0.3);

    const next = view.next;
    next.ctx.clearRect(0, 0, next.w, next.h);
    game.queue.slice(0, CONFIG.previewCount).forEach((type, i) => {
      const first = i === 0;
      const y = first ? 40 : 100 + (i - 1) * 52;
      drawMiniPiece(next.ctx, type, next.w / 2, y, first ? 24 : 17, first ? 1 : 0.75);
    });
  }

  /* =========================================================
   * 8. 입력
   * ========================================================= */
  const KEYMAP = {
    ArrowLeft: "left",
    ArrowRight: "right",
    ArrowDown: "soft",
    ArrowUp: "cw",
    KeyX: "cw",
    KeyZ: "ccw",
    Space: "hard",
    KeyC: "hold",
    ShiftLeft: "hold",
    ShiftRight: "hold",
    KeyP: "pause",
    Escape: "pause",
    KeyQ: "quit",
    Enter: "enter",
  };

  function resetInput() {
    Object.assign(input, { left: false, right: false, soft: false, dir: 0, dasTimer: 0, arrTimer: 0, softTimer: 0 });
  }

  const canControl = () => game.state === "playing" && game.piece && !game.clearing;

  function press(action, isRepeat = false) {
    // 메뉴 관련 키
    switch (action) {
      case "enter":
        if (game.state === "title" || game.state === "over") startGame();
        else if (game.state === "paused" || game.state === "confirm") resumeGame();
        return;
      case "pause":
        if (game.state === "playing") pauseGame();
        else if (game.state === "paused" || game.state === "confirm") resumeGame();
        return;
      case "quit":
        if (game.state === "confirm") endGame("quit");
        else requestQuit();
        return;
    }

    if (game.state !== "playing" || isRepeat) return;

    // 누르고 있는 키 상태는 애니메이션 중에도 기록
    if (action === "left" || action === "right") {
      input[action] = true;
      input.dir = action === "left" ? -1 : 1;
      input.dasTimer = 0;
      input.arrTimer = 0;
    }
    if (action === "soft") { input.soft = true; input.softTimer = 0; }

    if (!canControl()) return;
    switch (action) {
      case "left": move(-1); break;
      case "right": move(1); break;
      case "soft": softDrop(); break;
      case "hard": hardDrop(); break;
      case "cw": rotate(1); break;
      case "ccw": rotate(-1); break;
      case "hold": holdPiece(); break;
    }
  }

  function release(action) {
    if (action === "left" || action === "right") {
      input[action] = false;
      const other = action === "left" ? "right" : "left";
      input.dir = input[other] ? (other === "left" ? -1 : 1) : 0;
      input.dasTimer = 0;
      input.arrTimer = 0;
    }
    if (action === "soft") input.soft = false;
  }

  function handleHeldKeys(dt) {
    if (input.dir) {
      input.dasTimer += dt;
      if (input.dasTimer >= CONFIG.das) {
        input.arrTimer += dt;
        while (input.arrTimer >= CONFIG.arr) {
          input.arrTimer -= CONFIG.arr;
          if (!move(input.dir)) { input.arrTimer = 0; break; }
        }
      }
    }
    if (input.soft) {
      input.softTimer += dt;
      while (input.softTimer >= CONFIG.softDropRate) {
        input.softTimer -= CONFIG.softDropRate;
        softDrop();
      }
    }
  }

  document.addEventListener("keydown", (e) => {
    const action = KEYMAP[e.code];
    if (!action) return;
    e.preventDefault();
    press(action, e.repeat);
  });

  document.addEventListener("keyup", (e) => {
    const action = KEYMAP[e.code];
    if (action) release(action);
  });

  // 창을 벗어나면 자동 일시정지
  window.addEventListener("blur", () => {
    resetInput();
    pauseGame();
  });

  // 버튼 명령 (data-cmd)
  const COMMANDS = {
    start: startGame,
    resume: resumeGame,
    pause: () => (game.state === "playing" ? pauseGame() : resumeGame()),
    quit: requestQuit,
    "confirm-quit": () => endGame("quit"),
    title: goToTitle,
  };

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-cmd]");
    if (!btn) return;
    btn.blur(); // Space 키가 버튼을 다시 누르지 않도록
    COMMANDS[btn.dataset.cmd]?.();
  });

  // 모바일 터치 버튼 (누르고 있으면 반복)
  document.querySelectorAll(".touch button").forEach((btn) => {
    const action = btn.dataset.action;
    btn.addEventListener("pointerdown", (e) => { e.preventDefault(); press(action); });
    ["pointerup", "pointerleave", "pointercancel"].forEach((ev) =>
      btn.addEventListener(ev, () => release(action))
    );
  });

  /* =========================================================
   * 9. 메인 루프
   * ========================================================= */
  let lastTime = performance.now();

  function loop(now) {
    const dt = Math.min(now - lastTime, 100);
    lastTime = now;
    if (game.state === "playing") update(dt);
    renderBoard();
    requestAnimationFrame(loop);
  }

  goToTitle();
  requestAnimationFrame(loop);
})();

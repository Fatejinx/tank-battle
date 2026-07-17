"use client";

import { useRef, useEffect, useCallback, useState } from "react";

// ========== 类型定义 ==========
type Direction = "up" | "down" | "left" | "right";

interface Bullet {
  x: number;
  y: number;
  direction: Direction;
  speed: number;
  owner: "player" | "enemy";
}

interface Tank {
  x: number;
  y: number;
  direction: Direction;
  speed: number;
  color: string;
  alive: boolean;
  shootCooldown: number;
}

interface Block {
  x: number;
  y: number;
  width: number;
  height: number;
  hp: number; // -1 = 不可破坏（钢铁），1 = 可破坏（砖块）
}

// ========== 常量 ==========
const CANVAS_W = 780;
const CANVAS_H = 580;
const CELL_SIZE = 40;
const COLS = CANVAS_W / CELL_SIZE; // 19.5 → 用整数
const ROWS = Math.floor(CANVAS_H / CELL_SIZE); // 14
const PLAYER_SPEED = 3;
const BULLET_SPEED = 6;
const ENEMY_SPEED = 1.5;
const MAX_ENEMIES = 4;
const SHOOT_COOLDOWN_MAX = 30;
const ENEMY_SHOOT_COOLDOWN = 80;

// ========== 生成地图障碍物 ==========
function generateBlocks(): Block[] {
  const blocks: Block[] = [];
  const rows = ROWS;
  const cols = Math.floor(CANVAS_W / CELL_SIZE); // 19

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // 留出出生点
      if (r === rows - 2 && c === Math.floor(cols / 2)) continue; // 玩家出生点
      if (r === 1 && c === 1) continue; // 敌人出生点1
      if (r === 1 && c === cols - 2) continue; // 敌人出生点2
      if (r === 1 && c === Math.floor(cols / 2)) continue; // 敌人出生点3

      // 边界
      if (r === 0 || r === rows - 1 || c === 0 || c === cols - 1) {
        blocks.push({ x: c * CELL_SIZE, y: r * CELL_SIZE, width: CELL_SIZE, height: CELL_SIZE, hp: -1 });
        continue;
      }

      // 随机生成一些砖块 (约20%概率)
      if (Math.random() < 0.22) {
        const isSteel = Math.random() < 0.08;
        blocks.push({
          x: c * CELL_SIZE,
          y: r * CELL_SIZE,
          width: CELL_SIZE,
          height: CELL_SIZE,
          hp: isSteel ? -1 : 1,
        });
      }
    }
  }
  return blocks;
}

// ========== 主组件 ==========
export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const animRef = useRef<number>(0);

  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [gameOver, setGameOver] = useState(false);
  const [gameStarted, setGameStarted] = useState(false);

  // 游戏状态 refs（避免闭包问题）
  const playerRef = useRef<Tank>({ x: 0, y: 0, direction: "up", speed: PLAYER_SPEED, color: "#3bf", alive: true, shootCooldown: 0 });
  const enemiesRef = useRef<Tank[]>([]);
  const bulletsRef = useRef<Bullet[]>([]);
  const blocksRef = useRef<Block[]>([]);
  const scoreRef = useRef(0);
  const livesRef = useRef(3);
  const gameOverRef = useRef(false);
  const spawnTimerRef = useRef(0);

  // 初始化游戏
  const initGame = useCallback(() => {
    const cols = Math.floor(CANVAS_W / CELL_SIZE);
    const rows = ROWS;

    playerRef.current = {
      x: Math.floor(cols / 2) * CELL_SIZE + CELL_SIZE / 2,
      y: (rows - 2) * CELL_SIZE + CELL_SIZE / 2,
      direction: "up",
      speed: PLAYER_SPEED,
      color: "#3bf",
      alive: true,
      shootCooldown: 0,
    };
    enemiesRef.current = [];
    bulletsRef.current = [];
    blocksRef.current = generateBlocks();
    scoreRef.current = 0;
    livesRef.current = 3;
    gameOverRef.current = false;
    spawnTimerRef.current = 0;

    setScore(0);
    setLives(3);
    setGameOver(false);
  }, []);

  // 生成敌人
  const spawnEnemy = useCallback(() => {
    if (enemiesRef.current.length >= MAX_ENEMIES) return;
    const cols = Math.floor(CANVAS_W / CELL_SIZE);
    const spawns = [
      { c: 1, r: 1 },
      { c: cols - 2, r: 1 },
      { c: Math.floor(cols / 2), r: 1 },
    ];
    const sp = spawns[Math.floor(Math.random() * spawns.length)];
    const enemy: Tank = {
      x: sp.c * CELL_SIZE + CELL_SIZE / 2,
      y: sp.r * CELL_SIZE + CELL_SIZE / 2,
      direction: "down",
      speed: ENEMY_SPEED,
      color: "#e33",
      alive: true,
      shootCooldown: Math.floor(Math.random() * ENEMY_SHOOT_COOLDOWN),
    };
    enemiesRef.current = [...enemiesRef.current, enemy];
  }, []);

  // 碰撞检测辅助
  const rectCollide = (
    ax: number, ay: number, aw: number, ah: number,
    bx: number, by: number, bw: number, bh: number
  ) => {
    return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  };

  // 坦克和障碍物碰撞
  const tankBlockCollide = (tank: Tank, blocks: Block[]): boolean => {
    const half = CELL_SIZE / 2 - 2;
    for (const b of blocks) {
      if (rectCollide(tank.x - half, tank.y - half, half * 2, half * 2, b.x, b.y, b.width, b.height)) {
        return true;
      }
    }
    return false;
  };

  // 游戏主循环
  const gameLoop = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const keys = keysRef.current;
    const player = playerRef.current;
    const enemies = enemiesRef.current;
    let bullets = bulletsRef.current;
    let blocks = blocksRef.current;

    if (gameOverRef.current) {
      // 仍渲染最后一帧
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      renderGame(ctx, player, enemies, bullets, blocks);
      ctx.fillStyle = "rgba(0,0,0,0.65)";
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      ctx.fillStyle = "#fff";
      ctx.font = "bold 42px monospace";
      ctx.textAlign = "center";
      ctx.fillText("游戏结束", CANVAS_W / 2, CANVAS_H / 2 - 20);
      ctx.font = "20px monospace";
      ctx.fillText(`得分: ${scoreRef.current}`, CANVAS_W / 2, CANVAS_H / 2 + 30);
      ctx.fillText("按 R 重新开始", CANVAS_W / 2, CANVAS_H / 2 + 60);
      animRef.current = requestAnimationFrame(gameLoop);
      return;
    }

    // --- 玩家移动 ---
    if (player.alive) {
      let dx = 0, dy = 0;
      let newDir = player.direction;
      if (keys.has("w") || keys.has("arrowup")) { dy = -player.speed; newDir = "up"; }
      else if (keys.has("s") || keys.has("arrowdown")) { dy = player.speed; newDir = "down"; }
      else if (keys.has("a") || keys.has("arrowleft")) { dx = -player.speed; newDir = "left"; }
      else if (keys.has("d") || keys.has("arrowright")) { dx = player.speed; newDir = "right"; }

      player.direction = newDir;

      if (dx !== 0 || dy !== 0) {
        const origX = player.x, origY = player.y;
        player.x += dx;
        player.y += dy;

        // 边界
        const half = CELL_SIZE / 2;
        if (player.x - half < 0 || player.x + half > CANVAS_W || player.y - half < 0 || player.y + half > CANVAS_H) {
          player.x = origX; player.y = origY;
        }
        // 障碍物
        if (tankBlockCollide(player, blocks)) {
          player.x = origX; player.y = origY;
        }
        // 敌人碰撞
        for (const e of enemies) {
          if (!e.alive) continue;
          if (rectCollide(player.x - half, player.y - half, half * 2, half * 2, e.x - half, e.y - half, half * 2, half * 2)) {
            player.x = origX; player.y = origY;
            break;
          }
        }
      }

      // 射击
      if (player.shootCooldown > 0) player.shootCooldown--;
      if (keys.has(" ") && player.shootCooldown <= 0) {
        bullets = [
          ...bullets,
          { x: player.x, y: player.y, direction: player.direction, speed: BULLET_SPEED, owner: "player" },
        ];
        player.shootCooldown = SHOOT_COOLDOWN_MAX;
      }
    }

    // --- 敌人 AI ---
    for (const e of enemies) {
      if (!e.alive) continue;

      // 随机改变方向
      if (Math.random() < 0.02) {
        const dirs: Direction[] = ["up", "down", "left", "right"];
        e.direction = dirs[Math.floor(Math.random() * dirs.length)];
      }

      // 移动
      const origX = e.x, origY = e.y;
      switch (e.direction) {
        case "up": e.y -= e.speed; break;
        case "down": e.y += e.speed; break;
        case "left": e.x -= e.speed; break;
        case "right": e.x += e.speed; break;
      }

      // 边界
      const half = CELL_SIZE / 2;
      if (e.x - half < 0 || e.x + half > CANVAS_W || e.y - half < 0 || e.y + half > CANVAS_H) {
        e.x = origX; e.y = origY;
        const dirs: Direction[] = ["up", "down", "left", "right"];
        e.direction = dirs[Math.floor(Math.random() * dirs.length)];
      }
      // 障碍物
      if (tankBlockCollide(e, blocks)) {
        e.x = origX; e.y = origY;
        const dirs: Direction[] = ["up", "down", "left", "right"];
        e.direction = dirs[Math.floor(Math.random() * dirs.length)];
      }
      // 与其他敌人碰撞
      for (const other of enemies) {
        if (other === e || !other.alive) continue;
        if (rectCollide(e.x - half, e.y - half, half * 2, half * 2, other.x - half, other.y - half, half * 2, half * 2)) {
          e.x = origX; e.y = origY;
          const dirs: Direction[] = ["up", "down", "left", "right"];
          e.direction = dirs[Math.floor(Math.random() * dirs.length)];
          break;
        }
      }
      // 与玩家碰撞
      if (player.alive && rectCollide(e.x - half, e.y - half, half * 2, half * 2, player.x - half, player.y - half, half * 2, half * 2)) {
        e.x = origX; e.y = origY;
      }

      // 射击
      if (e.shootCooldown > 0) e.shootCooldown--;
      if (e.shootCooldown <= 0 && Math.random() < 0.03) {
        bullets = [
          ...bullets,
          { x: e.x, y: e.y, direction: e.direction, speed: BULLET_SPEED, owner: "enemy" },
        ];
        e.shootCooldown = ENEMY_SHOOT_COOLDOWN;
      }
    }

    // --- 子弹移动 ---
    const newBullets: Bullet[] = [];
    for (const b of bullets) {
      let nx = b.x, ny = b.y;
      switch (b.direction) {
        case "up": ny -= b.speed; break;
        case "down": ny += b.speed; break;
        case "left": nx -= b.speed; break;
        case "right": nx += b.speed; break;
      }

      // 边界淘汰
      if (nx < 0 || nx > CANVAS_W || ny < 0 || ny > CANVAS_H) continue;

      // 障碍物碰撞
      let hitBlock = false;
      const newBlocks: Block[] = [];
      for (const blk of blocks) {
        if (
          nx >= blk.x && nx <= blk.x + blk.width &&
          ny >= blk.y && ny <= blk.y + blk.height
        ) {
          hitBlock = true;
          if (blk.hp > 0) {
            // 砖块被摧毁
            continue;
          }
          // 钢铁保留
        }
        newBlocks.push(blk);
      }
      blocks = newBlocks;

      if (hitBlock) continue;

      // 玩家子弹 vs 敌人
      if (b.owner === "player") {
        let hitEnemy = false;
        for (const e of enemies) {
          if (!e.alive) continue;
          if (Math.abs(nx - e.x) < CELL_SIZE / 2 && Math.abs(ny - e.y) < CELL_SIZE / 2) {
            e.alive = false;
            hitEnemy = true;
            scoreRef.current += 100;
            break;
          }
        }
        if (hitEnemy) continue;
      }

      // 敌人子弹 vs 玩家
      if (b.owner === "enemy" && player.alive) {
        if (Math.abs(nx - player.x) < CELL_SIZE / 2 && Math.abs(ny - player.y) < CELL_SIZE / 2) {
          player.alive = false;
          livesRef.current--;
          continue;
        }
      }

      newBullets.push({ ...b, x: nx, y: ny });
    }
    bullets = newBullets;

    // --- 清理死亡敌人 ---
    enemiesRef.current = enemies.filter(e => e.alive);

    // --- 玩家重生 ---
    if (!player.alive && livesRef.current > 0) {
      const cols = Math.floor(CANVAS_W / CELL_SIZE);
      const rows = ROWS;
      player.x = Math.floor(cols / 2) * CELL_SIZE + CELL_SIZE / 2;
      player.y = (rows - 2) * CELL_SIZE + CELL_SIZE / 2;
      player.alive = true;
      player.direction = "up";
      // 重生无敌时间简单处理：清除附近子弹
      bullets = bullets.filter(b => b.owner !== "enemy" || Math.abs(b.x - player.x) > 100 || Math.abs(b.y - player.y) > 100);
    }

    // --- 游戏结束 ---
    if (!player.alive && livesRef.current <= 0) {
      gameOverRef.current = true;
      setGameOver(true);
    }

    // --- 生成敌人 ---
    spawnTimerRef.current++;
    if (spawnTimerRef.current > 150 && enemiesRef.current.length < MAX_ENEMIES) {
      spawnTimerRef.current = 0;
      spawnEnemy();
    }

    // 同步到 refs 和 state
    bulletsRef.current = bullets;
    blocksRef.current = blocks;
    setScore(scoreRef.current);
    setLives(livesRef.current);

    // --- 渲染 ---
    ctx.fillStyle = "#1a1a2e";
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // 网格线
    ctx.strokeStyle = "rgba(255,255,255,0.04)";
    ctx.lineWidth = 0.5;
    for (let x = 0; x < CANVAS_W; x += CELL_SIZE) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, CANVAS_H); ctx.stroke();
    }
    for (let y = 0; y < CANVAS_H; y += CELL_SIZE) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(CANVAS_W, y); ctx.stroke();
    }

    renderGame(ctx, player, enemiesRef.current, bullets, blocks);

    animRef.current = requestAnimationFrame(gameLoop);
  }, [spawnEnemy]);

  // 渲染函数
  function renderGame(
    ctx: CanvasRenderingContext2D,
    player: Tank,
    enemies: Tank[],
    bullets: Bullet[],
    blocks: Block[],
  ) {
    // 障碍物
    for (const b of blocks) {
      if (b.hp < 0) {
        // 钢铁
        ctx.fillStyle = "#667";
        ctx.fillRect(b.x + 2, b.y + 2, b.width - 4, b.height - 4);
        ctx.strokeStyle = "#889";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(b.x + 2, b.y + 2, b.width - 4, b.height - 4);
      } else {
        // 砖块
        ctx.fillStyle = "#b85";
        ctx.fillRect(b.x + 1, b.y + 1, b.width - 2, b.height - 2);
        ctx.fillStyle = "#a74";
        ctx.fillRect(b.x + 1, b.y + 1, b.width - 2, 2);
        ctx.fillRect(b.x + 1, b.y + b.height / 2 - 1, b.width - 2, 2);
      }
    }

    // 敌人
    for (const e of enemies) {
      if (!e.alive) continue;
      drawTank(ctx, e.x, e.y, e.direction, e.color);
    }

    // 玩家
    if (player.alive) {
      drawTank(ctx, player.x, player.y, player.direction, player.color);
    }

    // 子弹
    for (const b of bullets) {
      ctx.fillStyle = b.owner === "player" ? "#ff0" : "#f66";
      ctx.beginPath();
      ctx.arc(b.x, b.y, 4, 0, Math.PI * 2);
      ctx.fill();
      // 发光效果
      ctx.fillStyle = b.owner === "player" ? "rgba(255,255,0,0.5)" : "rgba(255,100,100,0.5)";
      ctx.beginPath();
      ctx.arc(b.x, b.y, 7, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 绘制坦克
  function drawTank(ctx: CanvasRenderingContext2D, x: number, y: number, dir: Direction, color: string) {
    ctx.save();
    ctx.translate(x, y);
    switch (dir) {
      case "up": ctx.rotate(0); break;
      case "down": ctx.rotate(Math.PI); break;
      case "left": ctx.rotate(-Math.PI / 2); break;
      case "right": ctx.rotate(Math.PI / 2); break;
    }

    const s = CELL_SIZE / 2 - 2; // half size

    // 履带
    ctx.fillStyle = "#333";
    ctx.fillRect(-s, -s, s * 0.35, s * 2);
    ctx.fillRect(s * 0.65, -s, s * 0.35, s * 2);

    // 车身
    ctx.fillStyle = color;
    ctx.fillRect(-s * 0.55, -s * 0.75, s * 1.1, s * 1.5);

    // 炮塔
    ctx.fillStyle = shadeColor(color, -30);
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.45, 0, Math.PI * 2);
    ctx.fill();

    // 炮管
    ctx.fillStyle = "#555";
    ctx.fillRect(-3, -s * 1.05, 6, s * 0.55);

    ctx.restore();
  }

  function shadeColor(color: string, percent: number): string {
    const num = parseInt(color.replace("#", ""), 16);
    const amt = Math.round(2.55 * percent);
    const R = Math.max(0, Math.min(255, (num >> 16) + amt));
    const G = Math.max(0, Math.min(255, (num >> 8 & 0x00FF) + amt));
    const B = Math.max(0, Math.min(255, (num & 0x0000FF) + amt));
    return `rgb(${R},${G},${B})`;
  }

  // 键盘事件
  useEffect(() => {
    const handleDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      keysRef.current.add(key === " " ? " " : key);
      if (key === "r" && gameOverRef.current) {
        initGame();
      }
      if (
        ["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(key) ||
        ["w", "a", "s", "d"].includes(key)
      ) {
        e.preventDefault();
      }
    };
    const handleUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      keysRef.current.delete(key === " " ? " " : key);
    };

    window.addEventListener("keydown", handleDown);
    window.addEventListener("keyup", handleUp);
    return () => {
      window.removeEventListener("keydown", handleDown);
      window.removeEventListener("keyup", handleUp);
    };
  }, [initGame]);

  // 启动游戏
  useEffect(() => {
    if (!gameStarted) return;
    initGame();
    animRef.current = requestAnimationFrame(gameLoop);
    return () => cancelAnimationFrame(animRef.current);
  }, [gameStarted, initGame, gameLoop]);

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-gray-950 gap-4 p-4">
      <h1 className="text-3xl font-bold text-white tracking-wider">
        🎮 坦克大战
      </h1>
      <div className="flex items-center gap-8 text-white text-lg">
        <span>🏆 得分: <strong className="text-yellow-400">{score}</strong></span>
        <span>❤️ 生命: <strong className="text-red-400">{lives}</strong></span>
      </div>

      {!gameStarted ? (
        <div
          className="relative cursor-pointer rounded-xl overflow-hidden border-2 border-gray-600 hover:border-blue-400 transition-colors"
          onClick={() => setGameStarted(true)}
        >
          <canvas
            width={CANVAS_W}
            height={CANVAS_H}
            className="block opacity-40"
            ref={(el) => {
              if (el) {
                const ctx = el.getContext("2d");
                if (ctx) {
                  ctx.fillStyle = "#1a1a2e";
                  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
                  ctx.fillStyle = "#fff";
                  ctx.font = "bold 28px monospace";
                  ctx.textAlign = "center";
                  ctx.fillText("点击开始游戏", CANVAS_W / 2, CANVAS_H / 2);
                  ctx.font = "16px monospace";
                  ctx.fillText("WASD / 方向键 移动 · 空格 射击", CANVAS_W / 2, CANVAS_H / 2 + 40);
                }
              }
            }}
          />
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className="border-2 border-gray-600 rounded-xl shadow-2xl shadow-blue-900/30"
        />
      )}

      <div className="text-gray-400 text-sm flex gap-6">
        <span>🕹️ WASD / 方向键 移动</span>
        <span>🔫 空格键 射击</span>
        <span>🔄 R 重新开始</span>
      </div>
    </div>
  );
}

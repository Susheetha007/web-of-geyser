(() => {
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayDesc = document.getElementById("overlay-desc");
  const startBtn = document.getElementById("start-btn");
  const retryBtn = document.getElementById("retry-btn");

  const daylightFill = document.getElementById("daylight-fill");
  const daylightText = document.getElementById("daylight-text");
  const illuminationFill = document.getElementById("illumination-fill");
  const illuminationText = document.getElementById("illumination-text");
  const batteryAEl = document.getElementById("battery-a");
  const batteryBEl = document.getElementById("battery-b");
  const scoreText = document.getElementById("score-text");

  const W = canvas.width;
  const H = canvas.height;
  const DAY_DURATION = 75; // seconds for full dawn-to-dusk shift

  const keys = new Set();
  let animationId = null;
  let lastTime = 0;

  const state = {
    running: false,
    dayTime: 0,
    score: 0,
    illuminationAvg: 0,
    sunAngle: -Math.PI * 0.75,
    hintActive: true,
    player: {
      x: 480,
      y: 300,
      shape: "triangle",
      radius: 16,
      state: "idle",
      reset: { x: 480, y: 300, battery: 200, facing: 0, state: "idle" },
      vx: 0,
      vy: 0,
      speed: 195,
      dashSpeed: 410,
      battery: 200, // Dual battery: 0..200 (100 per cell)
      dashing: false,
      stunTimer: 0,
      facing: 0
    },
    mirrors: [],
    collectors: [],
    geysers: [],
    particles: []
  };

  function createLevel() {
    state.dayTime = 0;
    state.score = 0;
    state.illuminationAvg = 100;
    state.hintActive = true;
    state.player.x = state.player.reset.x;
    state.player.y = state.player.reset.y;
    state.player.battery = state.player.reset.battery;
    state.player.facing = state.player.reset.facing;
    state.player.state = state.player.reset.state;
    state.player.stunTimer = 0;

    // Heliostat sun-mirror mounts placed across the basin
    state.mirrors = [
      { id: 1, x: 200, y: 170, shape: "circle", radius: 18, angle: 0.4, targetId: 0, state: "idle", reset: { angle: 0.4, state: "idle" } },
      { id: 2, x: 760, y: 170, shape: "circle", radius: 18, angle: 2.6, targetId: 1, state: "idle", reset: { angle: 2.6, state: "idle" } },
      { id: 3, x: 210, y: 440, shape: "circle", radius: 18, angle: -0.5, targetId: 0, state: "idle", reset: { angle: -0.5, state: "idle" } },
      { id: 4, x: 750, y: 440, shape: "circle", radius: 18, angle: -2.5, targetId: 1, state: "idle", reset: { angle: -2.5, state: "idle" } }
    ];

    // Moving collectors patrolling along geothermal rails
    state.collectors = [
      {
        x: 340,
        y: 120,
        ax: 280,
        ay: 120,
        bx: 680,
        by: 120,
        shape: "circle",
        radius: 20,
        t: 0.2,
        dir: 1,
        speed: 0.14,
        charge: 100,
        lit: false,
        state: "idle",
        reset: { t: 0.2, dir: 1, charge: 100, state: "idle" }
      },
      {
        x: 480,
        y: 490,
        ax: 300,
        ay: 490,
        bx: 660,
        by: 490,
        shape: "circle",
        radius: 20,
        t: 0.7,
        dir: -1,
        speed: 0.16,
        charge: 100,
        lit: false,
        state: "idle",
        reset: { t: 0.7, dir: -1, charge: 100, state: "idle" }
      }
    ];

    // Calm geothermal vents (later eruption hazards kept inactive in starter stage)
    state.geysers = [
      { x: 350, y: 270, shape: "circle", radius: 32, cycle: 7.5, timer: 1.5, eruptDuration: 2.2, erupting: false, activeHazard: false, state: "idle", reset: { timer: 1.5, erupting: false, state: "idle" } },
      { x: 610, y: 270, shape: "circle", radius: 32, cycle: 8.5, timer: 4.8, eruptDuration: 2.2, erupting: false, activeHazard: false, state: "idle", reset: { timer: 4.8, erupting: false, state: "idle" } },
      { x: 480, y: 185, shape: "circle", radius: 28, cycle: 9.0, timer: 6.2, eruptDuration: 2.0, erupting: false, activeHazard: false, state: "idle", reset: { timer: 6.2, erupting: false, state: "idle" } },
      { x: 480, y: 375, shape: "circle", radius: 28, cycle: 9.5, timer: 3.0, eruptDuration: 2.0, erupting: false, activeHazard: false, state: "idle", reset: { timer: 3.0, erupting: false, state: "idle" } }
    ];

    state.particles = [];
  }

  function spawnSteam(x, y, color = "rgba(180, 235, 255, 0.7)") {
    state.particles.push({
      x: x + (Math.random() - 0.5) * 16,
      y: y + (Math.random() - 0.5) * 16,
      vx: (Math.random() - 0.5) * 40,
      vy: -25 - Math.random() * 45,
      life: 0.6 + Math.random() * 0.4,
      maxLife: 1.0,
      size: 4 + Math.random() * 6,
      color
    });
  }

  function applyMirrorAim(mirror) {
    if (!mirror || mirror.state === "completed") return false;
    const target = state.collectors[mirror.targetId];
    if (!target) return false;
    mirror.angle = Math.atan2(target.y - mirror.y, target.x - mirror.x);
    mirror.state = "completed";
    state.hintActive = false;
    state.score += 50;
    spawnSteam(mirror.x, mirror.y, "rgba(255, 224, 102, 0.85)");
    return true;
  }

  function calibrateNearestMirror(manualDelta = 0) {
    const p = state.player;
    let nearest = null;
    let bestDist = 72;
    for (const m of state.mirrors) {
      const d = Math.hypot(m.x - p.x, m.y - p.y);
      if (d < bestDist) {
        bestDist = d;
        nearest = m;
      }
    }
    if (!nearest) return;

    if (manualDelta !== 0) {
      nearest.angle += manualDelta;
      return;
    }

    applyMirrorAim(nearest);
  }

  function update(dt) {
    state.dayTime += dt;
    const progress = Math.min(1, state.dayTime / DAY_DURATION);
    // Sun sweeps from east (-135 deg) to west (-45 deg)
    state.sunAngle = -Math.PI * 0.85 + progress * Math.PI * 0.7;

    // Player movement & dual-battery dash
    const p = state.player;
    if (p.stunTimer > 0) {
      p.stunTimer = Math.max(0, p.stunTimer - dt);
    } else {
      let mx = 0;
      let my = 0;
      if (keys.has("KeyW") || keys.has("ArrowUp")) my -= 1;
      if (keys.has("KeyS") || keys.has("ArrowDown")) my += 1;
      if (keys.has("KeyA") || keys.has("ArrowLeft")) mx -= 1;
      if (keys.has("KeyD") || keys.has("ArrowRight")) mx += 1;

      const len = Math.hypot(mx, my);
      if (len > 0) {
        mx /= len;
        my /= len;
        p.facing = Math.atan2(my, mx);
      }

      const wantsDash = keys.has("ShiftLeft") || keys.has("ShiftRight") || keys.has("Space");
      p.dashing = wantsDash && len > 0 && p.battery > 2;

      if (p.dashing) {
        p.battery = Math.max(0, p.battery - 52 * dt);
        if (Math.random() < 0.5) spawnSteam(p.x, p.y, "rgba(86, 240, 140, 0.65)");
      } else {
        p.battery = Math.min(200, p.battery + 22 * dt);
      }

      const spd = p.dashing ? p.dashSpeed : p.speed;
      p.x = Math.max(28, Math.min(W - 28, p.x + mx * spd * dt));
      p.y = Math.max(28, Math.min(H - 28, p.y + my * spd * dt));
    }

    if (keys.has("KeyQ")) calibrateNearestMirror(-2.2 * dt);

    // Update geyser vents (inactive hazards in calm starter stage)
    for (const g of state.geysers) {
      if (!g.activeHazard) {
        g.erupting = false;
        continue;
      }
      g.timer = (g.timer + dt) % g.cycle;
      g.erupting = g.timer >= g.cycle - g.eruptDuration;
      if (g.erupting && Math.random() < 0.45) {
        spawnSteam(g.x, g.y, "rgba(77, 226, 255, 0.75)");
      }

      // Push player away if caught in an active eruption
      const dist = Math.hypot(p.x - g.x, p.y - g.y);
      if (g.erupting && dist < g.radius + p.radius) {
        const ang = Math.atan2(p.y - g.y, p.x - g.x);
        p.x = g.x + Math.cos(ang) * (g.radius + p.radius + 6);
        p.y = g.y + Math.sin(ang) * (g.radius + p.radius + 6);
        p.stunTimer = 0.28;
      }
    }

    // Update moving collectors
    for (const c of state.collectors) {
      c.t += c.dir * c.speed * dt;
      if (c.t >= 1) {
        c.t = 1;
        c.dir = -1;
      } else if (c.t <= 0) {
        c.t = 0;
        c.dir = 1;
      }
      c.x = c.ax + (c.bx - c.ax) * c.t;
      c.y = c.ay + (c.by - c.ay) * c.t;
      c.lit = false;
    }

    // Check reflected sunbeams from each mirror mount
    for (const m of state.mirrors) {
      const bx = Math.cos(m.angle);
      const by = Math.sin(m.angle);
      for (const c of state.collectors) {
        const dx = c.x - m.x;
        const dy = c.y - m.y;
        const proj = dx * bx + dy * by;
        if (proj > 0 && proj < 520) {
          const perp = Math.abs(dx * by - dy * bx);
          if (perp < c.radius + 8) {
            c.lit = true;
          }
        }
      }
    }

    // Update mirror mount selection state based on player proximity
    for (const m of state.mirrors) {
      const dist = Math.hypot(m.x - p.x, m.y - p.y);
      if (m.state !== "completed") {
        m.state = dist < 72 ? "selected" : "idle";
      }
    }

    let totalCharge = 0;
    for (const c of state.collectors) {
      if (c.lit) {
        c.charge = Math.min(100, c.charge + 18 * dt);
        state.score += 25 * dt;
        c.state = c.charge >= 100 ? "completed" : "selected";
      } else {
        c.charge = Math.max(0, c.charge - 12 * dt);
        c.state = "idle";
      }
      totalCharge += c.charge;
    }
    state.illuminationAvg = totalCharge / state.collectors.length;

    // Update particles
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const pt = state.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.life -= dt;
      if (pt.life <= 0) state.particles.splice(i, 1);
    }

    updateHUD(progress);

    // End conditions
    if (state.illuminationAvg <= 0) {
      endGame(false);
    } else if (progress >= 1) {
      endGame(true);
    }
  }

  function updateHUD(progress) {
    daylightFill.style.width = `${(progress * 100).toFixed(1)}%`;
    const hour = 6 + Math.floor(progress * 12);
    const min = Math.floor(((progress * 12) % 1) * 60);
    daylightText.textContent = `${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}`;

    illuminationFill.style.width = `${state.illuminationAvg.toFixed(0)}%`;
    illuminationText.textContent = `${Math.round(state.illuminationAvg)}%`;

    const cellA = Math.min(100, state.player.battery);
    const cellB = Math.max(0, state.player.battery - 100);
    batteryAEl.style.width = `${cellA}%`;
    batteryBEl.style.width = `${cellB}%`;

    scoreText.textContent = Math.floor(state.score).toString();
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);

    // Geothermal basin floor (low-contrast muted background)
    const grad = ctx.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, 560);
    grad.addColorStop(0, "#101e26");
    grad.addColorStop(1, "#070d12");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle basin contour rings
    ctx.strokeStyle = "rgba(77, 226, 255, 0.05)";
    ctx.lineWidth = 2;
    for (const r of [140, 250, 360]) {
      ctx.beginPath();
      ctx.ellipse(W / 2, H / 2, r * 1.35, r * 0.75, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Subtle basin grid
    ctx.strokeStyle = "rgba(77, 226, 255, 0.06)";
    ctx.lineWidth = 1;
    for (let x = 40; x < W; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 40; y < H; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // Collector rails
    for (const c of state.collectors) {
      ctx.strokeStyle = "#294657";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(c.ax, c.ay);
      ctx.lineTo(c.bx, c.by);
      ctx.stroke();
    }

    // Geysers (pressure cycle telegraph + eruption)
    for (const g of state.geysers) {
      const pressure = g.timer / g.cycle;
      ctx.beginPath();
      ctx.arc(g.x, g.y, g.radius, 0, Math.PI * 2);
      ctx.fillStyle = g.erupting ? "rgba(77, 226, 255, 0.35)" : "rgba(25, 48, 60, 0.8)";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = g.erupting ? "#4de2ff" : "#2f5b70";
      ctx.stroke();

      // Pressure ring
      ctx.beginPath();
      ctx.arc(g.x, g.y, g.radius * pressure, 0, Math.PI * 2);
      ctx.strokeStyle = g.erupting ? "#ff5c4d" : "rgba(255, 190, 59, 0.65)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Reflected sunbeams from mirror mounts
    for (const m of state.mirrors) {
      const ex = m.x + Math.cos(m.angle) * 520;
      const ey = m.y + Math.sin(m.angle) * 520;
      ctx.save();
      ctx.strokeStyle = "rgba(255, 230, 128, 0.28)";
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      ctx.strokeStyle = "rgba(255, 244, 179, 0.85)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.restore();
    }

    // Mirror mounts (distinct idle, selected, completed states)
    for (const m of state.mirrors) {
      ctx.save();
      ctx.translate(m.x, m.y);
      if (m.state === "selected") {
        ctx.beginPath();
        ctx.arc(0, 0, m.radius + 6, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(255, 255, 255, 0.7)";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.fillStyle = m.state === "completed" ? "#1d3d2f" : "#1c3340";
      ctx.strokeStyle =
        m.state === "completed" ? "#56f08c" : m.state === "selected" ? "#ffffff" : "#4de2ff";
      ctx.lineWidth = m.state === "selected" ? 3 : 2;
      ctx.beginPath();
      ctx.arc(0, 0, m.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.rotate(m.angle);
      ctx.fillStyle = m.state === "completed" ? "#ffe680" : "#cbd5e1";
      ctx.fillRect(-4, -14, 8, 28);
      ctx.restore();
    }

    // Moving collectors (distinct idle, selected, completed states)
    for (const c of state.collectors) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.fillStyle =
        c.state === "completed" ? "#ffe680" : c.state === "selected" ? "#ffbe3b" : "#355363";
      ctx.strokeStyle =
        c.state === "completed" ? "#56f08c" : c.state === "selected" ? "#fff3b0" : "#6f92a3";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, c.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Visible solar spot when reflected beam overlaps the collector
      if (c.lit) {
        ctx.beginPath();
        ctx.arc(0, 0, 10, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255, 255, 220, 0.9)";
        ctx.fill();
      }

      // Collector charge arc
      ctx.beginPath();
      ctx.arc(0, 0, 25, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * c.charge) / 100);
      ctx.strokeStyle = c.charge > 35 ? "#56f08c" : "#ff5c4d";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
    }

    // First-interaction hint (removed after first successful calibration)
    if (state.hintActive && state.mirrors.length > 0) {
      const m0 = state.mirrors[0];
      ctx.save();
      ctx.strokeStyle = "rgba(255, 230, 128, 0.85)";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(m0.x, m0.y, 28, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = "rgba(10, 18, 24, 0.9)";
      ctx.strokeStyle = "#ffe680";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(m0.x - 10, m0.y - 58, 230, 26, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#ffe680";
      ctx.font = "600 12px 'Segoe UI', sans-serif";
      ctx.fillText("Press E or Click mount to align beam", m0.x, m0.y - 41);
      ctx.restore();
    }

    // Steam & dash particles
    for (const pt of state.particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Player vent-stream heliostat rig
    const p = state.player;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.facing);
    ctx.fillStyle = p.stunTimer > 0 ? "#ff5c4d" : p.dashing ? "#56f08c" : "#ffbe3b";
    ctx.strokeStyle = "#e6f2f5";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(18, 0);
    ctx.lineTo(-13, -12);
    ctx.lineTo(-8, 0);
    ctx.lineTo(-13, 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function loop(timestamp) {
    if (!state.running) return;
    const dt = Math.min(0.05, (timestamp - lastTime) / 1000 || 0.016);
    lastTime = timestamp;
    update(dt);
    draw();
    animationId = requestAnimationFrame(loop);
  }

  function startGame() {
    createLevel();
    state.running = true;
    overlay.classList.add("hidden");
    lastTime = performance.now();
    if (animationId) cancelAnimationFrame(animationId);
    animationId = requestAnimationFrame(loop);
  }

  function endGame(won) {
    state.running = false;
    if (animationId) cancelAnimationFrame(animationId);
    updateHUD(Math.min(1, state.dayTime / DAY_DURATION));
    overlayTitle.textContent = won ? "SHIFT COMPLETE" : "COLLECTORS DARK";
    overlayDesc.textContent = won
      ? `Success: You kept the geothermal collectors illuminated all day! Final Score: ${Math.floor(state.score)}`
      : `Failed: Collector illumination dropped to 0% before dusk. Final Score: ${Math.floor(state.score)}`;
    startBtn.textContent = "PLAY AGAIN";
    overlay.classList.remove("hidden");
  }

  function clearHeldInputs() {
    keys.clear();
  }

  window.addEventListener("blur", clearHeldInputs);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearHeldInputs();
  });

  window.addEventListener("keydown", (e) => {
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === "KeyE" && state.running) {
      calibrateNearestMirror(0);
    } else if (e.code === "KeyR") {
      startGame();
    }
  });

  window.addEventListener("keyup", (e) => {
    keys.delete(e.code);
  });

  function getCanvasPointer(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H
    };
  }

  canvas.addEventListener("click", (e) => {
    if (!state.running) return;
    const pt = getCanvasPointer(e);
    let nearest = null;
    let bestDist = 90;
    for (const m of state.mirrors) {
      const d = Math.hypot(m.x - pt.x, m.y - pt.y);
      if (d < bestDist) {
        bestDist = d;
        nearest = m;
      }
    }
    if (nearest) {
      applyMirrorAim(nearest);
    } else {
      calibrateNearestMirror(0);
    }
  });

  startBtn.addEventListener("click", startGame);
  retryBtn.addEventListener("click", startGame);

  // Initial render behind the start overlay
  createLevel();
  draw();
})();

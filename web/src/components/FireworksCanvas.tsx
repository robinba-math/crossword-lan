import React, { useEffect, useRef } from "react";

interface FireworksCanvasProps {
  active: boolean;
  durationMs?: number;
}

interface Spark {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  alpha: number;
  decay: number;
  color: string;
  size: number;
  twinkle: boolean;
}

interface Rocket {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  targetY: number;
  color: string;
}

const PALETTE = [
  "#fbbf24",
  "#f59e0b",
  "#fb7185",
  "#38bdf8",
  "#a78bfa",
  "#34d399",
  "#fef08a",
  "#ffffff",
];

function pickColor(): string {
  return PALETTE[Math.floor(Math.random() * PALETTE.length)]!;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export const FireworksCanvas: React.FC<FireworksCanvasProps> = ({
  active,
  durationMs = 6500,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const reduced = prefersReducedMotion();

  useEffect(() => {
    if (!active || reduced) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener("resize", resize);

    const sparks: Spark[] = [];
    const rockets: Rocket[] = [];

    const spawnBurst = (cx: number, cy: number, baseColor?: string) => {
      const count = 38 + Math.floor(Math.random() * 17); // 38–54 sparks
      const isRing = Math.random() < 0.35;
      const primary = baseColor ?? pickColor();
      const secondary = Math.random() < 0.55 ? pickColor() : primary;
      const ringSpeed = 3.6 + Math.random() * 2.0;

      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.16;
        const speed = isRing
          ? ringSpeed * (0.9 + Math.random() * 0.2)
          : 1.4 + Math.random() * 4.4;
        sparks.push({
          x: cx,
          y: cy,
          prevX: cx,
          prevY: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          alpha: 1,
          decay: 0.011 + Math.random() * 0.01,
          color: i % 3 === 0 ? secondary : primary,
          size: 1.8 + Math.random() * 1.4,
          twinkle: Math.random() < 0.35,
        });
      }
    };

    const pickFramePoint = (zone?: "left" | "center" | "right") => {
      const chosen =
        zone ?? (["left", "center", "right"] as const)[Math.floor(Math.random() * 3)]!;
      let xFrac: number;
      let yFrac: number;
      if (chosen === "left") {
        xFrac = 0.12 + Math.random() * 0.2;
        yFrac = 0.16 + Math.random() * 0.28;
      } else if (chosen === "right") {
        xFrac = 0.68 + Math.random() * 0.2;
        yFrac = 0.16 + Math.random() * 0.28;
      } else {
        xFrac = 0.28 + Math.random() * 0.44;
        yFrac = 0.14 + Math.random() * 0.16;
      }
      return { x: width * xFrac, y: height * yFrac };
    };

    const launchRocket = (zone?: "left" | "center" | "right") => {
      const target = pickFramePoint(zone);
      const startX = target.x + (Math.random() - 0.5) * 80;
      const startY = height * (0.88 + Math.random() * 0.12);
      const flightFrames = 26 + Math.floor(Math.random() * 12);
      rockets.push({
        x: startX,
        y: startY,
        prevX: startX,
        prevY: startY,
        vx: (target.x - startX) / flightFrames,
        vy: (target.y - startY) / flightFrames,
        targetY: target.y,
        color: pickColor(),
      });
    };

    const startTime = performance.now();
    // Opening salvo: immediate bursts at 0ms, 220ms, 480ms
    const openingTimers: number[] = [];
    const p0 = pickFramePoint("left");
    spawnBurst(p0.x, p0.y, "#fbbf24");
    openingTimers.push(
      window.setTimeout(() => {
        const p1 = pickFramePoint("right");
        spawnBurst(p1.x, p1.y, "#fb7185");
      }, 220)
    );
    openingTimers.push(
      window.setTimeout(() => {
        const p2 = pickFramePoint("center");
        spawnBurst(p2.x, p2.y, "#38bdf8");
      }, 480)
    );

    let nextLaunchAt = startTime + 620;
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      ctx.clearRect(0, 0, width, height);

      if (elapsed <= durationMs && now >= nextLaunchAt) {
        launchRocket();
        if (Math.random() < 0.35) {
          const p = pickFramePoint();
          spawnBurst(p.x, p.y);
        }
        nextLaunchAt = now + 520 + Math.random() * 300;
      }

      // Update & draw rockets
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i]!;
        r.prevX = r.x;
        r.prevY = r.y;
        r.x += r.vx;
        r.y += r.vy;

        ctx.save();
        ctx.strokeStyle = r.color;
        ctx.lineWidth = 2.2;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(r.prevX, r.prevY);
        ctx.lineTo(r.x, r.y);
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(r.x, r.y, 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        if (r.y <= r.targetY) {
          spawnBurst(r.x, r.y, r.color);
          rockets.splice(i, 1);
        }
      }

      // Update & draw sparks
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i]!;
        s.prevX = s.x;
        s.prevY = s.y;
        s.vx *= 0.965;
        s.vy = s.vy * 0.965 + 0.065;
        s.x += s.vx;
        s.y += s.vy;
        s.alpha -= s.decay;

        if (s.alpha <= 0.02) {
          sparks.splice(i, 1);
          continue;
        }

        const flicker = s.twinkle && Math.random() < 0.25 ? 0.45 : 1;
        const alpha = Math.max(0, Math.min(1, s.alpha * flicker));

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.size;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(s.prevX, s.prevY);
        ctx.lineTo(s.x, s.y);
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size * 0.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (elapsed <= durationMs || rockets.length > 0 || sparks.length > 0) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      for (const id of openingTimers) window.clearTimeout(id);
    };
  }, [active, durationMs, reduced]);

  if (!active || reduced) return null;

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 z-[60] pointer-events-none"
      aria-hidden="true"
    />
  );
};

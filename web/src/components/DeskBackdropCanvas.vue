<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = withDefaults(defineProps<{
  animate?: boolean
}>(), {
  animate: true,
})

interface DiagonalMistStreak {
  x: number
  y: number
  len: number
  speed: number
  width: number
  alpha: number
  tone: 'gold' | 'silver' | 'jade'
}

interface DriftingPetal {
  x: number
  y: number
  size: number
  vx: number
  vy: number
  angle: number
  vAngle: number
  swayPhase: number
  kind: 'osmanthus' | 'leaf'
  alpha: number
}

interface FlyingCrane {
  x: number
  y: number
  scale: number
  speed: number
  flapPhase: number
  flapSpeed: number
  glideY: number
  alpha: number
}

interface InkRipple {
  x: number
  y: number
  r: number
  maxR: number
  born: number
  life: number
  tone: 'ink' | 'gold'
}

const canvasRef = ref<HTMLCanvasElement | null>(null)
const scrollReady = ref(false)

let rafId = 0
let disposed = false

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

/**
 * 单次全幅 destination-in 羽化遮罩：
 * 仅对左边缘 [0, overlap] 平滑由透明过渡到完全不透明，其余 [overlap, panelW] 100% 完整保留。
 * （必须一次 fillRect 完成，不能分两次 fillRect，否则第二次会擦掉第一次！）
 */
function createFeatheredPanel(
  img: HTMLImageElement,
  panelW: number,
  panelH: number,
  overlap: number,
  flipX: boolean,
): HTMLCanvasElement {
  const off = document.createElement('canvas')
  off.width = panelW
  off.height = panelH
  const octx = off.getContext('2d')!
  octx.imageSmoothingEnabled = true
  octx.imageSmoothingQuality = 'high'

  octx.save()
  if (flipX) {
    octx.translate(panelW, 0)
    octx.scale(-1, 1)
  }
  octx.drawImage(img, 0, 0, panelW, panelH)
  octx.restore()

  const r = Math.min(0.45, overlap / Math.max(1, panelW))
  const mask = octx.createLinearGradient(0, 0, panelW, 0)
  mask.addColorStop(0, 'rgba(0,0,0,0)')
  mask.addColorStop(r * 0.25, 'rgba(0,0,0,0.18)')
  mask.addColorStop(r * 0.55, 'rgba(0,0,0,0.62)')
  mask.addColorStop(r * 0.85, 'rgba(0,0,0,0.94)')
  mask.addColorStop(r, 'rgba(0,0,0,1)')
  mask.addColorStop(1, 'rgba(0,0,0,1)')

  octx.globalCompositeOperation = 'destination-in'
  octx.fillStyle = mask
  octx.fillRect(0, 0, panelW, panelH)
  octx.globalCompositeOperation = 'source-over'
  return off
}

/**
 * 将三幅真实宋韵青绿山水画无缝连成一整幅超长画卷：
 * 卷一(飞泉瀑布·古松云崖) → 卷二(绝壁亭台·孤帆远影) → 卷三(青绿远山·淡墨桂枝) → 卷四(烟波归舟) → 无缝循环
 */
function buildSeamlessScroll(
  images: HTMLImageElement[],
  pixelH: number,
): { canvas: HTMLCanvasElement; loopW: number; height: number } | null {
  if (!images.length) return null
  const p1 = images[0]
  const p2 = images[1] ?? images[0]
  const p3 = images[2] ?? p2

  // 控制单幅高度在 1080px 内，保证 4 卷拼接总宽 (~6500px) 既锐利清晰又远低于浏览器纹理上限
  const bufH = Math.max(540, Math.min(Math.round(pixelH), 1080))
  const aspect = Math.max(1.4, p1.naturalWidth / Math.max(1, p1.naturalHeight))
  const panelW = Math.round(bufH * aspect)
  const overlap = Math.round(panelW * 0.18)
  const stride = panelW - overlap

  const chapters: Array<{ img: HTMLImageElement; flip: boolean }> = [
    { img: p3, flip: false }, // 飞泉瀑布 · 古松云崖
    { img: p2, flip: false }, // 绝壁亭台 · 孤帆远影
    { img: p1, flip: false }, // 青绿远山 · 淡墨桂枝
    { img: p2, flip: true },  // 烟波归舟 · 远亭回望
  ]
  const loopW = chapters.length * stride

  const scrollCanvas = document.createElement('canvas')
  scrollCanvas.width = loopW
  scrollCanvas.height = bufH
  const sctx = scrollCanvas.getContext('2d')
  if (!sctx) return null
  sctx.imageSmoothingEnabled = true
  sctx.imageSmoothingQuality = 'high'

  sctx.fillStyle = '#f4efe2'
  sctx.fillRect(0, 0, loopW, bufH)

  // 先将末卷右侧尾部 [stride, panelW] 铺到 [0, overlap]，确保 x=0 与 x=loopW 像素无缝咬合
  const lastChapter = chapters[chapters.length - 1]
  const lastRaw = document.createElement('canvas')
  lastRaw.width = panelW
  lastRaw.height = bufH
  const lctx = lastRaw.getContext('2d')!
  lctx.imageSmoothingQuality = 'high'
  if (lastChapter.flip) {
    lctx.translate(panelW, 0)
    lctx.scale(-1, 1)
  }
  lctx.drawImage(lastChapter.img, 0, 0, panelW, bufH)
  sctx.drawImage(lastRaw, stride, 0, overlap, bufH, 0, 0, overlap, bufH)

  // 逐卷叠加单次羽化的完整画卷
  chapters.forEach((chapter, idx) => {
    const feathered = createFeatheredPanel(chapter.img, panelW, bufH, overlap, chapter.flip)
    const x = idx * stride
    const drawW = Math.min(panelW, loopW - x)
    sctx.drawImage(feathered, 0, 0, drawW, bufH, x, 0, drawW, bufH)
  })

  return { canvas: scrollCanvas, loopW, height: bufH }
}

onMounted(() => {
  const canvas = canvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  let animateEnabled = props.animate
  let width = window.innerWidth
  let height = window.innerHeight
  let dpr = Math.min(window.devicePixelRatio || 1, 2)

  let loadedImages: HTMLImageElement[] = []
  let scrollBuf: { canvas: HTMLCanvasElement; loopW: number; height: number } | null = null
  let scrollX = 0
  let lastTickAt = performance.now()

  const windStreaks: DiagonalMistStreak[] = []
  const petals: DriftingPetal[] = []
  const cranes: FlyingCrane[] = []
  const ripples: InkRipple[] = []

  let lastRippleAt = 0
  let lastRippleX = -999
  let lastRippleY = -999
  let targetParallaxY = 0
  let currentParallaxY = 0

  function seedScene() {
    // 右上 → 左下 斜向轻盈水汽银丝（模拟山岚瀑风，绝不画生硬几何色块）
    windStreaks.length = 0
    const streakCount = width < 760 ? 18 : 34
    for (let i = 0; i < streakCount; i += 1) {
      windStreaks.push(createWindStreak(true))
    }

    // 右上 → 左下 飘落的桂花与青绿柳叶
    petals.length = 0
    const petalCount = width < 760 ? 7 : 13
    for (let i = 0; i < petalCount; i += 1) {
      petals.push(createPetal(true))
    }

    // 晴空斜掠飞鹤
    cranes.length = 0
    const craneCount = width < 760 ? 2 : 4
    for (let i = 0; i < craneCount; i += 1) {
      cranes.push({
        x: width * (0.56 + i * 0.09),
        y: height * (0.14 + i * 0.032),
        scale: 0.76 + (craneCount - i) * 0.11,
        speed: 0.36 + (craneCount - i) * 0.05,
        flapPhase: i * 1.35,
        flapSpeed: 0.0054 + i * 0.0003,
        glideY: i * 1.1,
        alpha: 0.28 + (craneCount - i) * 0.06,
      })
    }
  }

  function createWindStreak(randomEverywhere = false): DiagonalMistStreak {
    const tone: DiagonalMistStreak['tone'] =
      Math.random() > 0.65 ? 'gold' : Math.random() > 0.45 ? 'silver' : 'jade'
    return {
      x: randomEverywhere ? Math.random() * width : width * (0.55 + Math.random() * 0.6),
      y: randomEverywhere ? Math.random() * height : -20 - Math.random() * 140,
      len: 70 + Math.random() * 130,
      speed: 75 + Math.random() * 95,
      width: tone === 'silver' ? 1.2 + Math.random() * 1.2 : 0.9 + Math.random() * 0.9,
      alpha: tone === 'gold' ? 0.16 + Math.random() * 0.16 : 0.14 + Math.random() * 0.18,
      tone,
    }
  }

  function createPetal(randomEverywhere = false): DriftingPetal {
    const isLeaf = Math.random() > 0.56
    return {
      x: randomEverywhere ? Math.random() * width : width * (0.62 + Math.random() * 0.48),
      y: randomEverywhere ? Math.random() * height : -16 - Math.random() * 80,
      size: isLeaf ? 6 + Math.random() * 4 : 3.2 + Math.random() * 2.2,
      vx: -(0.62 + Math.random() * 0.58),
      vy: 0.36 + Math.random() * 0.42,
      angle: Math.random() * Math.PI * 2,
      vAngle: (Math.random() - 0.5) * 0.02,
      swayPhase: Math.random() * Math.PI * 2,
      kind: isLeaf ? 'leaf' : 'osmanthus',
      alpha: isLeaf ? 0.38 + Math.random() * 0.26 : 0.48 + Math.random() * 0.3,
    }
  }

  function rebuildScrollBuffer() {
    if (!loadedImages.length) return
    scrollBuf = buildSeamlessScroll(loadedImages, Math.round(height * dpr))
    scrollReady.value = Boolean(scrollBuf)
  }

  function resize() {
    if (!canvas || !ctx) return
    dpr = Math.min(window.devicePixelRatio || 1, 2)
    width = Math.max(1, window.innerWidth)
    height = Math.max(1, window.innerHeight)
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    rebuildScrollBuffer()
    seedScene()
    drawFrame(performance.now(), 0)
  }

  function spawnRipple(x: number, y: number, strong = false) {
    if (!animateEnabled) return
    ripples.push({
      x,
      y,
      r: strong ? 10 : 7,
      maxR: strong ? 148 : 84 + Math.random() * 34,
      born: performance.now(),
      life: strong ? 1650 : 1280,
      tone: strong ? 'gold' : Math.random() > 0.42 ? 'ink' : 'gold',
    })
    if (ripples.length > 16) ripples.shift()
  }

  function onPointerMove(e: PointerEvent) {
    if (!animateEnabled || document.hidden) return
    const ny = (e.clientY / Math.max(1, height) - 0.5) * 2
    targetParallaxY = -ny * 6

    const now = performance.now()
    const dist = Math.hypot(e.clientX - lastRippleX, e.clientY - lastRippleY)
    if (now - lastRippleAt > 210 && dist > 58) {
      lastRippleAt = now
      lastRippleX = e.clientX
      lastRippleY = e.clientY
      spawnRipple(e.clientX, e.clientY, false)
    }
  }

  function onPointerDown(e: PointerEvent) {
    if (!animateEnabled || document.hidden) return
    const target = e.target as HTMLElement | null
    if (target && target.closest('button, a, input, textarea, select, .guide-pet')) return
    spawnRipple(e.clientX, e.clientY, true)
  }

  /**
   * 1. 完整无损的真实三卷青绿山水长卷：
   *    自右向左徐徐展开（山峰、飞瀑、古松、亭台、孤帆全幅高清连通）
   */
  function drawUnfurlingScroll(dtSec: number) {
    if (!ctx) return
    ctx.fillStyle = '#f4efe2'
    ctx.fillRect(0, 0, width, height)

    if (!scrollBuf) return
    const drawH = height + 16
    const drawLoopW = (scrollBuf.loopW / scrollBuf.height) * drawH

    if (animateEnabled) {
      const speedPxPerSec = width < 760 ? 20 : 30
      scrollX = (scrollX + speedPxPerSec * dtSec) % drawLoopW
      currentParallaxY += (targetParallaxY - currentParallaxY) * 0.05
    }

    const offsetY = Math.round(-8 + currentParallaxY)
    let x = -scrollX
    while (x < width) {
      ctx.drawImage(scrollBuf.canvas, 0, 0, scrollBuf.loopW, scrollBuf.height, x, offsetY, drawLoopW, drawH)
      x += drawLoopW
    }
  }

  /**
   * 2. 右上 → 左下 诗意斜风银丝与细瀑流光（轻盈如宣纸水气，保留画卷原貌）
   */
  function drawDiagonalWindStreaks(dtSec: number) {
    if (!ctx) return
    // 斜向单位向量（右上 → 左下，约 32° 俯角）
    const dx = -0.848
    const dy = 0.53

    ctx.save()
    ctx.lineCap = 'round'
    for (let i = 0; i < windStreaks.length; i += 1) {
      const s = windStreaks[i]
      if (animateEnabled) {
        s.x += dx * s.speed * dtSec
        s.y += dy * s.speed * dtSec
        if (s.x < -s.len - 40 || s.y > height + s.len + 40) {
          windStreaks[i] = createWindStreak(false)
          continue
        }
      }

      const x2 = s.x + dx * s.len
      const y2 = s.y + dy * s.len
      const grad = ctx.createLinearGradient(s.x, s.y, x2, y2)
      if (s.tone === 'gold') {
        grad.addColorStop(0, 'rgba(218, 174, 78, 0)')
        grad.addColorStop(0.5, `rgba(218, 174, 78, ${s.alpha.toFixed(3)})`)
        grad.addColorStop(1, 'rgba(218, 174, 78, 0)')
      } else if (s.tone === 'silver') {
        grad.addColorStop(0, 'rgba(255, 254, 249, 0)')
        grad.addColorStop(0.5, `rgba(255, 254, 249, ${(s.alpha * 1.6).toFixed(3)})`)
        grad.addColorStop(1, 'rgba(255, 254, 249, 0)')
      } else {
        grad.addColorStop(0, 'rgba(72, 134, 124, 0)')
        grad.addColorStop(0.5, `rgba(72, 134, 124, ${(s.alpha * 0.85).toFixed(3)})`)
        grad.addColorStop(1, 'rgba(72, 134, 124, 0)')
      }

      ctx.strokeStyle = grad
      ctx.lineWidth = s.width
      ctx.beginPath()
      ctx.moveTo(s.x, s.y)
      ctx.lineTo(x2, y2)
      ctx.stroke()
    }
    ctx.restore()
  }

  /** 3. 晴空写意飞鹤 */
  function drawCranes(now: number, dtSec: number) {
    if (!ctx) return
    for (const c of cranes) {
      if (animateEnabled) {
        c.x -= c.speed * 60 * dtSec
        c.y += c.speed * 5.5 * dtSec
        if (c.x < -80 || c.y > height * 0.52) {
          c.x = width + 50 + Math.random() * 120
          c.y = height * (0.1 + Math.random() * 0.18)
        }
      }

      const flap = animateEnabled ? Math.sin(now * c.flapSpeed + c.flapPhase) : 0.2
      const yOff = animateEnabled ? Math.sin(now * 0.001 + c.glideY) * 4.5 : 0
      const s = 13 * c.scale

      ctx.save()
      ctx.translate(c.x, c.y + yOff)
      ctx.globalAlpha = c.alpha
      ctx.strokeStyle = '#173f43'
      ctx.lineWidth = 1.5 * c.scale
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'

      const wingLift = flap * s * 0.55
      ctx.beginPath()
      ctx.moveTo(-s * 0.18, 0)
      ctx.quadraticCurveTo(-s * 0.55, -s * 0.42 - wingLift, -s * 1.12, -wingLift * 0.68)
      ctx.moveTo(s * 0.14, 0)
      ctx.quadraticCurveTo(s * 0.62, -s * 0.36 - wingLift * 0.85, s * 1.08, -wingLift * 0.42)
      ctx.stroke()

      ctx.beginPath()
      ctx.moveTo(-s * 0.2, 0.5)
      ctx.lineTo(-s * 0.64, -s * 0.06)
      ctx.stroke()
      ctx.restore()
    }
  }

  /** 4. 右上 → 左下 飘落桂花与柳叶 */
  function drawPetals(now: number) {
    if (!ctx) return
    for (let i = 0; i < petals.length; i += 1) {
      const p = petals[i]
      if (animateEnabled) {
        p.x += p.vx + Math.sin(now * 0.0011 + p.swayPhase) * 0.26
        p.y += p.vy + Math.cos(now * 0.0009 + p.swayPhase) * 0.16
        p.angle += p.vAngle
        if (p.y > height + 24 || p.x < -30) {
          petals[i] = createPetal(false)
          continue
        }
      }

      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.angle)
      ctx.globalAlpha = p.alpha

      if (p.kind === 'leaf') {
        const s = p.size
        ctx.fillStyle = '#3f766a'
        ctx.beginPath()
        ctx.moveTo(-s, 0)
        ctx.quadraticCurveTo(0, -s * 0.42, s, 0)
        ctx.quadraticCurveTo(0, s * 0.42, -s, 0)
        ctx.fill()
      } else {
        const s = p.size
        ctx.fillStyle = '#d4a13f'
        for (let k = 0; k < 4; k += 1) {
          ctx.rotate(Math.PI / 2)
          ctx.beginPath()
          ctx.ellipse(s * 0.48, 0, s * 0.46, s * 0.28, 0, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      ctx.restore()
    }
  }

  function drawRipples(now: number) {
    if (!ctx) return
    for (let i = ripples.length - 1; i >= 0; i -= 1) {
      const rp = ripples[i]
      const t = (now - rp.born) / rp.life
      if (t >= 1) {
        ripples.splice(i, 1)
        continue
      }
      const ease = 1 - Math.pow(1 - t, 3)
      const radius = rp.r + (rp.maxR - rp.r) * ease
      const fade = Math.sin(Math.PI * (1 - t)) * (1 - t)
      ctx.save()
      ctx.strokeStyle =
        rp.tone === 'gold'
          ? `rgba(212, 164, 69, ${(fade * 0.34).toFixed(3)})`
          : `rgba(23, 63, 67, ${(fade * 0.2).toFixed(3)})`
      ctx.lineWidth = 1.35
      ctx.beginPath()
      ctx.arc(rp.x, rp.y, radius, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }
  }

  function drawFrame(now: number, dtSec: number) {
    if (!ctx) return
    drawUnfurlingScroll(dtSec)
    drawDiagonalWindStreaks(dtSec)
    drawCranes(now, dtSec)
    drawPetals(now)
    drawRipples(now)
  }

  function startLoop() {
    if (rafId || disposed || !animateEnabled) return
    lastTickAt = performance.now()
    rafId = window.requestAnimationFrame(tick)
  }

  function stopLoop() {
    if (rafId) {
      window.cancelAnimationFrame(rafId)
      rafId = 0
    }
  }

  function tick(now: number) {
    if (disposed || !animateEnabled) {
      rafId = 0
      return
    }
    const dtSec = Math.min(0.08, Math.max(0, (now - lastTickAt) / 1000))
    lastTickAt = now
    if (!document.hidden) drawFrame(now, dtSec)
    rafId = window.requestAnimationFrame(tick)
  }

  const stopWatchAnimate = watch(
    () => props.animate,
    (next) => {
      animateEnabled = next
      if (next) {
        startLoop()
      } else {
        stopLoop()
        ripples.length = 0
        drawFrame(performance.now(), 0)
      }
    },
  )

  resize()
  window.addEventListener('resize', resize)
  window.addEventListener('pointermove', onPointerMove, { passive: true })
  window.addEventListener('pointerdown', onPointerDown, { passive: true })

  void Promise.allSettled([
    loadImage('/desk-backdrop.jpg'),
    loadImage('/desk-scroll-2.jpg'),
    loadImage('/desk-scroll-3.jpg'),
  ]).then((results) => {
    if (disposed) return
    loadedImages = results
      .filter((r): r is PromiseFulfilledResult<HTMLImageElement> => r.status === 'fulfilled')
      .map((r) => r.value)
    if (loadedImages.length) {
      rebuildScrollBuffer()
      drawFrame(performance.now(), 0)
    }
  })

  if (animateEnabled) {
    startLoop()
  }

  onBeforeUnmount(() => {
    disposed = true
    stopWatchAnimate()
    stopLoop()
    window.removeEventListener('resize', resize)
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerdown', onPointerDown)
  })
})
</script>

<template>
  <div class="qilu-backdrop" aria-hidden="true">
    <div v-if="!scrollReady" class="qilu-backdrop-fallback"></div>
    <canvas ref="canvasRef" class="qilu-backdrop-canvas"></canvas>
  </div>
</template>

<style scoped>
.qilu-backdrop {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  z-index: 0;
  pointer-events: none;
  overflow: hidden;
  background: #f4efe2;
}

.qilu-backdrop-fallback {
  position: absolute;
  inset: 0;
  background: #f4efe2 url('/desk-scroll-3.jpg') center bottom / cover no-repeat;
}

.qilu-backdrop-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}
</style>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as THREE from 'three'

const props = defineProps<{
  pulseTick?: number
  pointerX?: number
  pointerY?: number
}>()

const hostRef = ref<HTMLDivElement | null>(null)
const webglFallback = ref(false)
const isDragging = ref(false)

let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let frameId = 0
let resizeObserver: ResizeObserver | null = null
let pulseEnergy = 0

// Interactive rotation state (drag + gentle cursor tilt)
let dragRotY = 0
let dragRotX = 0
let velY = 0
let velX = 0
let dragStartX = 0
let dragStartY = 0

watch(() => props.pulseTick, () => {
  pulseEnergy = Math.min(1.4, pulseEnergy + 0.85)
})

function onPointerDown(e: PointerEvent) {
  isDragging.value = true
  dragStartX = e.clientX
  dragStartY = e.clientY
  velX = 0
  velY = 0
  ;(e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId)
}

function onPointerMove(e: PointerEvent) {
  if (!isDragging.value) return
  const dx = e.clientX - dragStartX
  const dy = e.clientY - dragStartY
  dragStartX = e.clientX
  dragStartY = e.clientY
  dragRotY += dx * 0.011
  dragRotX = Math.max(-0.55, Math.min(0.55, dragRotX + dy * 0.008))
  velY = dx * 0.0022
  velX = dy * 0.0014
}

function onPointerUp() {
  isDragging.value = false
}

onMounted(() => {
  const host = hostRef.value
  if (!host) return

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.12
    host.appendChild(renderer.domElement)
  } catch {
    webglFallback.value = true
    return
  }

  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(34, 1, 0.1, 40)
  camera.position.set(0, 0.05, 6.2)

  // Lighting tuned for warm parchment-gold relief & deep Qilu teal enamel
  const ambient = new THREE.AmbientLight(0xfff9ea, 1.35)
  scene.add(ambient)

  const keyLight = new THREE.DirectionalLight(0xfff5da, 2.25)
  keyLight.position.set(2.6, 3.4, 4.8)
  scene.add(keyLight)

  const rimLight = new THREE.DirectionalLight(0x88c7ba, 1.3)
  rimLight.position.set(-3.4, -1.8, 2.8)
  scene.add(rimLight)

  const accentLight = new THREE.PointLight(0xf6cf78, 1.4, 12)
  accentLight.position.set(1.8, 1.6, 3.2)
  scene.add(accentLight)

  const root = new THREE.Group()
  scene.add(root)

  const medalGroup = new THREE.Group()
  root.add(medalGroup)

  const loader = new THREE.TextureLoader()
  const colorTex = loader.load('/login/sdnu-emblem.png')
  colorTex.colorSpace = THREE.SRGBColorSpace
  colorTex.anisotropy = 8

  const bumpTex = loader.load('/login/sdnu-emblem-bump.png')
  bumpTex.anisotropy = 8

  // 1) Sculpted antique-gold coin edge (cylinder rotated so circular faces align with XY plane)
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd9b563,
    metalness: 0.72,
    roughness: 0.28,
  })
  const coinBody = new THREE.Mesh(new THREE.CylinderGeometry(1.48, 1.48, 0.16, 96, 1, true), goldMat)
  coinBody.rotation.x = Math.PI / 2
  medalGroup.add(coinBody)

  // 2) Beveled metallic gold rim rings on front & back
  const rimGeo = new THREE.TorusGeometry(1.47, 0.068, 24, 96)
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xe8c776,
    metalness: 0.78,
    roughness: 0.24,
  })
  const frontRim = new THREE.Mesh(rimGeo, rimMat)
  frontRim.position.z = 0.066
  medalGroup.add(frontRim)

  const backRim = new THREE.Mesh(rimGeo, rimMat)
  backRim.position.z = -0.066
  medalGroup.add(backRim)

  // Subtle decorative milled notches around the outer edge
  const notchMat = new THREE.MeshStandardMaterial({
    color: 0xb7903f,
    metalness: 0.65,
    roughness: 0.35,
  })
  const notchGeo = new THREE.BoxGeometry(0.025, 0.05, 0.145)
  const notchCount = 48
  for (let i = 0; i < notchCount; i++) {
    const a = (i / notchCount) * Math.PI * 2
    const notch = new THREE.Mesh(notchGeo, notchMat)
    notch.position.set(Math.cos(a) * 1.485, Math.sin(a) * 1.485, 0)
    notch.rotation.z = a + Math.PI / 2
    medalGroup.add(notch)
  }

  // 3) Front & back authentic SDNU emblem faces with tactile 3D relief bump
  const faceMat = new THREE.MeshStandardMaterial({
    map: colorTex,
    bumpMap: bumpTex,
    bumpScale: 0.036,
    metalness: 0.22,
    roughness: 0.36,
    transparent: true,
    alphaTest: 0.05,
  })
  const faceGeo = new THREE.CircleGeometry(1.45, 96)
  const frontFace = new THREE.Mesh(faceGeo, faceMat)
  frontFace.position.z = 0.082
  medalGroup.add(frontFace)

  const backFace = new THREE.Mesh(faceGeo, faceMat)
  backFace.position.z = -0.082
  backFace.rotation.y = Math.PI
  medalGroup.add(backFace)

  // 4) Scholar-compass orbiting brass & jade rings (subtle editorial craftsmanship)
  const outerHaloGeo = new THREE.TorusGeometry(1.78, 0.011, 16, 120)
  const outerHaloMat = new THREE.MeshStandardMaterial({
    color: 0x397f72,
    metalness: 0.35,
    roughness: 0.4,
    transparent: true,
    opacity: 0.52,
  })
  const outerHalo = new THREE.Mesh(outerHaloGeo, outerHaloMat)
  outerHalo.rotation.set(0.32, -0.24, 0)
  root.add(outerHalo)

  const innerHaloGeo = new THREE.TorusGeometry(1.66, 0.009, 16, 120)
  const innerHaloMat = new THREE.MeshStandardMaterial({
    color: 0xd6a849,
    metalness: 0.72,
    roughness: 0.25,
    transparent: true,
    opacity: 0.65,
  })
  const innerHalo = new THREE.Mesh(innerHaloGeo, innerHaloMat)
  innerHalo.rotation.set(-0.26, 0.38, 0)
  root.add(innerHalo)

  // Four tiny compass beads on the jade halo
  const beadGeo = new THREE.SphereGeometry(0.036, 16, 16)
  const beadMat = new THREE.MeshStandardMaterial({
    color: 0xd8614d,
    metalness: 0.3,
    roughness: 0.35,
  })
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4
    const bead = new THREE.Mesh(beadGeo, i % 2 === 0 ? beadMat : innerHaloMat)
    bead.position.set(Math.cos(a) * 1.78, Math.sin(a) * 1.78, 0)
    outerHalo.add(bead)
  }

  // Soft ground shadow disc under floating emblem
  const shadowCanvas = document.createElement('canvas')
  shadowCanvas.width = 256
  shadowCanvas.height = 256
  const sctx = shadowCanvas.getContext('2d')
  if (sctx) {
    const sg = sctx.createRadialGradient(128, 128, 12, 128, 128, 120)
    sg.addColorStop(0, 'rgba(23, 63, 67, 0.28)')
    sg.addColorStop(0.55, 'rgba(23, 63, 67, 0.09)')
    sg.addColorStop(1, 'rgba(23, 63, 67, 0)')
    sctx.fillStyle = sg
    sctx.fillRect(0, 0, 256, 256)
  }
  const shadowTex = new THREE.CanvasTexture(shadowCanvas)
  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.7, 0.7),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
  )
  shadowPlane.position.set(0, -1.96, -0.25)
  scene.add(shadowPlane)

  const syncSize = () => {
    if (!renderer || !camera || !host) return
    const w = Math.max(160, host.clientWidth)
    const h = Math.max(160, host.clientHeight)
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  syncSize()
  resizeObserver = new ResizeObserver(syncSize)
  resizeObserver.observe(host)

  let curRotX = 0
  let curRotY = 0
  const clock = new THREE.Clock()

  const animate = () => {
    if (!renderer || !scene || !camera) return
    const t = clock.getElapsedTime()

    if (!isDragging.value) {
      dragRotY += velY
      dragRotX += velX
      velY *= 0.93
      velX *= 0.93
      // Gentle elastic recentering only when not actively spun far around
      dragRotX *= 0.965
      // Snap back gently toward nearest full revolution (front face) when coasting slows down
      if (Math.abs(velY) < 0.0015) {
        const nearestTurn = Math.round(dragRotY / (Math.PI * 2)) * Math.PI * 2
        dragRotY += (nearestTurn - dragRotY) * 0.032
      }
    }

    const px = props.pointerX ?? 0
    const py = props.pointerY ?? 0
    const targetY = (reduceMotion ? 0 : Math.sin(t * 0.72) * 0.14) + px * 0.34 + dragRotY
    const targetX = (reduceMotion ? 0 : Math.cos(t * 0.54) * 0.06) + py * 0.24 + dragRotX

    curRotY += (targetY - curRotY) * 0.085
    curRotX += (targetX - curRotX) * 0.085

    medalGroup.rotation.y = curRotY
    medalGroup.rotation.x = curRotX
    medalGroup.position.y = reduceMotion ? 0.08 : 0.08 + Math.sin(t * 1.45) * 0.075

    // Subtle pulse scale & golden light shimmer when user types in login inputs
    pulseEnergy *= 0.92
    const scale = 1 + pulseEnergy * 0.038
    medalGroup.scale.setScalar(scale)
    accentLight.intensity = 1.4 + pulseEnergy * 1.9
    accentLight.position.x = 1.6 + px * 2.2
    accentLight.position.y = 1.4 - py * 1.8

    if (!reduceMotion) {
      outerHalo.rotation.z = t * 0.14
      outerHalo.rotation.x = 0.32 + py * 0.16
      outerHalo.rotation.y = -0.24 + px * 0.18
      innerHalo.rotation.z = -t * 0.19
      innerHalo.rotation.x = -0.26 - py * 0.14
      innerHalo.rotation.y = 0.38 - px * 0.16
    }

    const shadowScale = 1 - (medalGroup.position.y - 0.08) * 0.55
    shadowPlane.scale.set(shadowScale, shadowScale, 1)

    renderer.render(scene, camera)
    frameId = requestAnimationFrame(animate)
  }

  frameId = requestAnimationFrame(animate)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(frameId)
  resizeObserver?.disconnect()
  if (renderer) {
    renderer.dispose()
    renderer.domElement.remove()
    renderer = null
  }
  scene = null
  camera = null
})
</script>

<template>
  <div
    class="emblem-stage"
    :class="{ dragging: isDragging }"
    title="可移动光标倾斜或拖动旋转山东师范大学校徽"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
  >
    <div v-if="!webglFallback" ref="hostRef" class="emblem-canvas-host" aria-label="山东师范大学立体校徽模型"></div>
    <div v-else class="emblem-fallback">
      <img src="/login/sdnu-emblem.png" alt="山东师范大学校徽" draggable="false" />
    </div>
  </div>
</template>

<style scoped>
.emblem-stage {
  position: relative;
  width: min(330px, 78%);
  aspect-ratio: 1 / 1;
  display: grid;
  place-items: center;
  cursor: grab;
  touch-action: none;
  user-select: none;
}

.emblem-stage.dragging {
  cursor: grabbing;
}

.emblem-canvas-host {
  width: 100%;
  height: 100%;
}

.emblem-canvas-host :deep(canvas) {
  display: block;
  width: 100% !important;
  height: 100% !important;
}

.emblem-fallback {
  width: 82%;
  aspect-ratio: 1;
  border-radius: 50%;
  box-shadow:
    0 20px 44px rgba(23, 63, 67, 0.25),
    0 0 0 4px rgba(214, 168, 73, 0.45);
  overflow: hidden;
}

.emblem-fallback img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
</style>

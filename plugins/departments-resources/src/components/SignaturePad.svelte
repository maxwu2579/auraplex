<!-- Copyright © 2026 Auraplex. Licensed under the Eclipse Public License, Version 2.0. -->
<script lang="ts">
  /** A field to sign in with a finger, pen or mouse. The size is fixed inside, so turning the phone keeps the lines. */
  export let empty = true
  export let label: string

  const width = 900
  const height = 360
  let canvas: HTMLCanvasElement
  let pointer: number | undefined
  let last = { x: 0, y: 0 }

  function point (event: PointerEvent): { x: number, y: number } {
    const box = canvas.getBoundingClientRect()
    return { x: ((event.clientX - box.left) * width) / box.width, y: ((event.clientY - box.top) * height) / box.height }
  }
  function line (to: { x: number, y: number }): void {
    const context = canvas.getContext('2d')
    if (context === null) return
    context.strokeStyle = '#10234a'
    context.lineWidth = 6
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.beginPath()
    context.moveTo(last.x, last.y)
    context.lineTo(to.x, to.y)
    context.stroke()
    last = to
  }
  function start (event: PointerEvent): void {
    if (pointer !== undefined || event.button !== 0) return
    pointer = event.pointerId
    canvas.setPointerCapture(pointer)
    last = point(event)
    line(last)
  }
  function move (event: PointerEvent): void {
    if (event.pointerId !== pointer) return
    for (const step of event.getCoalescedEvents?.() ?? []) line(point(step))
    line(point(event))
    empty = false
  }
  function stop (event: PointerEvent): void {
    if (event.pointerId === pointer) pointer = undefined
  }
  export function clear (): void {
    canvas.getContext('2d')?.clearRect(0, 0, width, height)
    empty = true
  }
  export function image (): string {
    const small = document.createElement('canvas')
    small.width = (width * 2) / 3
    small.height = (height * 2) / 3
    small.getContext('2d')?.drawImage(canvas, 0, 0, small.width, small.height)
    return small.toDataURL('image/png')
  }
</script>

<canvas
  bind:this={canvas}
  {width}
  {height}
  aria-label={label}
  on:pointerdown={start}
  on:pointermove={move}
  on:pointerup={stop}
  on:pointercancel={stop}
></canvas>

<style>
  canvas {
    display: block;
    width: 100%;
    aspect-ratio: 5 / 2;
    box-sizing: border-box;
    border: 2px dashed var(--theme-control-border);
    border-radius: 0.5rem;
    background: #fff;
    cursor: crosshair;
    touch-action: none;
    user-select: none;
  }
</style>

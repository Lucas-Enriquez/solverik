/** Lleva los nueve stickers recién leídos desde el video hasta su lugar en el desplegado. */
export function flyToNet(overlay: SVGSVGElement, colors: readonly string[], face: number) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const cells = overlay.querySelectorAll('polygon')
  cells.forEach((cell, i) => {
    const target = document.querySelector(`[data-facelet="${face * 9 + i}"]`)
    if (!target) return
    const from = cell.getBoundingClientRect()
    const to = target.getBoundingClientRect()
    const sticker = document.createElement('div')
    Object.assign(sticker.style, {
      position: 'fixed',
      zIndex: '10',
      left: `${from.x}px`,
      top: `${from.y}px`,
      width: `${from.width}px`,
      height: `${from.height}px`,
      borderRadius: '12%',
      background: colors[i],
      transformOrigin: '0 0',
      pointerEvents: 'none',
    })
    document.body.append(sticker)
    const scale = `scale(${to.width / from.width}, ${to.height / from.height})`
    sticker
      .animate(
        { transform: ['none', `translate(${to.x - from.x}px, ${to.y - from.y}px) ${scale}`] },
        { duration: 480, delay: i * 14, easing: 'cubic-bezier(0.5, 0, 0.1, 1)', fill: 'both' },
      )
      .finished.finally(() => sticker.remove())
  })
}

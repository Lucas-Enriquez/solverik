import type { Page } from '@playwright/test'
import type { Image } from '../src/vision/regions.ts'

export const WIDTH = 320
export const HEIGHT = 240
/** Lo que se espera a que la app reaccione: holgado, porque con la máquina cargada va más lenta. */
export const WAIT = 10_000

/**
 * Reemplaza la cámara por un canvas que muestra lo que el test le manda. A diferencia de un
 * video grabado, puede reaccionar a lo que pide la app: es una persona haciendo los giros.
 */
async function fakeCamera(page: Page, facing: 'user' | 'environment') {
  await page.addInitScript(
    ([width, height, facing]) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')!
      let image: ImageData | null = null
      const draw = () => {
        if (image) context.putImageData(image, 0, 0)
        else {
          context.fillStyle = '#8c8781'
          context.fillRect(0, 0, width, height)
        }
      }
      setInterval(draw, 33)
      Object.assign(window, {
        show(base64: string | null) {
          if (!base64) image = null
          else {
            const bytes = Uint8ClampedArray.from(atob(base64), (c) => c.charCodeAt(0))
            image = new ImageData(bytes, width, height)
          }
          draw()
        },
      })
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = canvas.captureStream(30)
        for (const track of stream.getVideoTracks()) {
          const settings = track.getSettings.bind(track)
          track.getSettings = () => ({ ...settings(), facingMode: facing })
        }
        return stream
      }
      navigator.mediaDevices.enumerateDevices = async () => []
    },
    [WIDTH, HEIGHT, facing] as const,
  )
}

/** Pone una imagen frente a la cámara sintética, o nada. */
export function show(page: Page, image: Image | null) {
  return page.evaluate(
    (base64) => (window as unknown as { show: (s: string | null) => void }).show(base64),
    image && Buffer.from(image.data).toString('base64'),
  )
}

/** Abre la app con la cámara sintética y junta los errores de la página. */
export async function open(page: Page, facing: 'user' | 'environment', path = '/') {
  await fakeCamera(page, facing)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(path)
  return errors
}

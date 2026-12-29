import type { BlocksView, Spans } from './blocks.ts'
import type { Decoded, FaceReading } from './decode.ts'
import type { DecodedMirror } from './decode-mirror.ts'
import type { Lattice } from './detect.ts'

/** Recuadro fijo para la captura manual: paso entre stickers, relativo al lado menor. */
export const GUIDE_PITCH = 0.2

export interface FaceView {
  lattice: Lattice
  reading: FaceReading
  /** Celdas donde se vio un sticker; en las demás puede haber un dedo. */
  stickers: readonly boolean[]
  /** Los mismos nueve colores, listos para CSS. */
  css: string[]
}

export interface Seen<View = FaceView> {
  /** Tamaño del cuadro analizado: el sistema de coordenadas de `lattice`. */
  width: number
  height: number
  face: View | null
}

export type Task =
  /**
   * `useGuide`: si no hay cara, leer el recuadro fijo. `track`: seguir la cara del cuadro
   * anterior aunque se vea en parte.
   */
  | { kind: 'look'; frame: ImageBitmap; useGuide: boolean; track: boolean }
  | { kind: 'decode'; readings: readonly FaceReading[] }
  /** Lo mismo para un Mirror. `views`: sus seis caras en el orden en que se piden. */
  | { kind: 'look-mirror'; frame: ImageBitmap; track: boolean }
  | { kind: 'decode-mirror'; views: readonly Spans[] }

interface Results {
  look: Seen
  decode: Decoded
  'look-mirror': Seen<BlocksView>
  'decode-mirror': DecodedMirror
}
export type Result<T extends Task['kind']> = Results[T]

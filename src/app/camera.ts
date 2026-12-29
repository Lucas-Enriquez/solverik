export interface Camera {
  stream: MediaStream
  deviceId: string | undefined
  /** Las cámaras que miran a la persona se muestran como espejo. */
  mirrored: boolean
}

export async function openCamera(deviceId?: string): Promise<Camera> {
  if (!navigator.mediaDevices) throw new CameraError('insecure')
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'environment' }),
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
      },
    })
    const settings = stream.getVideoTracks()[0].getSettings()
    return {
      stream,
      deviceId: settings.deviceId,
      mirrored: settings.facingMode !== 'environment',
    }
  } catch (error) {
    const name = error instanceof DOMException ? error.name : ''
    if (name === 'NotAllowedError') throw new CameraError('denied')
    if (name === 'NotFoundError' || name === 'OverconstrainedError')
      throw new CameraError('missing')
    throw new CameraError('busy')
  }
}

export const closeCamera = ({ stream }: Camera) => {
  for (const track of stream.getTracks()) track.stop()
}

export const listCameras = async () =>
  (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput')

type Reason = 'insecure' | 'denied' | 'missing' | 'busy'
const EXPLANATION: Record<Reason, string> = {
  insecure: 'El navegador solo habilita la cámara en páginas https o en localhost.',
  denied:
    'La cámara está bloqueada para esta página. Habilitala desde el ícono junto a la dirección y probá de nuevo.',
  missing: 'No encontré ninguna cámara conectada.',
  busy: 'No pude abrir la cámara. Si otra aplicación la está usando, cerrala y probá de nuevo.',
}

export class CameraError extends Error {
  constructor(reason: Reason) {
    super(EXPLANATION[reason])
  }
}

/**
 * Llama a `onFrame` con cada cuadro nuevo y espera a que termine antes de pedir otro: si el
 * análisis se atrasa se saltean cuadros en vez de acumularlos. Devuelve cómo frenarlo.
 */
export function everyFrame(
  video: HTMLVideoElement,
  onFrame: (frame: ImageBitmap) => Promise<void>,
) {
  let running = true
  let handle = 0
  const step = async () => {
    if (!running) return
    try {
      if (video.videoWidth) await onFrame(await createImageBitmap(video))
    } catch (error) {
      // Al cambiar de cámara puede no haber cuadro disponible; el siguiente sí lo tendrá.
      if (!(error instanceof DOMException)) throw error
    }
    if (running) handle = video.requestVideoFrameCallback(step)
  }
  handle = video.requestVideoFrameCallback(step)
  return () => {
    running = false
    video.cancelVideoFrameCallback(handle)
  }
}

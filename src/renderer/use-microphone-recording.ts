import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { LIMITS } from '@shared/schemas'

interface RecordingOptions {
  readonly onRecorded: (chunks: Blob[], mimeType: string, durationMs: number) => void
  readonly onError: () => void
  readonly blocked?: boolean
  readonly trackElapsed?: boolean
}

interface ActiveRecording {
  readonly stream: MediaStream
  recorder?: MediaRecorder
  autoStop?: number
  tick?: number
}

export function useMicrophoneRecording({ onRecorded, onError, blocked, trackElapsed }: RecordingOptions) {
  const mountedRef = useRef(false)
  const startingRef = useRef<symbol>()
  const activeRef = useRef<ActiveRecording>()
  const [recording, setRecording] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [elapsed, setElapsed] = useState(0)

  const cancel = useCallback((): void => {
    startingRef.current = undefined
    const active = activeRef.current
    activeRef.current = undefined
    if (active) {
      window.clearTimeout(active.autoStop)
      window.clearInterval(active.tick)
      const recorder = active.recorder
      if (recorder) {
        recorder.onstop = recorder.ondataavailable = recorder.onerror = null
        if (recorder.state !== 'inactive') recorder.stop()
      }
      active.stream.getTracks().forEach((track) => track.stop())
    }
    if (mountedRef.current) {
      setRecording(false)
      setStopping(false)
      setElapsed(0)
    }
  }, [])

  useLayoutEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      cancel()
    }
  }, [cancel])

  useLayoutEffect(() => {
    if (blocked) cancel()
  }, [blocked, cancel])

  const stop = (): void => {
    const recorder = activeRef.current?.recorder
    if (!recorder || recorder.state === 'inactive') return
    setStopping(true)
    recorder.stop()
  }

  const start = async (): Promise<void> => {
    if (!mountedRef.current || blocked || startingRef.current || activeRef.current) return
    const request = Symbol()
    startingRef.current = request
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!mountedRef.current || startingRef.current !== request) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      const active: ActiveRecording = { stream }
      activeRef.current = active
      const recorder = new MediaRecorder(stream)
      active.recorder = recorder
      const chunks: Blob[] = []
      const startAt = Date.now()
      recorder.ondataavailable = ({ data }) => {
        if (data.size > 0) chunks.push(data)
      }
      recorder.onstop = () => {
        if (activeRef.current !== active) return
        cancel()
        onRecorded(chunks, recorder.mimeType, Math.min(Date.now() - startAt, LIMITS.voiceMs))
      }
      recorder.onerror = () => {
        if (activeRef.current !== active) return
        cancel()
        onError()
      }
      recorder.start(200)
      setRecording(true)
      active.autoStop = window.setTimeout(stop, LIMITS.voiceMs)
      if (trackElapsed) {
        active.tick = window.setInterval(() => setElapsed(Date.now() - startAt), 200)
      }
    } catch {
      if (startingRef.current !== request) return
      cancel()
      onError()
    } finally {
      if (startingRef.current === request) startingRef.current = undefined
    }
  }

  return { recording, stopping, elapsed, mountedRef, start, stop }
}

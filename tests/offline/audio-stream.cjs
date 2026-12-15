// Passed to Playwright's page.evaluate. This runs entirely in the renderer.
module.exports = function useAudioFixture(encoded) {
  delete document.body.dataset.fixtureEnded
  Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
    configurable: true,
    value: async () => {
      const audio = new AudioContext()
      const source = audio.createBufferSource()
      const destination = audio.createMediaStreamDestination()
      source.buffer = await audio.decodeAudioData(Uint8Array.from(atob(encoded), c => c.charCodeAt(0)).buffer)
      source.connect(destination)
      source.onended = () => {
        window.setTimeout(() => {
          document.body.dataset.fixtureEnded = 'yes'
          void audio.close()
        }, 250)
      }
      await audio.resume()
      source.start(audio.currentTime + 0.3)
      return destination.stream
    }
  })
}

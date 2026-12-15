// @ts-check
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { APP_NAME } = require('./messages.cjs')

// The launcher can run before Vite builds the app. Use the same standalone
// document as the Electron main process, loading only when nebula is selected.
function buildNebulaSplashHtml(percent, stage, detail, stepItemsHtml, showSteps) {
  const ui = path.resolve(__dirname, '../../../src/shared/ui')
  const template = fs.readFileSync(path.join(ui, 'nebula-splash.html'), 'utf8')
  const planet = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(ui, 'scenes/planet.jpg'), 'base64')
  const values = {
    name: APP_NAME, planet, stage, detail, percent: String(percent), steps: showSteps ? stepItemsHtml : ''
  }
  return template.replace(/{{(\w+)}}/g, (_, key) => values[key])
}

module.exports = { buildNebulaSplashHtml }

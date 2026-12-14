// Only this bundled file runs in Node. Imported source and remote text are data for QuickJS.
const { parentPort, workerData } = require('node:worker_threads')
const { newQuickJSWASMModuleFromVariant } = require('quickjs-emscripten-core')
const variant = require('@jitl/quickjs-singlefile-cjs-release-sync').default

async function run() {
  const { code, input } = workerData
  const engine = await newQuickJSWASMModuleFromVariant(variant)
  const vm = engine.newContext()
  try {
    vm.runtime.setMemoryLimit(24 * 1024 * 1024)
    vm.runtime.setMaxStackSize(512 * 1024)
    const deadline = Date.now() + 500
    vm.runtime.setInterruptHandler(() => Date.now() > deadline)
    const fn = '(' + code + '\n)'
    if (input) {
      const data = vm.newString(JSON.stringify(input))
      vm.setProp(vm.global, 'inputJSON', data)
      data.dispose()
    }
    const script = input ? 'JSON.stringify(' + fn + '(JSON.parse(inputJSON)))' : fn
    const result = vm.evalCode(script, 'plugin.js', { type: 'global', compileOnly: !input })
    if (result.error) {
      const message = result.error.consume(error => vm.getString(error)).slice(0, 220)
      if (Date.now() > deadline) throw new Error('插件运行超时')
      throw new Error((input ? '解析失败 · ' : '插件语法错误 · ') + message)
    }
    return result.value.consume(value => {
      if (!input) return '[]'
      if (vm.typeof(value) !== 'string') throw new Error('插件未返回可用的 JSON 结果')
      const json = vm.getString(value)
      if (Buffer.byteLength(json) > 128 * 1024) throw new Error('插件输出超过 128 KiB')
      return json
    })
  } finally {
    vm.dispose()
  }
}

run().then(json => parentPort.postMessage({ json }), error => parentPort.postMessage({ error: error.message }))

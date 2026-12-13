/** Data is fetched separately and only rendered into text nodes and input values. */
export const guestPage = `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>一起定个时间</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f5f3ec;color:#18342e;font:16px/1.6 system-ui,sans-serif}
main{max-width:540px;margin:auto;padding:24px 18px 56px;overflow-wrap:anywhere}
h1{font-size:27px;line-height:1.25;margin:6px 0}p{margin:4px 0}small,.hint{font-size:14px;color:#556960}
section{background:white;border:1px solid #dce1d7;border-radius:18px;padding:16px;margin:16px 0}
h2{font-size:17px;margin:0 0 8px}.row{display:flex;gap:12px}.row>*{flex:1;min-width:0}
label{display:block;font-size:14px}input,select,button{font:inherit;border:1px solid #ccd6cf;border-radius:10px;height:44px;padding:0 8px;width:100%;min-width:0;background:white;color:inherit;font-size:16px}
.slot{cursor:pointer;display:flex;align-items:center;gap:10px;font-size:16px;padding:4px 8px;border-radius:8px}
.slot:has(:checked){background:#edf6f0}.slot input{accent-color:#206349;width:20px;height:20px}
.venue{padding:12px 0;border-top:1px solid #e2eae5}.venue:last-child{padding-bottom:0}.venue .row{margin-top:8px}
button,.primary{display:block;background:#155b46;color:white;border:none;font-weight:600;text-align:center;text-decoration:none;border-radius:13px;padding:12px;height:auto;margin-top:14px}
button:disabled{opacity:.5}input:disabled{background:#f2f3f1}
footer{font-size:14px;color:#4a6259}footer a{color:#155b46}#status{color:#155b46}#status.error{color:#9a372c}
[hidden]{display:none!important}
</style>
<main>
<small>多人偏好撮合</small>
<h1 id="title">一起定个时间</h1>
<p class="hint" id="summary"></p>
<p role="status" id="status">正在读取邀请…</p>
<form id="form" hidden>
<section class="row">
<label>昵称<input required maxlength="20" id="alias" placeholder="如何称呼你"></label>
<label>人均上限（元）<input required type="number" id="budget" min="0" max="100000" inputmode="numeric" placeholder="输入预算"></label>
</section>
<section><h2>我有空的时间 · 可多选</h2><div id="times"></div></section>
<section><h2>地点、忌口和通勤</h2>
<p class="hint">选「忌口或不去」会排除该地点。请估算自己的单程时间。</p>
<div id="places"></div>
</section>
<p class="hint">昵称、选择和通勤时间仅向发起人展示。通过局域网明文提交，请使用可信网络。</p>
<button id="submit">提交偏好</button>
<p id="feedback" role="alert"></p>
</form>
<section id="final" hidden>
<h2>已定稿</h2>
<strong id="when"></strong>
<p id="where"></p>
<a class="primary" href="event.ics">加入日历（.ics）</a>
</section>
<footer id="footer" hidden>
<p><a id="subscribe">订阅这次活动</a> · 定稿后由支持订阅的日历更新，也可以回到此页下载。</p>
<p id="expiry"></p>
</footer>
</main>
<script src="app.js"></script>
</html>`

export const guestScript = `
'use strict'
const el = id => document.getElementById(id)
const format = time => new Date(time).toLocaleString('zh-CN', {
  month:'numeric', day:'numeric', weekday:'short', hour:'2-digit', minute:'2-digit', hour12:false
})
function add(parent, tag, text, cls) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (cls) node.className = cls
  parent.appendChild(node)
  return node
}
let initialized = false
let checks = []
let choices = []
let done = false
function build(draft, own) {
  el('alias').value = own?.alias ?? ''
  el('budget').value = own?.budget ?? ''
  checks = draft.slots.map((time, i) => {
    const label = add(el('times'), 'label', null, 'slot')
    const input = add(label, 'input')
    input.type = 'checkbox'
    input.disabled = time <= Date.now()
    input.checked = !input.disabled && !!own?.slots.includes(i)
    add(label, 'span', format(time) + (input.disabled ? ' · 已过期' : ''))
    return input
  })
  choices = draft.venues.map((place, i) => {
    const item = add(el('places'), 'div', null, 'venue')
    add(item, 'strong', place.name + ' · ¥' + place.cost + '/人')
    if (place.description) add(item, 'p', place.description, 'hint')
    const row = add(item, 'div', null, 'row')
    const kind = add(add(row, 'label', '我的偏好'), 'select')
    kind.add(new Option('都可以', 'accept'))
    kind.add(new Option('喜欢', 'prefer'))
    kind.add(new Option('忌口或不去', 'avoid'))
    kind.value = own?.choices[i].kind || 'accept'
    const minutes = add(add(row, 'label', '通勤（分钟）'), 'input')
    Object.assign(minutes, { type:'number', inputMode:'numeric', min:'0', max:'1440', required:true,
      value:own?.choices[i].minutes ?? '', placeholder:'预计用时' })
    kind.onchange = () => { minutes.disabled = kind.value === 'avoid' }
    kind.onchange()
    return { kind, minutes }
  })
  el('submit').textContent = own ? '更新偏好' : '提交偏好'
  el('form').hidden = false
}
async function refresh() {
  try {
    const res = await fetch('card')
    if (!res.ok) throw new Error()
    const { draft, own, final, expiresAt } = await res.json()
    el('title').textContent = draft.title
    el('summary').textContent = '活动时长 ' + draft.duration + ' 分钟 · 按当前设备时区显示'
    el('subscribe').href = location.href.replace(/^http:/, 'webcal:').split(/[?#]/)[0] + 'event.ics'
    el('expiry').textContent = '需在同一网络，邀请最晚于 ' + format(expiresAt) + ' 关闭。'
    el('footer').hidden = false
    el('status').className = ''
    if (final) {
      done = true
      el('status').textContent = ''
      el('form').hidden = true
      el('final').hidden = false
      const place = draft.venues[final.venue]
      el('when').textContent = format(draft.slots[final.slot])
      el('where').textContent = place.name + ' · 预计人均 ' + place.cost + ' 元'
      return
    }
    if (!initialized) build(draft, own)
    initialized = true
    el('status').textContent = own ? '已收到你的选择。定稿前可在这台设备修改。' : ''
  } catch {
    el('status').className = 'error'
    el('status').textContent = '暂时无法连接，请检查网络或确认邀请仍然有效。'
  } finally {
    if (!done) setTimeout(refresh, 6000)
  }
}
el('form').onsubmit = async event => {
  event.preventDefault()
  const slots = checks.flatMap((input, i) => input.checked ? [i] : [])
  if (!slots.length) {
    el('feedback').textContent = '请至少勾选一个空闲时间。'
    checks.find(input => !input.disabled)?.focus()
    return
  }
  const body = {
    alias: el('alias').value, budget: Number(el('budget').value), slots,
    choices: choices.map(({kind, minutes}) => ({kind:kind.value, minutes:Number(minutes.value)}))
  }
  el('submit').disabled = true
  el('feedback').textContent = '正在提交…'
  try {
    const res = await fetch('vote', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) })
    const result = await res.json()
    el('feedback').textContent = result.ok ? '偏好已提交，定稿后可从本页加入日历。' : result.error
    if (result.ok) el('submit').textContent = '更新偏好'
  } catch { el('feedback').textContent = '未收到确认，请检查网络后重试。' }
  finally { el('submit').disabled = false }
}
refresh()
`

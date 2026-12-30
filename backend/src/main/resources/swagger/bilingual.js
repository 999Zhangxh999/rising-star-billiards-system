// Keep the stock Swagger UI controls and React event handlers.
const labels = new Map(Object.entries({
  'Explore': '浏览', 'Authorize': '授权', 'Logout': '退出授权', 'Close': '关闭',
  'Available authorizations': '可用授权方式', 'Authorized': '已授权', 'Value:': '令牌',
  'Try it out': '开始调试', 'Cancel': '取消', 'Execute': '执行', 'Clear': '清空',
  'Parameters': '请求参数', 'No parameters': '无参数', 'Request body': '请求体',
  'Name': '名称', 'Description': '说明', 'Required': '必填', 'Responses': '响应',
  'Server response': '服务端响应', 'Response body': '响应内容', 'Response headers': '响应头',
  'Request URL': '请求地址', 'Code': '状态码', 'Details': '详情', 'Links': '链接',
  'Download': '下载', 'Example Value': '示例', 'Schema': '结构', 'Schemas': '数据模型',
  'Servers': '服务地址', 'Media type': '数据格式', 'Edit Value': '编辑内容', 'Reset': '重置'
}))

function localize(root) {
  const elements = 'button, button span, .opblock-section-header span, .tab-item span, h3, h4, h5, th, td.col_header, label, .parameters-container p, .response-control-media-type__title'
  const targets = [...root.querySelectorAll(elements)]
  if (root.matches(elements)) targets.push(root)
  for (const element of targets) {
    if (element.closest('pre, code, .highlight-code, .markdown, .opblock-summary')) continue
    for (const node of element.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE) continue
      const english = node.data.trim()
      const chinese = labels.get(english)
      if (chinese) node.data = chinese + ' ' + english
    }
  }
  for (const input of root.querySelectorAll('tr[data-param-name="Idempotency-Key"] input')) {
    if (input.parentElement.querySelector('.uuid')) continue
    const button = document.createElement('button')
    button.className = 'btn uuid'
    button.type = 'button'
    button.textContent = '生成新幂等键 / New UUID'
    button.onclick = () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(input, crypto.randomUUID())
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    input.after(button)
  }
}

new MutationObserver(records => {
  for (const record of records) {
    if (record.type === 'characterData') {
      if (record.target.parentElement) localize(record.target.parentElement)
    }
    else for (const node of record.addedNodes) {
      if (node.nodeType === Node.ELEMENT_NODE) localize(node)
    }
  }
}).observe(document.getElementById('swagger-ui'), { childList: true, subtree: true, characterData: true })

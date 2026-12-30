const fs = require('node:fs')
const path = require('node:path')
const src = path.resolve(__dirname, '../src')
const subPackages = ['pkg-customer', 'pkg-admin'].map(root => {
  const pages = JSON.parse(fs.readFileSync(path.join(src, root, 'routes.json'), 'utf8'))
  for (const page of pages) {
    if (!/^[a-z0-9/-]+$/i.test(page) || !fs.existsSync(path.join(src, root, page + '.tsx'))) {
      throw new Error('Invalid page: ' + root + '/' + page)
    }
  }
  return { root, pages }
})
const config = {
  pages: ['pages/login/index'],
  subPackages,
  window: {
    navigationBarTitleText: '明日之星台球俱乐部',
    navigationBarBackgroundColor: '#123f35',
    navigationBarTextStyle: 'white',
    backgroundColor: '#f3f5f2',
  },
}
fs.writeFileSync(path.join(src, 'app.config.ts'), 'export default defineAppConfig(' + JSON.stringify(config, null, 2) + ')\n')

/**
 * 自动递增 package.json 的 patch 版本号
 * 在 npm run build:win 之前自动执行
 */
const fs = require('fs')
const path = require('path')

const pkgPath = path.resolve(__dirname, '..', 'package.json')
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'))

const parts = pkg.version.split('.').map(Number)
parts[2] += 1
if (parts[2] > 9) {
  parts[2] = 0
  parts[1] += 1
}
pkg.version = parts.join('.')

fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf-8')
console.log(`\x1b[32m✔ 版本号已更新: ${parts.join('.')}\x1b[0m`)

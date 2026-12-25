const fs = require('node:fs')
const path = require('node:path')
const slugs = ['','index','user-agreement','community-guidelines','notice','markdown-helper']
for (const slug of slugs) {
  const file = path.join(__dirname,'..','out','agreement',slug,'index.html')
  if (!fs.existsSync(file) || fs.statSync(file).size === 0) throw new Error('Missing agreement static page: ' + file)
}
console.log('All six agreement routes exist')

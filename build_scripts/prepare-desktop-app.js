// Electron main/preload use only built-ins. Never copy build-time node_modules.
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const target = path.join(root, 'release', '.desktop-app');
fs.mkdirSync(path.dirname(target),{recursive:true});
const temp = fs.mkdtempSync(path.join(root, 'release', '.desktop-stage-'));
try {
  const pkg = require('../package.json');
  const { name, version, description, main, author, desktopName } = pkg;
  for (const folder of ['electron','out']) fs.cpSync(path.join(root,folder),path.join(temp,folder),{recursive:true});
  fs.writeFileSync(path.join(temp,'package.json'),JSON.stringify({name,version,description,main,author,desktopName,private:true}));
  fs.rmSync(target,{recursive:true,force:true});
  fs.renameSync(temp,target);
  console.log('Prepared dependency-free desktop app:',target);
} finally { fs.rmSync(temp,{recursive:true,force:true}); }

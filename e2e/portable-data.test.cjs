const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {preparePortableData,finishPortableSetup,rememberDirectory,initializeDirectory}=require('../electron/portable-data');

function fixture(t) {
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'community-portable-'));
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
 const root=path.join(tmp,'portable'),legacy=path.join(tmp,'appdata','二旦社区'),temp=path.join(tmp,'temp');
 for(const dir of [root,legacy,temp])fs.mkdirSync(dir,{recursive:true});
 function launch(platform='win32',base=root,argv=[]){
  const paths={userData:legacy,sessionData:legacy,temp};
  const app={getPath:name=>paths[name],setPath:(name,value)=>{paths[name]=value}};
  const plan=preparePortableData(app,{platform,env:{PORTABLE_EXECUTABLE_DIR:base},argv});
  return {plan,paths};
 }
 function dialog(responses=[],folder){
  return {messages:[],async showMessageBox(opt){this.messages.push(opt);return {response:responses.shift()??0}},async showOpenDialog(){return {canceled:!folder,filePaths:folder?[folder]:[]}}};
 }
 function legacyData(){
  fs.writeFileSync(path.join(legacy,'offline-public-v1.json'),'snapshot');
  fs.mkdirSync(path.join(legacy,'offline-assets-v1'));
  fs.writeFileSync(path.join(legacy,'offline-assets-v1','index.json'),'index');
  fs.mkdirSync(path.join(legacy,'Local Storage'));
  fs.writeFileSync(path.join(legacy,'Local Storage','drafts'),'draft');
  fs.writeFileSync(path.join(legacy,'Local Storage','LOCK'),'transient');
  fs.mkdirSync(path.join(legacy,'Cache'));
  fs.writeFileSync(path.join(legacy,'Cache','temporary'),'cache');
 }
 return {tmp,root,legacy,temp,launch,dialog,legacyData};
}

test('Windows portable uses sibling data for app and Chromium; Linux unchanged',t=>{
 const f=fixture(t);
 const l=f.launch('linux');assert.equal(l.plan,null);assert.equal(l.paths.userData,f.legacy);
 const w=f.launch();assert.equal(w.plan.setup,false);assert.equal(w.paths.userData,path.join(f.root,'data'));assert.equal(w.paths.sessionData,w.paths.userData);
 assert.ok(fs.existsSync(path.join(w.paths.userData,'.community-portable-data.json')));
 const moved=path.join(f.tmp,'moved');fs.renameSync(f.root,moved);
 const next=f.launch('win32',moved);assert.equal(next.paths.userData,path.join(moved,'data'));assert.equal(next.plan.setup,false);
});

test('first migration copies real data, not caches or locks, and retains original',async t=>{
 const f=fixture(t);f.legacyData();
 const {plan,paths}=f.launch();assert.equal(plan.setup,true);assert.notEqual(paths.userData,plan.target);assert.equal(paths.userData,paths.sessionData);
 assert.equal(await finishPortableSetup(plan,f.dialog([0,0])),true);
 const target=plan.target;
 assert.equal(fs.readFileSync(path.join(target,'offline-public-v1.json'),'utf8'),'snapshot');
 assert.equal(fs.readFileSync(path.join(target,'offline-assets-v1','index.json'),'utf8'),'index');
 assert.equal(fs.readFileSync(path.join(target,'Local Storage','drafts'),'utf8'),'draft');
 assert.equal(fs.existsSync(path.join(target,'Local Storage','LOCK')),false);
 assert.equal(fs.existsSync(path.join(target,'Cache')),false);
 assert.equal(fs.readFileSync(path.join(f.legacy,'offline-public-v1.json'),'utf8'),'snapshot');
 const next=f.launch();assert.equal(next.plan.setup,false);assert.equal(next.paths.userData,target);
 // A later launch must not re-copy or overwrite a newer portable snapshot.
 fs.writeFileSync(path.join(target,'offline-public-v1.json'),'new snapshot');
 assert.equal(await initializeDirectory(target,f.legacy),false);
 assert.equal(fs.readFileSync(path.join(target,'offline-public-v1.json'),'utf8'),'new snapshot');
});

test('migration can be declined or cancelled; existing portable data wins',async t=>{
 const f=fixture(t);f.legacyData();
 let {plan}=f.launch();assert.equal(await finishPortableSetup(plan,f.dialog([2])),false);
 assert.equal(f.launch().plan.setup,true);
 ({plan}=f.launch());assert.equal(await finishPortableSetup(plan,f.dialog([1,0])),true);
 assert.equal(fs.existsSync(path.join(plan.target,'offline-public-v1.json')),false);
 assert.equal(f.launch().plan.setup,false);
 assert.equal(fs.existsSync(path.join(f.legacy,'offline-public-v1.json')),true);
});

test('unusable target prompts for custom location, no silent AppData fallback',async t=>{
 const f=fixture(t);f.legacyData();
 // A file at data makes mkdir fail even when tests run as root.
 fs.writeFileSync(path.join(f.root,'data'),'not a directory');
 const {plan,paths}=f.launch();assert.equal(plan.setup,true);assert.equal(plan.choose,true);assert.notEqual(paths.userData,f.legacy);
 const target=path.join(f.tmp,'custom');
 const d=f.dialog([0,0,0],target);
 assert.equal(await finishPortableSetup(plan,d),true);
 assert.match(d.messages[0].detail,/不会自动切换到 AppData/);
 assert.equal(f.launch().paths.userData,target);
 assert.equal(fs.readFileSync(path.join(f.root,'data'),'utf8'),'not a directory');
});

test('custom path inside portable folder is relative and moves with the app',async t=>{
 const f=fixture(t);const {plan}=f.launch();
 const custom=path.join(f.root,'my-data');
 fs.mkdirSync(custom);
 rememberDirectory(plan,plan.target,true);
 const setup=f.launch().plan;
 assert.equal(setup.choose,true);
 assert.equal(await finishPortableSetup(setup,f.dialog([0,0],custom)),true);
 assert.equal(f.launch().paths.userData,custom);
 const moved=path.join(f.tmp,'moved');fs.renameSync(f.root,moved);
 assert.equal(f.launch('win32',moved).paths.userData,path.join(moved,'my-data'));
});

test('backup preserves active profile and refuses to overwrite existing data',async t=>{
 const f=fixture(t);const {plan}=f.launch();
 fs.writeFileSync(path.join(plan.target,'offline-public-v1.json'),'portable');
 rememberDirectory(plan,plan.target,false,true);
 const setup=f.launch().plan;assert.equal(setup.export,true);assert.equal(setup.setup,true);
 const backup=path.join(f.tmp,'backup');
 assert.equal(await finishPortableSetup(setup,f.dialog([0],backup)),true);
 assert.equal(fs.readFileSync(path.join(backup,'offline-public-v1.json'),'utf8'),'portable');
 assert.equal(f.launch().paths.userData,plan.target);
 assert.equal(f.launch().plan.setup,false);
 rememberDirectory(plan,plan.target,false,true);
 await assert.rejects(()=>finishPortableSetup(f.launch().plan,f.dialog([],backup)),/备份目录必须为空/);
 assert.equal(fs.readFileSync(path.join(backup,'offline-public-v1.json'),'utf8'),'portable');
});

test('reject unrelated nonempty directories and nested migration destinations',async t=>{
 const f=fixture(t);f.legacyData();
 const unrelated=path.join(f.tmp,'unrelated');fs.mkdirSync(unrelated);fs.writeFileSync(path.join(unrelated,'personal.txt'),'keep');
 await assert.rejects(()=>initializeDirectory(unrelated,f.legacy),/非空/);
 await assert.rejects(()=>initializeDirectory(path.join(f.legacy,'nested'),f.legacy),/相互包含/);
 assert.equal(fs.readFileSync(path.join(unrelated,'personal.txt'),'utf8'),'keep');
});

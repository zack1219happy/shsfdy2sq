// Compile the exact browser discovery/parser source into a server-only bundle.
// Browser integrations are unreachable in discovery (sanitize:false,
// mention:false, no emoji identity). Fail closed if future code uses them.
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),out=path.join(root,'release','.wiki-discovery-edge');
const mode=process.argv.includes('--node')?'node':'deno';
const modules=[
 'wiki-discovery','searchable-content','wiki-links','person-paths','people','wiki-frontmatter','markdown-lite','markdown-core','constants','code-block',
 'md-plugins/index','md-plugins/callout','md-plugins/person','md-plugins/svg-block','md-plugins/sandbox-block','md-plugins/luogu-collapse','md-plugins/emoji','md-plugins/mention','emoji/resolve'
];
const generated=path.join(out,'generated');
fs.mkdirSync(generated,{recursive:true});
const write=(name,content)=>{const dest=path.join(out,name);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,content)};
const compile=source=>ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,verbatimModuleSyntax:false,esModuleInterop:true}}).outputText;
const versions=Object.fromEntries(['markdown-it','markdown-it-anchor'].map(n=>[n,require(n+'/package.json').version]));
for(const file of modules){
 let code=compile(fs.readFileSync(path.join(root,'src/lib',file+'.ts'),'utf8'));
 // Accept both the website's prefixed links and the desktop root links.
 if(file==='constants')code=code.replace(/process\.env\.NEXT_PUBLIC_BASE_PATH \|\| ''/,"'/shsfdy2sq'").replace(/process\.env\.NEXT_PUBLIC_SUPABASE_URL \|\| ''/,"''");
 code=code.replace(/(from\s+['"])([^'"]+)(['"])/g,(_m,pre,spec,post)=>{
   if(spec in versions)return pre+(mode==='node'?spec:'npm:'+spec+'@'+versions[spec])+post;
   if(spec==='isomorphic-dompurify')return pre+'./discovery-only-sanitize.mjs'+post;
   if(spec==='@/lib/searchable-content')return pre+'./searchable-content.mjs'+post;
   if(spec==='@/data/person-registry')return pre+'./person-registry.mjs'+post;
   if(spec.startsWith('.')){
    if(spec==='./md-plugins')spec='./md-plugins/index';
    return pre+spec+'.mjs'+post;
   }
   throw Error('Unknown discovery dependency '+spec+' in '+file);
 });
 write('generated/'+file+'.mjs',code);
}
write('generated/person-registry.mjs',compile(fs.readFileSync(path.join(root,'src/data/person-registry.ts'),'utf8')));
write('generated/discovery-only-sanitize.mjs',"export default {sanitize(){throw Error('Discovery never renders HTML for display')}};");
write('generated/emoji/store.mjs',"export function getLibrarySync(){throw Error('Discovery cannot read an emoji library')}");
write('generated/mention/store.mjs',"export function isKnownUserId(){throw Error('Discovery cannot hydrate mentions')}");
write('generated/pinyin-init-db.mjs',"export function getPinyinInitials(){throw Error('Discovery uses the registry')}; export function loadPinyinInitialsFromDB(){throw Error('Discovery uses the registry')}");
for(const f of ['handler.mjs','index.mjs'])write(f,fs.readFileSync(path.join(root,'supabase/functions/wiki-discovery',f),'utf8'));
console.log('Prepared Wiki discovery modules:',mode,versions);

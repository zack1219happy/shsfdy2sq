const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/lib/wiki-frontmatter.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const exportsObj = {};
vm.runInNewContext(source, {exports: exportsObj});
const { wikiIcon, proposedWikiIcon, wikiIconPatch } = exportsObj;
test('编辑和审核继承当前图标，只在显式修改时提交补丁', () => {
  const current = {icon:'book', custom:{keep:true}};
  assert.equal(proposedWikiIcon(current, {}), 'book');
  assert.equal(proposedWikiIcon(current, {icon:'star'}), 'star');
  assert.equal(proposedWikiIcon(current, {icon:null}), '');
  assert.equal(wikiIconPatch(undefined), undefined);
  assert.equal(JSON.stringify(wikiIconPatch('code')), '{"icon":"code"}');
  assert.equal(JSON.stringify(wikiIconPatch('')), '{"icon":null}');
  assert.equal(wikiIcon({icon:123}), '');
  assert.equal(current.custom.keep,true);
});

test('别名补丁仅包含明确修改的属性，并检查重名、非法路径与清除',()=>{
  const {wikiMetadataPatch,wikiAliasError,proposedWikiAliasText}=exportsObj;
  assert.equal(JSON.stringify(wikiMetadataPatch(undefined,undefined,'old/path')),'{"redirects":["old/path"]}');
  assert.equal(JSON.stringify(wikiMetadataPatch(undefined,'',undefined)),'{"aliases":[]}');
  assert.equal(proposedWikiAliasText({aliases:['旧名称']},{aliases:[]},'aliases'),'');
  assert.ok(wikiAliasError('abc','ABC'));assert.ok(wikiAliasError('','../invalid'));assert.equal(wikiAliasError('中文别名','old/path'),'');
});

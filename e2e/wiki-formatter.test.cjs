const {test}=require('node:test')
const assert=require('node:assert/strict')
const ts=require('typescript'),fs=require('node:fs')
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText,file)
const {formatWikiMarkdown}=require('../src/lib/wiki-formatter.ts')
const registry={version:1,students:[{initials:'wz',name:'王子',pinyinPrefix:'wang',hyphenForm:'wang-z'},{initials:'xy',name:'小一',pinyinPrefix:'xiao',hyphenForm:'xiao-y'}],teachers:[{initials:'qwl',name:'秦老师',pinyinPrefix:'qin',hyphenForm:'qin-wl'},{initials:'xy',name:'许老师',pinyinPrefix:'xu',hyphenForm:'xu-y'}],oldToNewSlug:{}}
const f=text=>formatWikiMarkdown(text,registry)
const check=(input,expected)=>{const r=f(input);assert.equal(r.text,expected);assert.equal(f(r.text).text,r.text);return r}
test('全部指定规则及姓名 Wiki 链接转换',()=>{
 const r=check('\n\n中文abc123和wz\n第二行\\(x=2\\)之后\n\n\n***\n### [[秦老师]]\n\n[[王子]]和[[wz]]、xy、[[xy]]、[[普通页面]]、[[wz|作者]]\n\n\\[\na_b=2\n\\]\n','中文 abc123 和 [stu:wz]\n\n第二行 $x=2$ 之后\n\n### [tch:qwl]\n\n[stu:wz] 和 [stu:wz]、xy、[[xy]]、[[普通页面]]、[[wz|作者]]\n\n$$\na_b=2\n$$\n')
 assert.deepEqual(r.ambiguous,['xy'])
 assert.equal(r.counts.person,4)
 assert.ok(r.counts.math===2)
})
test('分割线补齐，保留 Setext 标题、硬换行、代码及缩进',()=>{
 check('一行\n***\n下一行  \n紧凑\n\n标题\n---\n\n普通正文\n    中文abc\n','一行\n\n***\n\n下一行  \n紧凑\n\n标题\n---\n\n普通正文\n    中文 abc\n')
 check('正文\n\n***\n\n***\n# 标题\n','正文\n\n# 标题\n')
 check('第一行\\\n第二行\n','第一行\\\n第二行\n')
})
test('保护围栏、HTML、链接、已有引用、表格、公式内容、转义和 UUID',()=>{
 const tick=String.fromCharCode(96)
 const protectedContent=[
 tick.repeat(3)+'cpp\nint wz=12;\n\n\n中文abc\n[[王子]]\n'+tick.repeat(3),
 '~~~sandbox\n<script>let wz=1</script>\n~~~',
 '<div>\n中文abc [[王子]]\n</div>',
 ':::info[中文abc]\n[[王子]]\n:::',
 '| 中文abc | wz |\n| --- | --- |\n| [[王子]] | a1 |',
 tick+'wz中文'+tick+'、$wz_1中文$、[wz中文](https://example.com/wz)、![wz](_assets/wz.png)',
 '\\[[王子]]、[stu:wz]、[tch:qwl]、[per:wz]、@3d5cb49d-f1c4-4661-879e-955e7ceebf62',
 'https://example.com/wz中文 test@example.com wz.png path/wz',
 '$$\nwz_1中文\n\n\nwz\n$$',
 '**跨行\n强调**',
 ].join('\n\n')
 check(protectedContent,protectedContent)
})
test('列表、引用保持结构，普通正文换行拆段，CRLF 幂等',()=>{
 check('- wz说\n  继续abc\n- [[秦老师]]\n\n> wz说  \n> 中文abc\n','- [stu:wz] 说\n  继续 abc\n- [tch:qwl]\n\n> [stu:wz] 说  \n> 中文 abc\n')
 check('\r\n中文wz\r\n第二行\r\n','中文 [stu:wz]\r\n\r\n第二行\r\n')
})
test('不能唯一解析的缩写不转换，显式人名使用可正确解析的连字符形式',()=>{
 const duplicate={...registry,students:[{initials:'abc',name:'甲',pinyinPrefix:'an',hyphenForm:'an-bc'},{initials:'abc',name:'乙',pinyinPrefix:'ao',hyphenForm:'ao-bc'}],teachers:[]}
 const r=formatWikiMarkdown('abc、[[甲]]、[[乙]]、[[abc]]',duplicate)
 assert.equal(r.text,'abc、[stu:an-bc]、[stu:ao-bc]、[[abc]]')
 assert.deepEqual(r.ambiguous,['abc'])
})

test('小数、日期、C++ 与链接边界；保留内联 HTML',()=>{
 check('价格3.14元，2026/12/12发生，中文C++语言','价格 3.14 元，2026/12/12 发生，中文 C++ 语言')
 check('保留 <span title="wz">wz中文</span>。','保留 <span title="wz">wz中文</span>。')
 check('ssh://example.com/wz中文','ssh://example.com/wz中文')
})

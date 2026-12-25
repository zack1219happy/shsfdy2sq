const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = ts.transpileModule(
  fs.readFileSync(path.resolve(__dirname, '../src/lib/wiki-discovery.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } },
).outputText;

const registry = {
  version: 1,
  oldToNewSlug: { 'people/old-wz': 'people/wz' },
  students: [{
    initials: 'wz',
    name: '王子',
    pinyin: 'wangzi',
    pinyinPrefix: 'wang',
    pinyinRestInitials: 'zi',
    hyphenForm: 'wang-zi',
    oldSlug: 'people/old-wz',
    newSlug: 'people/wz',
  }],
  teachers: [{
    initials: 'fzm',
    name: '方老师',
    pinyin: 'fangzhenming',
    pinyinPrefix: 'fang',
    pinyinRestInitials: 'zhenming',
    hyphenForm: 'fang-zhenming',
    subject: '数学',
  }],
};

const pages = [
  { slug: 'people/wz', title: '王子', content: '个人页面', frontmatter: {}, revision: 1, updated_at: 'a' },
  { slug: 'people/teachers/fzm', title: '方老师', content: '教师页面', frontmatter: {}, revision: 1, updated_at: 'a' },
  { slug: 'campus', title: '校园', content: '寝室里有 [stu:wz]，数学课由 [tch:fzm] 授课。另见 [[people/wz]]。', frontmatter: {}, revision: 1, updated_at: 'a' },
  { slug: 'daily/notes', title: '日常记录', content: '这里提到了 [[校园]]，也写了 [usr:wz]。', frontmatter: {}, revision: 1, updated_at: 'a' },
  { slug: 'misc/text', title: '纯文本', content: '外部人物 [per:王子] 只是文字，不是页面链接。', frontmatter: {}, revision: 1, updated_at: 'a' },
];

function resolveText(text, people) {
  return text.replace(/\[(stu|usr|tch|per):([^\]]+)\]/gi, (_m, type, value) => {
    if (type.toLowerCase() === 'per') return value;
    const entries = type.toLowerCase() === 'tch' ? people.teachers : people.students;
    const entry = entries.find(person => [
      person.initials, person.name, person.pinyin, person.pinyinPrefix,
      person.pinyinRestInitials, person.hyphenForm,
    ].includes(value.trim()));
    return entry ? entry.initials : _m;
  });
}

const mocks = {
  './markdown-lite': {
    renderMarkdownWithRegistry: content => content,
  },
  './wiki-links': {
    buildWikiLinkIndex: map => map,
    resolveWikiLinkTarget: (value, index) => index[value] ?? index[value.toLowerCase()] ?? null,
    replaceWikiLinks: (html, map) => html.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (match, target, label) => {
      const slug = map[target.trim()] ?? map[target.trim().toLowerCase()];
      return slug ? '<a href="/wiki/page?slug=' + encodeURIComponent(slug) + '">' + (label ?? target) + '</a>' : match;
    }),
    enhancePersonLinks: (html, map) => html.replace(/\[(stu|usr|tch):([^\]]+)\]/gi, (match, type, raw) => {
      const person = raw.trim().toLowerCase();
      const slug = map[person] ?? (type.toLowerCase() === 'tch' ? map['people/teachers'] : null);
      return slug ? '<a href="/wiki/page?slug=' + encodeURIComponent(slug) + '">' + raw + '</a>' : match;
    }),
  },
  './person-paths': {
    canonicalPersonSlug: slug => registry.oldToNewSlug[slug] ?? slug,
    knownTeacherPage: initials => pages.some(page => page.slug === 'people/teachers/' + initials) ? 'people/teachers/' + initials : undefined,
  },
  './people': { resolveText },
  './constants': { BASE_PATH: '' },
};

const wikiFrontmatter={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../src/lib/wiki-frontmatter.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:wikiFrontmatter});
mocks['./wiki-frontmatter']=wikiFrontmatter;
const searchable={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../src/lib/searchable-content.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:searchable,require:name=>mocks[name]??require(name),URL});
mocks['@/lib/searchable-content']=searchable;
const outputExports = {};
vm.runInNewContext(source, {
  exports: outputExports,
  require: name => mocks[name] ?? require(name),
  URL,
  Map,
  Set,
  Object,
  String,
  RegExp,
  console,
});

test('姓名缩写、中文姓名、拼音、旧路径和引用语法都能搜到相关页面', () => {
  for (const query of ['wz', '[stu:wz]', '[usr:wz]', '王子', 'wang', 'wang-zi', 'people/old-wz']) {
    const found = outputExports.searchWikiPages(query, pages, registry).map(page => page.slug);
    assert.ok(found.includes('people/wz'), query + ' should find the person page');
    assert.ok(found.includes('campus'), query + ' should find the page linking to the person');
    assert.ok(found.includes('daily/notes'), query + ' should find the usr reference');
  }
});

test('教师缩写与教师引用只关联到对应的教师页面', () => {
  for (const query of ['fzm', '[tch:fzm]', '方老师', 'fang']) {
    const found = outputExports.searchWikiPages(query, pages, registry).map(page => page.slug);
    assert.ok(found.includes('people/teachers/fzm'), query + ' should find the teacher page');
    assert.ok(found.includes('campus'), query + ' should find the teacher reference');
    assert.ok(!found.includes('daily/notes'), query + ' should not include unrelated pages');
  }
});

test('反向链接同时识别 Wiki 链接和人物链接，并排除当前页面', () => {
  assert.deepEqual(
    outputExports.findWikiBacklinks('people/wz', pages, registry).map(page => page.slug),
    ['daily/notes', 'campus'],
  );
  assert.deepEqual(
    outputExports.findWikiBacklinks('people/teachers/fzm', pages, registry).map(page => page.slug),
    ['campus'],
  );
  assert.deepEqual(
    outputExports.findWikiBacklinks('campus', pages, registry).map(page => page.slug),
    ['daily/notes'],
  );
});

test('[per:xxx] 纯文本可以搜索，但不会被误判为反向链接', () => {
  const found = outputExports.searchWikiPages('[per:王子]', pages, registry).map(page => page.slug);
  assert.ok(found.includes('misc/text'));
  assert.ok(!outputExports.findWikiBacklinks('people/wz', pages, registry).some(page => page.slug === 'misc/text'));
});

test('没有独立教师页时，搜索仍按缩写区分教师，教师索引页则收集全部教师引用', () => {
  const teachers = [
    ...registry.teachers,
    { initials: 'qwl', name: '钱老师', pinyin: 'qianwenli', pinyinPrefix: 'qian', pinyinRestInitials: 'wenli', hyphenForm: 'qian-wenli', subject: '英语' },
  ];
  const genericRegistry = { ...registry, teachers };
  const genericPages = [
    { slug: 'people/teachers', title: '教师', content: '', frontmatter: {}, revision: 1, updated_at: 'a' },
    { slug: 'notes/math', title: '数学课', content: '[tch:fzm] 讲了数学。', frontmatter: {}, revision: 1, updated_at: 'a' },
    { slug: 'notes/english', title: '英语课', content: '[tch:qwl] 讲了英语。', frontmatter: {}, revision: 1, updated_at: 'a' },
  ];

  const found = Array.from(outputExports.searchWikiPages('fzm', genericPages, genericRegistry), page => page.slug);
  assert.deepEqual(found, ['notes/math']);
  assert.deepEqual(
    Array.from(outputExports.findWikiBacklinks('people/teachers', genericPages, genericRegistry), page => page.slug),
    ['notes/math', 'notes/english'],
  );
});

test('审核后的名称别名与重定向路径统一归入正式页面',()=>{
  const fixture=[...pages,{slug:'new/path',title:'正式页面',frontmatter:{aliases:['另外的名字'],redirects:['old/path']},content:'目标正文',revision:2,updated_at:'b'},{slug:'link-source',title:'引用',frontmatter:{},content:'[[另外的名字]] [[old/path]]',revision:1,updated_at:'b'}];
  const map=outputExports.buildWikiTitleSlugMap(fixture,registry);
  assert.equal(map['另外的名字'],'new/path');assert.equal(map['old/path'],'new/path');
  assert.equal(outputExports.searchWikiPages('另外的名字',fixture,registry)[0].slug,'new/path');
  assert.ok(outputExports.findWikiBacklinks('new/path',fixture,registry).some(x=>x.slug==='link-source'));
});

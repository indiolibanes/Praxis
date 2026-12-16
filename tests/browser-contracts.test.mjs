import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { transformSync } from 'esbuild';
import ts from 'typescript';

// The server and frozen consumers still need JavaScript. Compare executable statements
// after erasing types until the domain migration makes one shared TS source possible.
const sources = [
  'shared/praxis-handoff-core', 'shared/praxis-resume-assist',
  'src/limits-contract', 'src/mail-application-rules', 'src/mail-attachments',
  'src/mail-html', 'src/mail-link-contract', 'src/mail-providers',
  'src/watchdog/templates', 'web/praxis/watchdog-copy',
];
const read = path => readFileSync(path, 'utf8');
const erase = source => transformSync(source, {loader:'ts',target:'es2022',legalComments:'none'}).code;
test('portable browser modules retain the executable server and reference code', () => {
  for (const path of sources) {
    const name = path.split('/').at(-1);
    const js = read(path + '.mjs').replace("from './mail-providers.mjs'", "from './mail-providers'");
    assert.equal(erase(read('browser/' + name + '.ts')), erase(js), name);
  }
});

function declarations(source) {
  const file = ts.createSourceFile('module.ts',source,ts.ScriptTarget.ES2022,true);
  return new Map(file.statements.flatMap(node => {
    if (ts.isImportDeclaration(node) || ts.isTypeAliasDeclaration(node)) return [];
    const name = ts.isVariableStatement(node) ? node.declarationList.declarations[0].name : node.name;
    assert.ok(name);
    return [[name.text,erase(node.getText(file))]];
  }));
}
test('calendar and renewal calculations match the corresponding domain functions', () => {
  for (const name of ['model','finance']) {
    const domain = declarations(read('src/watchdog/' + name + '.mjs'));
    const browser = declarations(read('browser/' + name + '.ts'));
    assert.ok(browser.size > 0);
    for (const [key, code] of browser) {
      // The TS type guard returns a boolean even for an absent date.
      const expected = domain.get(key)?.replace('const within = (on) => on && on >= from && on <= to;',
        'const within = (on) => Boolean(on && on >= from && on <= to);');
      assert.equal(code, expected, key);
    }
  }
});

test('browser helper sources stay within the strict project', () => {
  const paths = readdirSync('browser', {recursive:true}).filter(path => path.endsWith('.ts'));
  const config = ts.getParsedCommandLineOfConfigFile('ui/tsconfig.json', {}, ts.sys);
  const project = ts.createProgram(config.fileNames, config.options);
  for (const path of paths) {
    const file = 'browser/' + path;
    assert.ok(project.getSourceFile(file), file);
    assert.doesNotMatch(read(file), /@ts-(?:ignore|nocheck|expect-error)|(?:[:<]|\bas)\s*any\b/, file);
  }
});

test('the classic service worker keeps generic notification text and focuses an existing subscription window', async () => {
  const handlers = {};
  const shown = [];
  const actions = [];
  const self = {
    addEventListener(name, listener) { handlers[name] = listener; },
    registration: { showNotification(title, options) { shown.push({title,...options}); } },
    location: {origin:'https://example.test'},
    clients: {
      matchAll: async () => [{url:'https://example.test/subscriptions?tab=timeline',focus:()=>actions.push('focus')}],
      openWindow: url => actions.push(url),
    },
  };
  runInNewContext(erase(read('web/praxis/watchdog-sw.ts')), { self, URL });
  let done;
  const waitUntil = promise => { done = promise; };
  for (const topic of ['private details', 'a'.repeat(32)]) {
    handlers.push({data:{json:()=>({topic})},waitUntil});
    await done;
  }
  assert.deepEqual(shown.map(x => x.tag), ['watchdog','a'.repeat(32)]);
  assert.ok(shown.every(x => x.body === 'Há um aviso de renovação na Praxis.' && x.icon === '/assets/praxis-192.png'));
  const click = () => handlers.notificationclick({notification:{close:()=>actions.push('close')},waitUntil});
  click();
  await done;
  self.clients.matchAll = async () => [];
  click();
  await done;
  assert.deepEqual(actions,['close','focus','close','https://example.test/subscriptions']);
});

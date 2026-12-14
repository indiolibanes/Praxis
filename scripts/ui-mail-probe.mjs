import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
export const hash = (x) => createHash('sha256').update(x).digest('hex');
export async function preview(cwd, run) {
  const proc = spawn(process.execPath, ['scripts/ui-preview.mjs', '--exit-with-parent'], {
    cwd,
    stdio: ['pipe', 'pipe', 'inherit'],
    env: { ...process.env, PRAXIS_PREVIEW_NOW: '2026-06-15T15:00:00Z' },
  });
  const lines = createInterface({ input: proc.stdout });
  try {
    const [url] = await once(lines, 'line', { signal: AbortSignal.timeout(15000) });
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
    return await run(url);
  } finally {
    lines.close();
    proc.kill();
  }
}
if (process.argv[1].endsWith('/ui-mail-probe.mjs')) {
  const [, , out, count, ...trees] = process.argv;
  await mkdir(out, { recursive: true });
  const b = await chromium.launch({ executablePath: process.env.PRAXIS_TEST_CHROMIUM });
  try {
    for (let i = 0; i < Number(count); i++)
      for (const width of [390, 1200])
        for (const tree of i % 2 ? [...trees].reverse() : trees)
          await preview(tree, async (origin) => {
            const page = await b.newPage({
              viewport: { width, height: 900 },
              reducedMotion: 'reduce',
              serviceWorkers: 'block',
            });
            await page.goto(origin + '/webmail');
            for (const name of ['empty', 'account']) {
              if (name === 'account') await page.locator('.mail-empty button').click();
              await page.locator(name === 'empty' ? '.mail-empty' : '.mail-provider-list').waitFor();
              await page.evaluate(() => document.fonts.ready);
              const data = await page.screenshot({ fullPage: true, animations: 'disabled' });
              await writeFile(out + '/' + hash(data) + '.png', data);
              console.log(i, width, tree, name, hash(data));
            }
            await page.close();
          });
  } finally {
    await b.close();
  }
}

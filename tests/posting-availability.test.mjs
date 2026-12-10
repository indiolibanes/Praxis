import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyJobPostings } from '../src/posting-availability.mjs';

test('posting verification requires a live provider record and refuses redirects and unknown hosts', async () => {
  const uuid = '00000000-0000-4000-8000-000000000001';
  const lever = 'https://jobs.lever.co/example/' + uuid;
  const gupy = id => 'https://example.gupy.io/jobs/' + id;
  const greenhouse = id => 'https://job-boards.greenhouse.io/example/jobs/' + id;
  const gupyPage = (id, endDate, link) => new Response(
    '<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify({props:{pageProps:{
      canonicalUrl:gupy(id),job:{id,status:'published',registerEndDate:endDate},
    }}}) + '</script>' + link, {headers:{'Content-Type':'text/html'}},
  );
  const apply = id => '<a href="/candidates/jobs/' + id + '/apply" data-testid="job-cta-link">Apply</a>';
  const replies = new Map([
    ['https://api.lever.co/v0/postings/example/' + uuid + '?mode=json',
      () => Response.json({id:uuid,hostedUrl:lever,applyUrl:lever + '/apply'})],
    ['https://boards-api.greenhouse.io/v1/boards/example/jobs/2',() => new Response(null,{status:404})],
    ['https://boards-api.greenhouse.io/v1/boards/example/jobs/3',() => Response.redirect('https://example.test/') ],
    ['https://boards-api.greenhouse.io/v1/boards/example/jobs/4',() => Response.json({id:5,title:'Another posting'})],
    [gupy(6),() => gupyPage(6,'2026-12-10',apply(6))],
    [gupy(7),() => gupyPage(7,'2026-12-08',apply(7))],
    [gupy(8),() => gupyPage(8,'2026-12-10','<p>Applications are closed</p>')],
  ]);
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push(url);
    assert.equal(options.redirect,'manual');
    return replies.get(url)();
  };
  const unsupported = ['https://example.gupy.io.example.test/jobs/9','https://example.gupy.io:1234/jobs/9',
    'https://jobs.lever.co/example/','https://remotive.com/remote/jobs/example-123'];
  const statuses = await verifyJobPostings(
    [lever,lever,greenhouse(2),greenhouse(3),greenhouse(4),gupy(6),gupy(7),gupy(8),...unsupported],
    {now:Date.parse('2026-12-10T02:00:00Z'),fetcher},
  );
  assert.deepEqual([...statuses.entries()].sort(),[
    [lever,'open'],[greenhouse(2),'inactive_posting'],[greenhouse(3),'unverified_posting'],
    [greenhouse(4),'unverified_posting'],[gupy(6),'open'],[gupy(7),'inactive_posting'],
    [gupy(8),'unverified_posting'],...unsupported.map(url => [url,'unverified_posting']),
  ].sort());
  assert.deepEqual(calls.sort(),[...replies.keys()].sort());
});

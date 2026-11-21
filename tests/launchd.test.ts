import { describe, expect, it } from 'vitest';
import { buildPlist, JOBS } from '../scripts/launchd';

const env = {
  node: '/usr/local/bin/node',
  repo: '/Users/example/find_my_something',
  dataDir: '/Users/example/find_my_something/data',
  claudeBin: '/Users/example/.local/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin',
};

describe('launchd plist', () => {
  it('crawl：絕對路徑、排程時間、log 路徑', () => {
    const xml = buildPlist(JOBS.find((j) => j.name === 'crawl')!, env);
    expect(xml).toContain('<string>local.find-my-something.crawl</string>');
    expect(xml).toContain('<string>/usr/local/bin/node</string><string>--import</string><string>tsx</string>');
    expect(xml).toContain('<key>StartCalendarInterval</key>');
    expect(xml).toContain('<key>FMS_CLAUDE_BIN</key><string>/Users/example/.local/bin/claude</string>');
    expect(xml).toContain('/data/logs/crawl.log');
    expect(xml).not.toContain('KeepAlive');
  });

  it('web：常駐、綁 127.0.0.1', () => {
    const xml = buildPlist(JOBS.find((j) => j.name === 'web')!, env);
    expect(xml).toContain('<key>KeepAlive</key><true/>');
    expect(xml).toContain('<string>127.0.0.1</string>');
  });

  it('跳脫 XML 特殊字元', () => {
    const xml = buildPlist(JOBS[0], { ...env, repo: '/tmp/a&b<c>' });
    expect(xml).toContain('/tmp/a&amp;b&lt;c&gt;');
  });
});

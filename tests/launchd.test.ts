import { describe, expect, it } from 'vitest';
import { buildPlist, LABEL } from '../scripts/launchd';

const env = {
  node: '/usr/local/bin/node',
  repo: '/Users/example/find_my_something',
  dataDir: '/Users/example/find_my_something/data',
  claudeBin: '/Users/example/.local/bin/claude',
  path: '/usr/local/bin:/usr/bin:/bin',
};

describe('launchd plist', () => {
  it('常駐 next start、綁 127.0.0.1、帶入絕對路徑', () => {
    const xml = buildPlist(env);
    expect(xml).toContain(`<string>${LABEL}</string>`);
    expect(xml).toContain('<string>/usr/local/bin/node</string><string>node_modules/next/dist/bin/next</string><string>start</string>');
    expect(xml).toContain('<string>127.0.0.1</string>');
    expect(xml).toContain('<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>'.replace('><key>KeepAlive', '>\n  <key>KeepAlive'));
    expect(xml).toContain('<key>FMS_CLAUDE_BIN</key><string>/Users/example/.local/bin/claude</string>');
    expect(xml).toContain('/data/logs/web.log');
  });

  it('跳脫 XML 特殊字元', () => {
    expect(buildPlist({ ...env, repo: '/tmp/a&b<c>' })).toContain('/tmp/a&amp;b&lt;c&gt;');
  });
});

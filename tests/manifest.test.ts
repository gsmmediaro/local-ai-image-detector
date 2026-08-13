import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const manifest = JSON.parse(readFileSync('public/manifest.json', 'utf8'));
describe('manifest privacy and CSP invariants', () => {
  it('is native MV3 with packaged workers and no remote scripts', () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.background.service_worker).not.toMatch(/^https?:/);
    expect(manifest.content_security_policy.extension_pages).toContain("script-src 'self'");
    expect(manifest.content_security_policy.extension_pages.split(/\s+/)).not.toContain("'unsafe-eval';");
    expect(manifest.content_security_policy.extension_pages).not.toMatch(/script-src[^;]*https?:/);
    expect(manifest.content_security_policy.extension_pages).toContain("object-src 'self'");
    expect(manifest.web_accessible_resources).toBeUndefined();
  });
  it('declares only local analysis permissions', () => {
    expect(manifest.permissions.sort()).toEqual(['activeTab', 'offscreen', 'storage']);
    expect(manifest.host_permissions.sort()).toEqual(['http://*/*', 'https://*/*']);
    expect(JSON.stringify(manifest)).not.toMatch(/nativeMessaging|downloads|cookies/);
  });
});

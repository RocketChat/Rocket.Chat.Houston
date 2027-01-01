import { build } from '../../../src/lib/presets/proxy';

describe('proxy preset', () => {
  it('defaults to one proxy hop', () => {
    const preset = build({});

    expect(preset.env.HTTP_FORWARDED_COUNT).toBe('1');
    expect(Object.keys(preset.services)).toHaveLength(1);
  });

  it('supports two proxy hops', () => {
    const preset = build({ hops: '2' });

    expect(preset.env.HTTP_FORWARDED_COUNT).toBe('2');
    expect(Object.keys(preset.services)).toHaveLength(2);
  });

  it('rejects invalid hop counts', () => {
    expect(() => build({ hops: '3' })).toThrow();
  });

  it('supports Docker only', () => {
    const preset = build({});

    expect(preset.topology).toBe('docker');
  });

  it('publishes through the proxy service', () => {
    const preset = build({});

    expect(preset.entryService).toBe('traefik');
    expect(preset.services.traefik).toBeDefined();
  });
});

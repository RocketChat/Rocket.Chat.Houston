/**
 * `lib/presets/multi-instance`: the transport between the instances and the load balancer's
 * stickiness, the two things customers run without and then file tickets about.
 */
import { build } from '../../../src/lib/presets/multi-instance';

function dynamicYml(params: Record<string, string>): string {
  const file = build(params).files.find(([path]) => path === 'traefik/dynamic.yml');
  return file?.[1] ?? '';
}

describe('the multi-instance transport and stickiness', () => {
  it('runs NATS and a sticky load balancer by default, recording nothing extra', () => {
    const pre = build({});
    expect(Object.keys(pre.services).sort()).toEqual(['nats', 'traefik']);
    expect(pre.dependsOn).toEqual(['nats']);
    expect(dynamicYml({})).toContain(
      '        sticky:\n          cookie:\n            name: rc_lb\n',
    );
    // Nothing recorded, so a workspace made before these options reads exactly as before.
    expect(pre.extra).toEqual({});
  });

  it('runs no NATS and has no instance wait for it with transport=none', () => {
    const pre = build({ transport: 'none' });
    expect(Object.keys(pre.services)).toEqual(['traefik']);
    expect(pre.dependsOn).toEqual([]);
    expect(pre.description).not.toContain('NATS');
    expect(pre.guides[0]?.summary).toContain('with no transporter between them');
    // The symptom, measured on a licensed 8.5.1: real time stays on the instance it began on.
    expect(pre.guides[0]?.know.join(' ')).toContain('only after a reload. That is the symptom');
    expect(pre.notes.join(' ')).toContain('transport=none: Rocket.Chat falls back');
  });

  it('says nothing about a missing transporter while NATS runs', () => {
    const pre = build({});
    expect(pre.guides[0]?.know.join(' ')).not.toContain('transport=none');
    expect(pre.notes.join(' ')).not.toContain('transport=none');
  });

  it('drops the sticky cookie with sticky=off and records it for the HTTPS edge', () => {
    expect(dynamicYml({ sticky: 'off' })).not.toContain('sticky');
    // The edge routes to each instance itself, so it has to be told too.
    expect(build({ sticky: 'off' }).extra).toEqual({ sticky: false });
  });

  it('documents both options, so --set accepts them and the GUI lists them', () => {
    expect(Object.keys(build({}).paramsHelp).sort()).toEqual(['instances', 'sticky', 'transport']);
  });

  it.each([
    ['transport', 'redis', 'nats, none'],
    ['sticky', 'maybe', 'on, off'],
  ])('refuses --set %s=%s naming the choices', (key, value, choices) => {
    expect(() => build({ [key]: value })).toThrow(
      `--set ${key}='${value}' expects one of: ${choices}`,
    );
  });
});

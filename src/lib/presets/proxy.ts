import { TRAEFIK_TAG } from '../config';
import { choiceParam, safeDump } from './common';
import { type Params, register } from './registry';
import { emptyPreset, type Preset } from './types';
import { guide } from './guides';

function dynamicConfig(url: string): string {
  return safeDump({
    http: {
      routers: {
        rocketchat: {
          rule: 'PathPrefix(`/`)',
          entryPoints: ['web'],
          service: 'rocketchat',
        },
      },
      services: {
        rocketchat: {
          loadBalancer: {
            servers: [{ url }],
          },
        },
      },
    },
  });
}

export function build(params: Params): Preset {
  const hops = choiceParam(params, 'hops', ['1', '2']);

  const services: Preset['services'] = {};
  const files: Preset['files'] = [];

  services.traefik = {
    image: `docker.io/traefik:${TRAEFIK_TAG}`,
    restart: 'unless-stopped',
    command: [
      '--entryPoints.web.address=:80',
      '--providers.file.filename=/etc/traefik/dynamic.yml',
    ],
    volumes: ['./proxy/outer.yml:/etc/traefik/dynamic.yml:ro'],
  };

  const target = hops === '2' ? 'http://127.0.0.1:18081' : 'http://rocketchat:3000';

  files.push(['proxy/outer.yml', dynamicConfig(target)]);

  if (hops === '2') {
    services['traefik-inner'] = {
      image: `docker.io/traefik:${TRAEFIK_TAG}`,
      restart: 'unless-stopped',
      network_mode: 'service:traefik',
      command: [
        '--entryPoints.web.address=127.0.0.1:18081',
        '--entryPoints.web.forwardedHeaders.trustedIPs=127.0.0.1/32',
        '--providers.file.filename=/etc/traefik/dynamic.yml',
      ],
      volumes: ['./proxy/inner.yml:/etc/traefik/dynamic.yml:ro'],
    };

    files.push(['proxy/inner.yml', dynamicConfig('http://rocketchat:3000')]);
  }

  return {
    ...emptyPreset('proxy'),
    description: 'Run Rocket.Chat behind one or two Traefik reverse proxies.',
    env: {
      HTTP_FORWARDED_COUNT: hops,
    },
    services,
    files,
    entryService: 'traefik',
    topology: 'docker',
    guides: [
      guide('proxy', {
        summary: `Rocket.Chat behind ${hops} Traefik proxy hop${hops === '1' ? '' : 's'}.`,
        steps: [
          'Open the workspace URL and sign in.',
          'Verify that the dashboard loads successfully.',
        ],
        know: [
          `HTTP_FORWARDED_COUNT is set to ${hops}.`,
          'Use --set hops=2 to run two reverse proxies.',
        ],
      }),
    ],
    source: 'built-in (dynamic)',
    paramsHelp: {
      hops: 'Number of reverse proxies (1 or 2, default 1)',
    },
  };
}

register('proxy', build);

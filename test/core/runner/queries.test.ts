import * as fs from 'node:fs';
import * as path from 'node:path';

import * as seam from '../../../src/seams/docker-cli';
import { Interrupted, SpawnFailure } from '../../../src/seams/exec';

import * as engine from '../../../src/core/runner/engine';
import * as queries from '../../../src/core/runner/queries';
import { metadata, writeRecord } from '../../../src/core/runner/record';
import { listRepros } from '../../../src/core/lifecycle/inspect';

/**
 * `engine` is mocked as a MODULE rather than spied on.
 *
 * swc emits an ES module's exports as non-configurable getters, so `jest.spyOn` on one of
 * these modules fails with "Cannot redefine property". That is the same constraint the
 * Kubernetes seam lives under -- emitted TypeScript cannot replace a module-local
 * binding, which is why `kube/exec.ts` puts its one injectable callable on an exported
 * OBJECT. Where there is no such object, the module is the seam.
 */
jest.mock('../../../src/core/runner/engine', () => ({
  ps: jest.fn(),
  compose: jest.fn(),
}));

jest.mock('../../../src/seams/docker-cli', () => {
  const store = new Map<string, unknown>();
  return {
    docker: jest.fn(),
    compose: jest.fn(),
    invalidateQueries: jest.fn(() => store.clear()),
    // The real memo, because "is it cached" is one of the questions here.
    cachedQuery: jest.fn(async (key: string, produce: () => Promise<unknown>) => {
      if (store.has(key)) return store.get(key);
      const value = await produce();
      store.set(key, value);
      return value;
    }),
  };
});

const dockerMock = seam.docker as jest.MockedFunction<typeof seam.docker>;
const psMock = engine.ps as jest.MockedFunction<typeof engine.ps>;
const composeMock = engine.compose as jest.MockedFunction<typeof engine.compose>;

function answer(overrides: Partial<Awaited<ReturnType<typeof seam.docker>>> = {}) {
  return { argv: ['docker'], exitCode: 0, signal: null, stdout: '', stderr: '', ...overrides };
}

beforeEach(() => {
  seam.invalidateQueries();
  dockerMock.mockResolvedValue(answer());
  psMock.mockResolvedValue('');
  composeMock.mockResolvedValue(answer());
});

describe('writer discovery before database operations', () => {
  it('rejects a failed container read even when stdout looks empty', async () => {
    composeMock.mockResolvedValue(answer({ exitCode: 46, stderr: 'permission denied' }));
    await expect(queries.runningWriterServices('w', ['rocketchat'])).rejects.toThrow(
      /could not inspect Rocket.Chat writers/u,
    );
  });

  it.each([
    'null',
    '[null]',
    'not-json',
    '{"Service":"rocketchat"}',
    '{"Service":"rocketchat","State":"paused"}',
  ])('rejects uncertain writer state %s', async (stdout) => {
    composeMock.mockResolvedValue(answer({ stdout }));
    await expect(queries.runningWriterServices('w', ['rocketchat'])).rejects.toThrow(
      /could not inspect Rocket.Chat writers/u,
    );
  });

  it('reads running and stopped writers from both Compose JSON formats', async () => {
    const rows = [
      { Service: 'rocketchat-1', State: 'running' },
      { Service: 'rocketchat-2', State: 'exited' },
    ];
    for (const stdout of [
      JSON.stringify(rows),
      rows.map((row) => JSON.stringify(row)).join('\n'),
    ]) {
      composeMock.mockResolvedValue(answer({ stdout }));
      expect(await queries.runningWriterServices('w', ['rocketchat-1', 'rocketchat-2'])).toEqual([
        'rocketchat-1',
      ]);
    }
  });
});

describe('"could not ask" is not "the answer is none"', () => {
  it('uses one cold service query for consistent list state and health', async () => {
    await writeRecord(
      'changing-list',
      metadata({
        name: 'changing-list',
        project: 'houston-changing-list',
        rootUrl: 'http://localhost:3301',
        hostPort: 3301,
        extra: { runtime: 'docker' },
      }),
    );
    let serviceReads = 0;
    dockerMock.mockImplementation(async (argv) => {
      if (argv[0] === 'ps') {
        serviceReads += 1;
        // A second independent daemon answer would observe the stack after a stop.
        const status = serviceReads === 1 ? 'Up 2 minutes (healthy)' : 'Exited (0) 1 second ago';
        await Promise.resolve();
        return answer({
          stdout:
            `houston-changing-list\trocketchat\t${status}\n` +
            `houston-changing-list\tmongodb\t${status}\n`,
        });
      }
      return answer({
        stdout: JSON.stringify([{ Name: 'houston-changing-list', Status: 'running(2)' }]),
      });
    });
    const rows = await listRepros();
    expect(serviceReads).toBe(1);
    expect(rows.find((row) => row.name === 'changing-list')).toMatchObject({
      state: 'running',
      health: 'healthy',
      degraded: '',
    });
  });

  it('returns null from projectStates when the query itself failed', async () => {
    // `prune` DELETES based on absence. Reading a failed query as "no projects" is how a
    // workspace that was merely unreachable gets reclaimed.
    dockerMock.mockResolvedValue(answer({ exitCode: 1 }));
    expect(await queries.projectStates()).toBeNull();

    seam.invalidateQueries();
    dockerMock.mockRejectedValue(new SpawnFailure(['docker'], new Error('gone')));
    expect(await queries.projectStates()).toBeNull();
  });

  it('returns an empty map when docker answered and there is nothing running', async () => {
    dockerMock.mockResolvedValue(answer({ stdout: '[]' }));
    expect(await queries.projectStates()).toEqual({});
  });

  it('returns null from rcContainerEnv when the container could not be inspected', async () => {
    // NULL, not {}: the caller reports drift by comparing two sets, so an empty one from
    // a failed read would report every recorded variable as missing.
    composeMock.mockResolvedValue(answer());
    expect(await queries.rcContainerEnv('x')).toBeNull();

    composeMock.mockResolvedValue(answer({ stdout: 'rocketchat\tabc\n' }));
    dockerMock.mockResolvedValue(answer({ exitCode: 1 }));
    expect(await queries.rcContainerEnv('x')).toBeNull();
  });

  it('reads the container environment into a map when it can', async () => {
    composeMock.mockResolvedValue(answer({ stdout: 'rocketchat\tabc\n' }));
    dockerMock.mockResolvedValue(
      answer({ stdout: '["ROOT_URL=http://x","MONGO_URL=mongodb://y"]' }),
    );
    expect(await queries.rcContainerEnv('x')).toEqual({
      ROOT_URL: 'http://x',
      MONGO_URL: 'mongodb://y',
    });
  });

  it('reads a variable named __proto__ as one of its own, as a dict does', async () => {
    // `out[key] = value` on a dict. Assigned on a plain object, `__proto__` hit
    // `Object.prototype`'s accessor and was dropped, so `houston env` reported an override
    // `env --set __proto__=x` had just applied as NOT RUNNING.
    composeMock.mockResolvedValue(answer({ stdout: 'rocketchat\tabc\n' }));
    dockerMock.mockResolvedValue(answer({ stdout: '["A=1","__proto__=x","constructor=c"]' }));
    const live = await queries.rcContainerEnv('x');
    expect(Object.entries(live ?? {})).toEqual([
      ['A', '1'],
      ['__proto__', 'x'],
      ['constructor', 'c'],
    ]);
    expect(Object.getPrototypeOf(live)).toBe(Object.prototype);
  });
});

describe('compose ls, in both of the shapes compose emits', () => {
  it('reads a JSON array', async () => {
    dockerMock.mockResolvedValue(
      answer({
        stdout:
          '[{"Name":"houston-a","Status":"running(3)"},{"Name":"houston-b","Status":"exited(2)"}]',
      }),
    );
    expect(await queries.projectStates()).toEqual({
      'houston-a': 'running(3)',
      'houston-b': 'exited(2)',
    });
  });

  it('reads NDJSON, which is what an older compose writes', async () => {
    dockerMock.mockResolvedValue(
      answer({
        stdout:
          '{"Name":"houston-a","ConfigFiles":"/a/docker-compose.yml"}\n{"Name":"houston-b","ConfigFiles":"/b/docker-compose.yml"}\n',
      }),
    );
    expect(await queries.projectConfigFiles()).toEqual({
      'houston-a': '/a/docker-compose.yml',
      'houston-b': '/b/docker-compose.yml',
    });
  });

  it("asks for one project's MongoDB volume, and keeps a failed ask apart from none", async () => {
    dockerMock.mockResolvedValue(answer({ stdout: 'houston-a_mongodb_data\n' }));
    expect(await queries.projectDataVolumes('houston-a')).toEqual(['houston-a_mongodb_data']);
    expect(dockerMock.mock.calls.at(-1)?.[0]).toEqual([
      'volume',
      'ls',
      '-q',
      '--filter',
      'label=com.docker.compose.project=houston-a',
      '--filter',
      'label=com.docker.compose.volume=mongodb_data',
    ]);
    dockerMock.mockResolvedValue(answer({ stdout: '' }));
    expect(await queries.projectDataVolumes('houston-a')).toEqual([]);
    dockerMock.mockResolvedValue(answer({ exitCode: 1, stderr: 'Cannot connect' }));
    expect(await queries.projectDataVolumes('houston-a')).toBeNull();
  });

  it('reads an answer of `null` as a query that failed, as earlier releases do', async () => {
    // Earlier releases parse `null` as no value, hand it back as-is and read it as "could
    // not ask" in the project states. Wrapped as `[null]` it reached `item.Name`
    // and `houston list` crashed with a stack; Go writes a nil slice as `null`.
    dockerMock.mockResolvedValue(answer({ stdout: 'null\n' }));
    expect(await queries.projectStates()).toBeNull();
    seam.invalidateQueries();
    expect(await queries.projectConfigFiles()).toBeNull();
    seam.invalidateQueries();
    dockerMock.mockResolvedValue(answer({ stdout: '{"Name":"houston-a","Status":"running(1)"}' }));
    expect(await queries.projectStates()).toEqual({ 'houston-a': 'running(1)' });
  });

  it('memoises the poll, so ten open tabs are one call', async () => {
    dockerMock.mockResolvedValue(
      answer({ stdout: '[{"Name":"houston-a","Status":"running(1)"}]' }),
    );
    await queries.projectStates();
    await queries.projectStates();
    expect(dockerMock).toHaveBeenCalledTimes(1);
  });
});

/**
 * Every row `compose ls` answers is asked as an object, as earlier releases ask it when they
 * read the project states and the project config files: what they answered for the same
 * docker output is what this is held to, recorded. This dropped the rows that were not
 * objects, so a WARN line on stdout before the array -- which the NDJSON reading takes as one
 * row that is a list -- read as no projects: every workspace looked down and `prune --yes`
 * deleted a running one, where earlier releases raise before anything is pruned.
 */
const RECORDED = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, '..', '..', 'fixtures', 'core', 'runner', 'queries.json'),
    'utf8',
  ),
) as { composeLsRows: unknown[] };

const LS_ANSWERS = [
  '[{"Name":"houston-a","Status":"running(3)","ConfigFiles":"/a/c.yml"}]',
  'WARN[0000] /x: the attribute version is obsolete\n[{"Name":"houston-alpha","Status":"running(2)"}]\n',
  '[1, "x", null]',
  '[{"Name":"houston-a","Status":"running(1)"}, 5]',
  '{"Name":"houston-a","Status":"running(1)"}',
  '{"Name":"houston-a"}\nnull\n',
  '[{"Name":"houston-a"}]\n[{"Name":"houston-b"}]\n',
  '[{"Name":["houston-a"]}]',
  '[{"Status":"running(2)"},{"Name":"houston-alpha"}]',
  'null',
  '',
  '5',
  'true',
  'NaN',
  '"ab"',
  '""',
  'garbage\n',
  '\u001c[{"Name":"houston-a","Status":"exited(1)"}]',
];

describe('compose ls rows, against the project states and config files earlier releases read', () => {
  it('asks every row as an object, and raises where earlier releases raise', async () => {
    const recorded = RECORDED.composeLsRows;
    const ask = async (fn: () => Promise<unknown>) => {
      try {
        return { value: await fn() };
      } catch (error) {
        return { error: `${(error as Error).name}: ${(error as Error).message}` };
      }
    };
    const ours: unknown[] = [];
    for (const stdout of LS_ANSWERS) {
      dockerMock.mockResolvedValue(answer({ stdout }));
      seam.invalidateQueries();
      const states = await ask(queries.projectStates);
      seam.invalidateQueries();
      ours.push({
        project_states: states,
        project_config_files: await ask(queries.projectConfigFiles),
      });
    }
    expect(ours).toEqual(recorded);
    expect(recorded[1]).toEqual({
      project_states: { error: 'TypeError: expected an object, got a list' },
      project_config_files: { error: 'TypeError: expected an object, got a list' },
    });
  });
});

/**
 * Which containers the restart count and the environment ask about: every running Rocket.Chat
 * service, in ONE `compose ps`, since a readiness wait asks on every tick. Earlier releases
 * asked `rocketchat`, else `rocketchat-1`, and never any other instance.
 */
describe('the Rocket.Chat containers the restart count and environment read', () => {
  it('asks compose once, and keeps only Rocket.Chat services', async () => {
    for (const [stdout, ids] of [
      ['mongodb\tm1\nrocketchat\tabc\n', ['abc']],
      ['rocketchat-1\tid1\nnats\tn1\nrocketchat-2\tid2\nrocketchat-lb\tlb\n', ['id1', 'id2']],
    ] as const) {
      composeMock.mockReset();
      composeMock.mockResolvedValue(answer({ stdout }));
      dockerMock.mockResolvedValue(answer({ stdout: '7\n' }));
      expect(await queries.rcRestartCount('w')).toBe(7);
      expect(composeMock.mock.calls).toEqual([
        ['w', ['ps', '--format', '{{.Service}}\t{{.ID}}'], { capture: true }],
      ]);
      expect(dockerMock.mock.calls.at(-1)?.[0].slice(3)).toEqual(ids);
    }
  });
});

describe('a multi-instance workspace', () => {
  // Only the first instance was asked, so a stale or crash-looping `rocketchat-2` looked
  // healthy: its restarts never reached the crash-loop check, and an env it did not run
  // never showed as drift.
  beforeEach(() => {
    composeMock.mockResolvedValue(
      answer({ stdout: 'mongodb\tm1\nrocketchat-1\tid1\nrocketchat-2\tid2\n' }),
    );
  });

  it('adds up the restarts of every instance', async () => {
    dockerMock.mockResolvedValue(answer({ stdout: '2\n5\n' }));
    expect(await queries.rcRestartCount('w')).toBe(7);
    expect(dockerMock.mock.calls.at(-1)?.[0]).toEqual([
      'inspect',
      '--format',
      '{{.RestartCount}}',
      'id1',
      'id2',
    ]);
  });

  it('shows a restart during a load test when another instance restarted more before it', async () => {
    // A load test subtracts the count before from the count after. Taking the largest gave
    // 3 before (rocketchat-2) and 3 after while rocketchat-1 restarted twice: no warning.
    dockerMock.mockResolvedValueOnce(answer({ stdout: '0\n3\n' }));
    const before = await queries.rcRestartCount('w');
    dockerMock.mockResolvedValueOnce(answer({ stdout: '2\n3\n' }));
    expect((await queries.rcRestartCount('w')) - before).toBe(2);
  });

  it('calls a variable live only where every instance runs it with that value', async () => {
    dockerMock.mockResolvedValue(answer({ stdout: '["A=1","B=2","C=3"]\n["A=1","B=old"]\n' }));
    expect(await queries.rcContainerEnv('w')).toEqual({ A: '1' });
  });

  it('lists the workspace as degraded while one instance is stopped', async () => {
    await writeRecord(
      'pair',
      metadata({
        name: 'pair',
        project: 'houston-pair',
        rootUrl: 'http://localhost:3302',
        hostPort: 3302,
        extra: { runtime: 'docker' },
      }),
    );
    dockerMock.mockImplementation(async (argv) =>
      argv[0] === 'ps'
        ? answer({
            stdout:
              'houston-pair\tmongodb\tUp 1 hour\n' +
              'houston-pair\trocketchat-1\tUp 1 hour (healthy)\n' +
              'houston-pair\trocketchat-2\tExited (0) 2 minutes ago\n',
          })
        : answer({ stdout: JSON.stringify([{ Name: 'houston-pair', Status: 'running(2)' }]) }),
    );
    expect((await listRepros()).find((row) => row.name === 'pair')).toMatchObject({
      state: 'running',
      health: 'degraded',
      degraded: 'rocketchat-2 is exited',
    });
  });

  it('reads instances waiting for the first one as starting, not degraded', async () => {
    // rocketchat-2..N sit in Created until rocketchat-1 is healthy, so every boot read
    // "degraded". One that is restarting is still said.
    for (const [name, port] of [
      ['boot', 3303],
      ['crash', 3304],
    ] as const) {
      await writeRecord(
        name,
        metadata({
          name,
          project: `houston-${name}`,
          rootUrl: `http://localhost:${String(port)}`,
          hostPort: port,
          extra: { runtime: 'docker' },
        }),
      );
    }
    const booting = (project: string, second: string) =>
      `${project}\tmongodb\tUp 1 minute (healthy)\n` +
      `${project}\trocketchat-1\tUp 20 seconds (health: starting)\n` +
      `${project}\trocketchat-2\t${second}\n`;
    dockerMock.mockImplementation(async (argv) =>
      argv[0] === 'ps'
        ? answer({
            stdout:
              booting('houston-boot', 'Created') +
              booting('houston-crash', 'Restarting (1) 3 seconds ago'),
          })
        : answer({
            stdout: JSON.stringify([
              { Name: 'houston-boot', Status: 'running(2)' },
              { Name: 'houston-crash', Status: 'running(2)' },
            ]),
          }),
    );
    const rows = await listRepros();
    expect(rows.find((row) => row.name === 'boot')?.degraded).toBe('');
    expect(rows.find((row) => row.name === 'crash')?.degraded).toBe('rocketchat-2 is restarting');
  });
});

describe('what the dashboard reads', () => {
  it('keeps every service, not just Rocket.Chat', async () => {
    // Keeping only the rocketchat line is why a repro whose MONGODB had exited reported
    // running and healthy: both were derived from a container that serves /api/info
    // perfectly well with no database behind it.
    dockerMock.mockResolvedValue(
      answer({
        stdout:
          'houston-a\trocketchat\tUp 2 hours (healthy)\nhouston-a\tmongodb\tExited (1)\nhouston-b\trocketchat-1\tUp 5 minutes\n',
      }),
    );
    expect(await queries.servicesByProject()).toEqual({
      'houston-a': { rocketchat: 'Up 2 hours (healthy)', mongodb: 'Exited (1)' },
      'houston-b': { 'rocketchat-1': 'Up 5 minutes' },
    });
    expect(await queries.rcStatusByProject()).toEqual({
      'houston-a': 'Up 2 hours (healthy)',
      'houston-b': 'Up 5 minutes',
    });
  });

  it('answers with an empty map when docker could not be asked', async () => {
    dockerMock.mockRejectedValue(new SpawnFailure(['docker'], new Error('gone')));
    expect(await queries.servicesByProjectUncached()).toEqual({});
  });

  it('reads the first Rocket.Chat instance for a coarse state', async () => {
    psMock.mockResolvedValue('mongodb\trunning\tUp\nrocketchat-1\texited\tExited\n');
    expect(await queries.rcState('x')).toBe('exited');
    psMock.mockResolvedValue('mongodb\trunning\tUp\n');
    expect(await queries.rcState('x')).toBe('absent');
  });

  it('lets a Ctrl-C through, which the launch-failure handler does not catch', async () => {
    // Caught, a Ctrl-C in `docker inspect` during `backup`'s wait for Rocket.Chat was a count
    // of 0 and one more `still booting` line.
    composeMock.mockResolvedValue(answer({ stdout: 'rocketchat\tabc\n' }));
    dockerMock.mockRejectedValue(new Interrupted());
    await expect(queries.rcRestartCount('x')).rejects.toBeInstanceOf(Interrupted);
  });

  it('counts restarts, and calls an unreadable count zero', async () => {
    composeMock.mockResolvedValue(answer({ stdout: 'rocketchat\tabc\n' }));
    dockerMock.mockResolvedValue(answer({ stdout: '7\n' }));
    expect(await queries.rcRestartCount('x')).toBe(7);
    dockerMock.mockResolvedValue(answer({ stdout: 'not a number' }));
    expect(await queries.rcRestartCount('x')).toBe(0);
  });
});

describe('volumes', () => {
  it('removes them under the RECORDED project name, and treats gone as removed', async () => {
    await writeRecord('vols', metadata({ name: 'vols', project: 'rc-repro-vols' }));
    dockerMock
      .mockResolvedValueOnce(answer())
      .mockResolvedValueOnce(answer({ exitCode: 1, stderr: 'Error: no such volume: x' }))
      .mockResolvedValueOnce(answer({ exitCode: 1, stderr: 'Error: volume is in use' }));

    expect(await queries.removeVolumes('vols', ['mongo', 'gone', 'busy'])).toEqual([
      'rc-repro-vols_busy',
    ]);
    expect(dockerMock.mock.calls.map((call) => call[0][2])).toEqual([
      'rc-repro-vols_mongo',
      'rc-repro-vols_gone',
      'rc-repro-vols_busy',
    ]);
  });
});

describe('stats', () => {
  it('asks for nothing when there is nothing to ask about', async () => {
    expect(await queries.dockerStats([])).toBe('');
    expect(dockerMock).not.toHaveBeenCalled();
  });

  it('returns an empty sample rather than stranding the sampler', async () => {
    dockerMock.mockRejectedValue(new SpawnFailure(['docker'], new Error('wedged')));
    expect(await queries.dockerStats(['abc'])).toBe('');
  });
});

describe('the queries behind the GUI poll', () => {
  it('calls a workspace with no Rocket.Chat container zero restarts, and does not ask', async () => {
    composeMock.mockResolvedValue(answer());
    expect(await queries.rcRestartCount('x')).toBe(0);
    expect(dockerMock).not.toHaveBeenCalled();
  });

  it('degrades on a wedged daemon instead of raising, and bounds every call', async () => {
    // A wedged daemon must degrade, not park a worker forever: `dockerAvailable` can pass
    // and the NEXT call still hang, and these run on the dashboard's 4 s poll. Each has a
    // documented "could not ask docker" value -- they just have to reach it.
    composeMock.mockResolvedValue(answer({ stdout: 'rocketchat\tabc\n' }));
    for (const failure of [
      new SpawnFailure(['docker'], new Error('timed out')),
      new SpawnFailure(['docker'], new Error('spawn docker ENOENT')),
      new Error('no fork'),
    ]) {
      seam.invalidateQueries();
      dockerMock.mockReset();
      dockerMock.mockRejectedValue(failure);
      expect(await queries.composeLs()).toBeNull(); // null = "could not ask"
      expect(await queries.projectStates()).toBeNull(); // prune refuses on null
      expect(await queries.rcStatusByProject()).toEqual({});
      expect(await queries.rcRestartCount('x')).toBe(0);
    }

    // And every one of them passes a timeout, so the hang cannot happen at all.
    seam.invalidateQueries();
    dockerMock.mockReset();
    dockerMock.mockResolvedValue(answer({ exitCode: 1 }));
    await queries.composeLs();
    await queries.rcStatusByProject();
    await queries.rcRestartCount('x');
    const timeouts = dockerMock.mock.calls.map((call) => call[1]?.timeoutMs);
    expect(timeouts.length).toBeGreaterThanOrEqual(3);
    for (const timeout of timeouts) expect(timeout).toEqual(expect.any(Number));
  });
});

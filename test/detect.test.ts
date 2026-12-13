import { describe, expect, it } from 'vitest';
import {
  commitDays,
  detectDescription,
  detectName,
  detectTech,
  detectType,
  findGodotProject,
  iconCandidates,
  isTemplateNow,
  parseGodot,
  parsePackageJson,
  readmeSummary,
  readmeTitle,
  setJsonString,
  titleFromSlug,
} from '../src/shared/detect';

const godot = `; Engine configuration file.
config_version=5

[application]

config/name="Chronos Settlement"
config/description="A pixel-art town builder."
run/main_scene="res://main.tscn"
config/features=PackedStringArray("4.7", "C#", "GL Compatibility")
config/icon="res://icon.png"

[dotnet]

project/assembly_name="Chronos"
`;

const legendsPkg = JSON.stringify({
  name: 'legends-of-the-fall',
  productName: 'Legends of the Last Keep',
  version: '0.742.0',
  description: 'A King God Castle style auto-battler on an FF Tactics height grid.',
  dependencies: { '@capacitor/core': '^7', 'pixi.js': '^8' },
  devDependencies: { typescript: '^5' },
});

const keystoneReadme = `# Keystone

One place to run a reconstruction job end to end: Homebase, Gmail, CompanyCam and DocuSketch behind a Claude agent
that uses the **forefront-estimate** skill for all estimating. This is phase 1: a command-line tool.

\`\`\`
npm run app
\`\`\`
`;

describe('reading a repo', () => {
  it('reads project.godot', () => {
    expect(parseGodot(godot)).toEqual({ name: 'Chronos Settlement', description: 'A pixel-art town builder.', icon: 'res://icon.png', version: '4.7', csharp: true });
    expect(parseGodot('[application]\r\nconfig/name="SCRAPFALL"\r\nconfig/features=PackedStringArray("4.5", "GL Compatibility")\r\n')).toMatchObject({
      name: 'SCRAPFALL',
      version: '4.5',
      csharp: false,
    });
  });

  it('uses productName, never the package slug, as a title', () => {
    expect(parsePackageJson(legendsPkg)?.title).toBe('Legends of the Last Keep');
    expect(parsePackageJson('{"name":"forefront-hub"}')?.title).toBeUndefined();
    expect(parsePackageJson('not json')).toBeNull();
  });

  it('reads a README title and first paragraph', () => {
    expect(readmeTitle(keystoneReadme)).toBe('Keystone');
    expect(readmeTitle('Intro\n\n# **My [Game](x)** #\n')).toBe('My Game');
    expect(readmeSummary(keystoneReadme)).toBe(
      'One place to run a reconstruction job end to end: Homebase, Gmail, CompanyCam and DocuSketch behind a Claude agent that uses the forefront-estimate skill for all estimating. This is phase 1: a command-line tool.',
    );
    expect(readmeSummary('# T\n\n[![ci](b)](c)\n\nShort one.\n')).toBe('Short one.');
    expect(readmeSummary('# Only a title\n')).toBeUndefined();
  });

  it('names, describes and labels each kind of project', () => {
    const chronos = { godot: parseGodot(godot), paths: ['game/project.godot', 'src/Town.cs'] };
    expect(detectName(chronos)).toBe('Chronos Settlement');
    expect(detectTech(chronos)).toEqual(['Godot 4.7', 'C#']);
    expect(detectType(chronos)).toBe('game');

    const legends = { pkg: parsePackageJson(legendsPkg), readme: '# Legends of the Last Keep\n\nAn auto-battler.\n', paths: [] };
    expect(detectName(legends)).toBe('Legends of the Last Keep');
    expect(detectDescription(legends)).toBe('An auto-battler.');
    expect(detectTech(legends)).toEqual(['Capacitor', 'PixiJS', 'TypeScript']);
    expect(detectType(legends)).toBe('game');

    const keystone = { pkg: parsePackageJson('{"name":"forefront-hub","dependencies":{"@anthropic-ai/claude-agent-sdk":"1"}}'), readme: keystoneReadme, paths: [] };
    expect(detectName(keystone)).toBe('Keystone');
    expect(detectTech(keystone)).toEqual(['Claude API', 'JavaScript']);
    expect(detectType(keystone)).toBe('app');
  });

  it('picks the project icon over samples and helper images', () => {
    const legends = [
      'art-source/icon/icon-background.png',
      'art-source/icon/icon-foreground.png',
      'art-source/icon/icon-full.png',
      'art-source/spell-fx/h-kings/originals/icons.png',
      'docs/samples/art-wire-5/icons.png',
      'docs/store/icon-512.png',
      'node_modules/x/icon.png',
    ];
    const got = iconCandidates(legends);
    expect(got.slice(0, 2).sort()).toEqual(['art-source/icon/icon-full.png', 'docs/store/icon-512.png']);
    expect(got).not.toContain('docs/samples/art-wire-5/icons.png');
    expect(got).not.toContain('node_modules/x/icon.png');
    expect(got.indexOf('art-source/icon/icon-background.png')).toBeGreaterThan(1);

    expect(iconCandidates(['docs/notes/icons.png', 'game/icon.png', 'game/project.godot'], { godotIcon: 'res://icon.png', godotDir: 'game' })[0]).toBe('game/icon.png');
    expect(iconCandidates(['icon.svg', 'icon.svg.import', 'assets/logo.png'], { explicit: 'assets/logo.png' })).toEqual(['assets/logo.png', 'icon.svg']);
    expect(findGodotProject(['addons/x/project.godot', 'game/project.godot'])).toBe('game/project.godot');
  });

  it('knows the template status and the default name', () => {
    expect(isTemplateNow('Registered with Zombie Mafia Studios. Write where things stand here.')).toBe(true);
    expect(isTemplateNow('Registered with Zombie Goat Studio. Write where things stand here.')).toBe(true);
    expect(isTemplateNow(null)).toBe(true);
    expect(isTemplateNow('Playtest build')).toBe(false);
    expect(titleFromSlug('chronos-godot')).toBe('Chronos godot');
  });

  it('counts commits per day, oldest first', () => {
    const now = new Date(2026, 11, 11, 15, 0);
    const d = (day: number, h = 12) => new Date(2026, 11, day, h).toISOString();
    const days = commitDays([d(11), d(11, 1), d(10), d(28 - 30 + 30)], now, 3);
    expect(days).toEqual([0, 1, 2]);
    expect(commitDays([d(1), 'nonsense'], now, 3)).toEqual([0, 0, 0]);
  });
});

describe('setJsonString', () => {
  const pj = '{\r\n  "id": "chronos-godot",\r\n  "name": "Chronos godot",\r\n  "type": "game",\r\n  "links": []\r\n}\r\n';

  it('changes only the field line, keeping CRLF', () => {
    const out = setJsonString(pj, 'name', 'Chronos "Settlement"');
    expect(out).toBe(pj.replace('"Chronos godot"', '"Chronos \\"Settlement\\""'));
    expect(JSON.parse(out).name).toBe('Chronos "Settlement"');
    expect(setJsonString(pj, 'name', 'Chronos godot')).toBe(pj);
  });

  it('adds a missing field after id', () => {
    const out = setJsonString(pj, 'icon', 'game/icon.png');
    expect(out.split('\r\n')[2]).toBe('  "icon": "game/icon.png",');
    expect(JSON.parse(out)).toMatchObject({ id: 'chronos-godot', icon: 'game/icon.png' });
    const last = setJsonString('{\n  "id": "x"\n}\n', 'name', 'X');
    expect(JSON.parse(last)).toEqual({ id: 'x', name: 'X' });
    expect(JSON.parse(setJsonString('{\n}\n', 'name', 'X'))).toEqual({ name: 'X' });
  });
});

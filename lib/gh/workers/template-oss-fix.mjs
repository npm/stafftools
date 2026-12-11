import semver from 'semver'
import { clone, commit, getPkg, getRemotePkg } from './_common.mjs'

export const type = 'template-oss'

export const filter = [
  `title: '@npmcli/template-oss'`,
  (item, _, __, opts) => {
    if (opts.argv.author && !opts.argv.author.includes(item.commitAuthor)) {
      return false
    }
    if (opts.argv.statusIgnore?.includes(item.status)) {
      return false
    }
    return true
  },
]

export const args = {
  desc: 'Fix failing template-oss pull requests',
  builder: (yargs) =>
    yargs.options({
      message: {
        demand: true,
        default: 'postinstall for dependabot template-oss PR',
        desc: 'Commit message to be used for template oss changes, with out the `<TYPE>:` prefix',
      },
      author: {
        default: ['npm-cli-bot', 'dependabot[bot]'],
        type: 'array',
        desc: 'Only fix PRs if the latest commit is this author',
        coerce: (v) =>
          !v.length || v[0] === 'null' || v[0] === 'false' || v[0] === 'ANY'
            ? null
            : v,
      },
      statusIgnore: {
        default: ['SUCCESS', 'PENDING'],
        type: 'array',
        desc: 'Skip PRs if the latest commit has this status',
        coerce: (v) =>
          !v.length || v[0] === 'null' || v[0] === 'false' || v[0] === 'ANY'
            ? null
            : v,
      },
    }),
}

export default [
  clone,
  () => ['git', ['fetch']],
  ({ item }) => ['gh', ['pr', 'checkout', item.number, '--force']],
  () => ['git', ['clean', '-fd']],
  ({ run, state, argv }) => {
    // undo any commits applying template-oss changes
    let message = run('git', ['log', '-1', '--pretty=%B'])
    if (message.includes(argv.message)) {
      run('git', ['reset', '--hard', 'HEAD~1'])
      message = run('git', ['log', '-1', '--pretty=%B'])
    }

    state.message = message
    state.currentVersion = run(...getPkg()).devDependencies?.[
      '@npmcli/template-oss'
    ]
  },
  ({ run }) => [
    'npm',
    [
      'install',
      '@npmcli/template-oss@latest',
      run(...getPkg()).workspaces ? '--workspaces' : '',
      '--include-workspace-root',
      '--save-exact',
      '-D',
      '--ignore-scripts',
    ],
  ],
  ({ state, run }) => {
    const updateVersion = run(...getPkg()).devDependencies[
      '@npmcli/template-oss'
    ]
    state.replaceVersion = (str) =>
      str.replace(
        new RegExp(state.currentVersion.replace(/\./, '\\.'), 'g'),
        updateVersion
      )
  },
  ({ state }) =>
    commit({
      argv: { amend: true, message: state.replaceVersion(state.message) },
    }),
  () => [
    'npm',
    ['run', 'template-oss-apply'],
    {
      status: ({ status, output }) =>
        status === 1 && output.includes('Missing script:') && 0,
    },
  ],
  ({ result, item }) => {
    if (result.output.includes('Missing script:')) {
      return [
        'node',
        ['./node_modules/.bin/template-oss-apply', '--force'],
        {
          env: {
            npm_config_local_prefix: item.repoDir,
          },
        },
      ]
    }
  },
  ({ item, run, argv }) => {
    const pkg = run(...getPkg())
    const updateEngines = run(...getPkg()).engines?.node
    const baseEngines = run(...getRemotePkg({ item, ref: item.baseRef }))
      .engines?.node

    const isBreaking =
      updateEngines &&
      (!baseEngines || !semver.subset(baseEngines, updateEngines))

    const commitType = isBreaking ? 'feat!:' : 'chore:'
    const footer = isBreaking
      ? `\n\nBREAKING CHANGE: ` +
        `\`${pkg.name}\` is now compatible with the ` +
        `following semver range for node: \`${updateEngines}\``
      : ''

    argv.message = `${commitType} ${argv.message}${footer}`
  },
  commit,
  () => [
    'npm',
    ['run', 'postlint'],
    {
      status: ({ status, output }) =>
        status === 1 && output.includes('@npmcli/eslint-config') && 0,
    },
  ],
  ({ result }) => {
    if (result.output.includes('@npmcli/eslint-config')) {
      return ['npm', ['i', '@npmcli/eslint-config@latest', '--save-dev']]
    }
  },
  () => commit({ argv: { amend: true, message: null } }),
  ({ run, item }) => {
    // a locally configured registry (eg a private mirror) can end up in the
    // lockfile, refuse to push anything that is not the public registry
    const added = run('git', [
      'diff',
      `origin/${item.baseRef}...HEAD`,
      '--',
      'package-lock.json',
      'npm-shrinkwrap.json',
    ])
      .split('\n')
      .filter(
        (l) =>
          /^\+\s*"resolved": "https?:\/\//.test(l) &&
          !l.includes('"https://registry.npmjs.org/')
      )
    if (added.length) {
      throw new Error(
        `Lockfile has ${added.length} resolved URL(s) outside ` +
          'https://registry.npmjs.org/, not pushing'
      )
    }
  },
  ({ state, item }) => [
    'gh',
    ['pr', 'edit', '--title', `"${state.replaceVersion(item.title)}"`],
  ],
  () => ['git', ['push', '--force-with-lease']],
]

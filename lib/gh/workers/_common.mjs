import { mkdirSync } from 'fs'
import { flow } from 'lodash-es'

export const mkdirp = ({ argv, item }) => [
  () => {
    if (!argv.dryRun) {
      mkdirSync(item.repoDir, { recursive: true })
    }
  },
]

export const clone = ({ argv, item }) => [
  mkdirp({ argv, item }),
  [
    'gh',
    // template-oss will use upstream over origin, so we supply an alternate remote name for forked repos
    ['repo', 'clone', `${item.owner}/${item.name}`, '-u', 'parent'],
    {
      cwd: item.ownerDir,
      status: ({ status, output }) =>
        status === 1 && output.includes('already exists') && 0,
    },
  ],
  // choose the forked repo as the default, for operations like template-oss-fix
  // See https://github.com/cli/cli/issues/9261#issuecomment-2193936803
  ['gh',
    ['repo', 'set-default', `${item.owner}/${item.name}`],
  ],
]

export const checkout = ({ argv }) => [
  ['git', ['remote', 'show', argv.remote]],
  ({ result, state }) => {
    const [, defaultBranch = ''] =
      result.output.match(/HEAD branch:(.*)/i) || []
    state.defaultBranch = defaultBranch.trim()
    return ['git', ['checkout', state.defaultBranch]]
  },
]

export const commit = ({ argv }) => [
  ['git', ['add', '.']],
  [
    'git',
    [
      'commit',
      '-a',
      ...(argv.amend
        ? ['--amend', ...(!argv.message ? ['--no-edit'] : [])]
        : []),
      // pass the message on stdin so it is not mangled by the shell
      // (cmd.exe truncates args at newlines and expands %VAR%, sh expands $)
      ...(argv.message ? ['-F', '-'] : []),
    ],
    {
      ...(argv.message ? { input: argv.message } : {}),
      status: ({ status, output }) =>
        status === 1 && output.includes('nothing to commit') && 0,
    },
  ],
]

export const op = ({ argv }) =>
  // A special string for otp will attempt to run the 1Password
  // cli to get the otp for an item named "npm"
  ['1p', 'op'].includes(argv.otp?.toLowerCase())
    ? ['op', ['item', 'get', 'npm', '--otp']]
    : ['echo', [argv.otp]]

export const publish = ({ argv }) => [
  op({ argv }),
  ({ result }) => ['npm', ['publish', `--otp=${result.output}`]],
]

export const getPkg = () => [
  'node',
  [
    '-e',
    `"process.stdout.write(require('fs').readFileSync('package.json','utf8'))"`,
  ],
  { parse: (r) => safeJSONParse(r) ?? {} },
]

export const ghApi = (...args) => [
  'gh',
  ['api', ...args],
  {
    parse: (r) => safeJSONParse(r),
  },
]

export const getRemotePkg = ({ item, ref }) => {
  const parts = ghApi(
    `/repos/${item.owner}/${item.name}/contents/package.json${
      ref ? `?ref=${ref}` : ''
    }`
  )
  const opts = parts.pop()
  return [
    ...parts,
    {
      ...opts,
      parse: flow(opts.parse, (result) =>
        result?.content
          ? safeJSONParse(
              Buffer.from(result.content, 'base64').toString('utf-8')
            )
          : null
      ),
    },
  ]
}

export const safeJSONParse = (r) => {
  try {
    return JSON.parse(r)
  } catch {
    return null
  }
}

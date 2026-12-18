import t from 'tap'
import review from '../lib/gh/workers/review.mjs'

t.test('review worker passes repo without shell quotes', (t) => {
  const [command, args] = review[0]({
    item: {
      number: 116,
      nameWithOwner: 'npm/unique-filename',
    },
    argv: {
      approve: true,
    },
  })

  t.equal(command, 'gh')
  t.same(args, [
    'pr',
    'review',
    116,
    '--repo=npm/unique-filename',
    '--approve',
  ])
  t.end()
})

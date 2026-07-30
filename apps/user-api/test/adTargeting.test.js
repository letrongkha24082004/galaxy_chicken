const test = require('node:test')
const assert = require('node:assert/strict')
const {
  ageAt,
  matchesTargetAudience,
  parseTargetAudience
} = require('../src/services/adTargeting')

test('ad targeting parses valid JSON and rejects malformed JSON', () => {
  assert.deepEqual(parseTargetAudience('{"ageMin":18,"gender":"female","locations":[" Hà Nội "]}'), {
    valid: true,
    ageMin: 18,
    ageMax: null,
    gender: 'female',
    locations: ['hà nội']
  })
  assert.equal(parseTargetAudience('{').valid, false)
})

test('ad targeting calculates age against the actual birthday', () => {
  const now = new Date('2026-07-29T12:00:00Z')
  assert.equal(ageAt('2000-07-29', now), 26)
  assert.equal(ageAt('2000-07-30', now), 25)
})

test('ad targeting matches age, gender, and normalized location', () => {
  const now = new Date('2026-07-29T12:00:00Z')
  const audience = JSON.stringify({
    ageMin: 18,
    ageMax: 30,
    gender: 'female',
    locations: ['Hà Nội']
  })
  assert.equal(matchesTargetAudience(audience, {
    DateOfBirth: '2000-07-29',
    Gender: 'FEMALE',
    Location: ' hà nội '
  }, now), true)
  assert.equal(matchesTargetAudience(audience, {
    DateOfBirth: '2000-07-29',
    Gender: 'male',
    Location: 'Hà Nội'
  }, now), false)
  assert.equal(matchesTargetAudience(audience, {
    DateOfBirth: null,
    Gender: 'female',
    Location: 'Hà Nội'
  }, now), false)
})

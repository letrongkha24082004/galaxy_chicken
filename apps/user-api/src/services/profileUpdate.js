const PROFILE_FIELD_DEFINITIONS = Object.freeze({
  fullName: { column: 'FullName', nullable: false },
  bio: { column: 'Bio', nullable: true },
  location: { column: 'Location', nullable: true },
  website: { column: 'Website', nullable: true },
  dateOfBirth: { column: 'DateOfBirth', nullable: true },
  gender: { column: 'Gender', nullable: true },
  phone: { column: 'Phone', nullable: true },
  workplace: { column: 'Workplace', nullable: true },
  education: { column: 'Education', nullable: true }
})

class ProfileUpdateError extends Error {}

const normalizeProfilePatch = (body) => {
  const source = body && typeof body === 'object' ? body : {}
  const updates = []

  for (const [field, definition] of Object.entries(PROFILE_FIELD_DEFINITIONS)) {
    if (!Object.prototype.hasOwnProperty.call(source, field)) continue

    let value = source[field]
    if (definition.nullable && (value === null || value === '')) {
      value = null
    }
    if (!definition.nullable && (typeof value !== 'string' || !value.trim())) {
      throw new ProfileUpdateError(`${field} must not be empty`)
    }

    updates.push({
      field,
      column: definition.column,
      value
    })
  }

  return updates
}

module.exports = {
  PROFILE_FIELD_DEFINITIONS,
  ProfileUpdateError,
  normalizeProfilePatch
}

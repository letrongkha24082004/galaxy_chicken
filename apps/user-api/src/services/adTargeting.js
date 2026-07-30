const parseTargetAudience = (rawAudience) => {
  if (rawAudience == null || rawAudience === '') {
    return { valid: true, ageMin: null, ageMax: null, gender: 'all', locations: [] }
  }

  let audience = rawAudience
  if (typeof rawAudience === 'string') {
    try {
      audience = JSON.parse(rawAudience)
    } catch {
      return { valid: false }
    }
  }
  if (!audience || typeof audience !== 'object' || Array.isArray(audience)) {
    return { valid: false }
  }

  const numberOrNull = (value) => {
    if (value == null || value === '') return null
    const number = Number(value)
    return Number.isFinite(number) ? number : null
  }
  const gender = String(audience.gender || 'all').trim().toLowerCase()
  const locations = Array.isArray(audience.locations)
    ? audience.locations
      .map((location) => String(location).trim().toLowerCase())
      .filter(Boolean)
    : []

  return {
    valid: true,
    ageMin: numberOrNull(audience.ageMin),
    ageMax: numberOrNull(audience.ageMax),
    gender: ['male', 'female'].includes(gender) ? gender : 'all',
    locations
  }
}

const ageAt = (dateOfBirth, now = new Date()) => {
  if (!dateOfBirth) return null
  const birthDate = new Date(dateOfBirth)
  if (Number.isNaN(birthDate.getTime()) || birthDate > now) return null

  let age = now.getUTCFullYear() - birthDate.getUTCFullYear()
  const beforeBirthday =
    now.getUTCMonth() < birthDate.getUTCMonth() ||
    (now.getUTCMonth() === birthDate.getUTCMonth() &&
      now.getUTCDate() < birthDate.getUTCDate())
  if (beforeBirthday) age -= 1
  return age
}

const matchesTargetAudience = (rawAudience, viewer, now = new Date()) => {
  const audience = parseTargetAudience(rawAudience)
  if (!audience.valid) return false

  if (audience.ageMin != null || audience.ageMax != null) {
    const age = ageAt(viewer?.DateOfBirth, now)
    if (age == null) return false
    if (audience.ageMin != null && age < audience.ageMin) return false
    if (audience.ageMax != null && age > audience.ageMax) return false
  }

  if (audience.gender !== 'all') {
    const viewerGender = String(viewer?.Gender || '').trim().toLowerCase()
    if (viewerGender !== audience.gender) return false
  }

  if (audience.locations.length > 0) {
    const viewerLocation = String(viewer?.Location || '').trim().toLowerCase()
    if (!audience.locations.includes(viewerLocation)) return false
  }

  return true
}

module.exports = { ageAt, matchesTargetAudience, parseTargetAudience }

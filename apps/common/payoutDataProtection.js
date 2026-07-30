const PAYOUT_ENCRYPTION_CONSTRAINT = 'CK_PayoutRequests_EncryptedBankData'

const UNPROTECTED_PAYOUT_PREDICATE = `
  NOT (
    BankName IS NULL
    AND BankAccount IS NULL
    AND AccountHolder IS NULL
  )
  AND (
    BankName IS NULL
    OR BankAccount IS NULL
    OR AccountHolder IS NULL
    OR BankName NOT LIKE 'enc:v1:%'
    OR BankAccount NOT LIKE 'enc:v1:%'
    OR AccountHolder NOT LIKE 'enc:v1:%'
  )
`

const isSuitableConstraintDefinition = (definition) => {
  const normalized = String(definition || '')
    .toLowerCase()
    .replace(/n'enc:v1:%'/g, "'enc:v1:%'")
    .replace(/[\s()[\]]/g, '')

  return ['bankname', 'bankaccount', 'accountholder'].every((field) => (
    normalized.includes(`${field}isnull`) &&
    normalized.includes(`${field}like'enc:v1:%'`)
  ))
}

async function getPayoutDataProtectionState(pool) {
  const result = await pool.request().query(`
    SELECT
      (
        SELECT COUNT_BIG(1)
        FROM dbo.PayoutRequests
        WHERE ${UNPROTECTED_PAYOUT_PREDICATE}
      ) AS UnprotectedRows,
      payoutConstraint.name AS ConstraintName,
      payoutConstraint.is_disabled AS ConstraintDisabled,
      payoutConstraint.is_not_trusted AS ConstraintNotTrusted,
      payoutConstraint.ConstraintDefinition
    FROM (VALUES (1)) AS readiness_probe(Probe)
    OUTER APPLY (
      SELECT TOP (1)
        checkConstraint.name,
        checkConstraint.is_disabled,
        checkConstraint.is_not_trusted,
        OBJECT_DEFINITION(checkConstraint.object_id) AS ConstraintDefinition
      FROM sys.check_constraints AS checkConstraint
      WHERE checkConstraint.parent_object_id = OBJECT_ID('dbo.PayoutRequests')
        AND checkConstraint.name = '${PAYOUT_ENCRYPTION_CONSTRAINT}'
    ) AS payoutConstraint;
  `)

  const row = result.recordset?.[0]
  if (!row) throw new Error('Payout data-protection query returned no state')

  const unprotectedRows = Number(row.UnprotectedRows)
  if (!Number.isSafeInteger(unprotectedRows) || unprotectedRows < 0) {
    throw new Error('Payout data-protection query returned an invalid row count')
  }

  const hasConstraint = row.ConstraintName === PAYOUT_ENCRYPTION_CONSTRAINT
  const suitableConstraint = hasConstraint &&
    isSuitableConstraintDefinition(row.ConstraintDefinition)
  const trustedConstraint = suitableConstraint &&
    !Boolean(row.ConstraintDisabled) &&
    !Boolean(row.ConstraintNotTrusted)

  return {
    unprotectedRows,
    hasConstraint,
    suitableConstraint,
    trustedConstraint
  }
}

module.exports = {
  PAYOUT_ENCRYPTION_CONSTRAINT,
  UNPROTECTED_PAYOUT_PREDICATE,
  getPayoutDataProtectionState,
  isSuitableConstraintDefinition
}

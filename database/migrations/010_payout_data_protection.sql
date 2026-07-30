USE GalaxyChicken;
GO

SET XACT_ABORT ON;
GO

ALTER TABLE dbo.PayoutRequests ALTER COLUMN BankName NVARCHAR(512) NULL;
ALTER TABLE dbo.PayoutRequests ALTER COLUMN BankAccount NVARCHAR(512) NULL;
ALTER TABLE dbo.PayoutRequests ALTER COLUMN AccountHolder NVARCHAR(512) NULL;
GO

-- New/empty installations can enforce encrypted-at-rest payout fields in the
-- database too. Existing plaintext rows must be migrated with the application
-- encryption key before this constraint can be added.
IF NOT EXISTS (
    SELECT 1
    FROM dbo.PayoutRequests
    WHERE BankName NOT LIKE 'enc:v1:%'
       OR BankAccount NOT LIKE 'enc:v1:%'
       OR AccountHolder NOT LIKE 'enc:v1:%'
)
AND NOT EXISTS (
    SELECT 1
    FROM sys.check_constraints
    WHERE parent_object_id = OBJECT_ID('dbo.PayoutRequests')
      AND name = 'CK_PayoutRequests_EncryptedBankData'
)
BEGIN
    ALTER TABLE dbo.PayoutRequests WITH CHECK
    ADD CONSTRAINT CK_PayoutRequests_EncryptedBankData CHECK (
      (BankName IS NULL AND BankAccount IS NULL AND AccountHolder IS NULL)
      OR (
        BankName LIKE 'enc:v1:%'
        AND BankAccount LIKE 'enc:v1:%'
        AND AccountHolder LIKE 'enc:v1:%'
      )
    );
END;
GO

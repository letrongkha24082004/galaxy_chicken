SET NOCOUNT ON;
SET XACT_ABORT ON;

IF COL_LENGTH('dbo.Users', 'MustResetPassword') IS NULL
BEGIN
  ALTER TABLE dbo.Users
    ADD MustResetPassword BIT NOT NULL
      CONSTRAINT DF_Users_MustResetPassword DEFAULT (0);
END;

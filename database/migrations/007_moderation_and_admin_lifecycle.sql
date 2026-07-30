USE GalaxyChicken;
GO

SET XACT_ABORT ON;
GO

-- A dedicated expiry marker lets maintenance reactivate only timed moderation
-- bans. Other inactive states keep this column NULL and are never lifted
-- automatically.
IF COL_LENGTH('dbo.Users', 'SuspendedUntil') IS NULL
BEGIN
    ALTER TABLE dbo.Users ADD SuspendedUntil DATETIME NULL;
END;
GO

-- Admin grants are retained so AuditLog keeps a valid actor foreign key.
IF COL_LENGTH('dbo.AdminUsers', 'IsActive') IS NULL
BEGIN
    ALTER TABLE dbo.AdminUsers
    ADD IsActive BIT NOT NULL
        CONSTRAINT DF_AdminUsers_IsActive DEFAULT (1) WITH VALUES;
END;
GO

IF COL_LENGTH('dbo.AdminUsers', 'RevokedAt') IS NULL
BEGIN
    ALTER TABLE dbo.AdminUsers ADD RevokedAt DATETIME NULL;
END;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE object_id = OBJECT_ID('dbo.Users')
      AND name = 'IX_Users_TimedSuspension'
)
BEGIN
    CREATE INDEX IX_Users_TimedSuspension
        ON dbo.Users (IsActive, SuspendedUntil)
        WHERE SuspendedUntil IS NOT NULL;
END;
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE object_id = OBJECT_ID('dbo.AdminUsers')
      AND name = 'IX_AdminUsers_ActiveRole'
)
BEGIN
    CREATE INDEX IX_AdminUsers_ActiveRole
        ON dbo.AdminUsers (Role, AdminId)
        WHERE IsActive = 1;
END;
GO

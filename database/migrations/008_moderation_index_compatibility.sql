USE GalaxyChicken;
GO

SET XACT_ABORT ON;
GO

-- The legacy database was created with trigger/session SET options that are not
-- compatible with updates against filtered indexes. Recreate these as regular
-- indexes so moderation and admin lifecycle updates work on SQL Server 2014.
IF EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE object_id = OBJECT_ID('dbo.Users')
      AND name = 'IX_Users_TimedSuspension'
)
BEGIN
    DROP INDEX IX_Users_TimedSuspension ON dbo.Users;
END;
GO

CREATE INDEX IX_Users_TimedSuspension
    ON dbo.Users (IsActive, SuspendedUntil);
GO

IF EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE object_id = OBJECT_ID('dbo.AdminUsers')
      AND name = 'IX_AdminUsers_ActiveRole'
)
BEGIN
    DROP INDEX IX_AdminUsers_ActiveRole ON dbo.AdminUsers;
END;
GO

CREATE INDEX IX_AdminUsers_ActiveRole
    ON dbo.AdminUsers (IsActive, Role, AdminId);
GO

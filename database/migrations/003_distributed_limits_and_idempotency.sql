IF OBJECT_ID('dbo.ApiRateLimits', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.ApiRateLimits (
    RateKey NVARCHAR(255) NOT NULL PRIMARY KEY,
    RequestCount INT NOT NULL,
    ResetAt DATETIME2(3) NOT NULL,
    UpdatedAt DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
  );
  CREATE INDEX IX_ApiRateLimits_ResetAt ON dbo.ApiRateLimits(ResetAt);
END;
GO

IF OBJECT_ID('dbo.IdempotencyKeys', 'U') IS NULL
BEGIN
  CREATE TABLE dbo.IdempotencyKeys (
    IdempotencyId BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
    UserId INT NOT NULL,
    Scope NVARCHAR(100) NOT NULL,
    IdempotencyKey NVARCHAR(128) NOT NULL,
    RequestHash CHAR(64) NOT NULL,
    Status NVARCHAR(20) NOT NULL DEFAULT 'processing',
    ResponseStatus INT NULL,
    ResponseBody NVARCHAR(MAX) NULL,
    ExpiresAt DATETIME2(3) NOT NULL,
    CreatedAt DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    UpdatedAt DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_IdempotencyKeys_Users
      FOREIGN KEY (UserId) REFERENCES dbo.Users(UserId) ON DELETE CASCADE,
    CONSTRAINT UQ_IdempotencyKeys_UserScopeKey
      UNIQUE (UserId, Scope, IdempotencyKey),
    CONSTRAINT CK_IdempotencyKeys_Status
      CHECK (Status IN ('processing', 'completed'))
  );
  CREATE INDEX IX_IdempotencyKeys_ExpiresAt ON dbo.IdempotencyKeys(ExpiresAt);
END;
GO

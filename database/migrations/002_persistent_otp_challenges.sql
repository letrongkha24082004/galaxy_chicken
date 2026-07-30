USE GalaxyChicken;
GO

-- Lưu phiên OTP bền vững qua các lần khởi động lại API.
-- Chỉ lưu HMAC của OTP; không lưu mã OTP dạng rõ.
IF OBJECT_ID('dbo.OtpChallenges', 'U') IS NULL
BEGIN
    CREATE TABLE dbo.OtpChallenges (
        ChallengeKey NVARCHAR(320) NOT NULL,
        OtpHash CHAR(64) NULL,
        Payload NVARCHAR(MAX) NULL,
        Attempts INT NOT NULL
            CONSTRAINT DF_OtpChallenges_Attempts DEFAULT 0,
        ExpiresAt DATETIME2(0) NOT NULL,
        CreatedAt DATETIME2(0) NOT NULL
            CONSTRAINT DF_OtpChallenges_CreatedAt DEFAULT SYSUTCDATETIME(),
        UpdatedAt DATETIME2(0) NOT NULL
            CONSTRAINT DF_OtpChallenges_UpdatedAt DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_OtpChallenges PRIMARY KEY (ChallengeKey),
        CONSTRAINT CK_OtpChallenges_Attempts CHECK (Attempts >= 0)
    );
END
GO

IF NOT EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE object_id = OBJECT_ID('dbo.OtpChallenges')
      AND name = 'IX_OtpChallenges_ExpiresAt'
)
BEGIN
    CREATE INDEX IX_OtpChallenges_ExpiresAt
    ON dbo.OtpChallenges (ExpiresAt);
END
GO

DELETE FROM dbo.OtpChallenges WHERE ExpiresAt <= SYSUTCDATETIME();
GO

PRINT N'✅ Migration 002_persistent_otp_challenges hoàn tất.';
GO

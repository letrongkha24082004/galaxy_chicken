SET XACT_ABORT ON;
GO

IF COL_LENGTH('AdCampaigns', 'SpentAmount') IS NOT NULL
BEGIN
  ALTER TABLE AdCampaigns ALTER COLUMN SpentAmount DECIMAL(18,4) NULL;
END;
GO

IF COL_LENGTH('AdStats', 'Spend') IS NOT NULL
BEGIN
  ALTER TABLE AdStats ALTER COLUMN Spend DECIMAL(18,4) NULL;
END;
GO

IF OBJECT_ID('AdEventDedup', 'U') IS NULL
BEGIN
  CREATE TABLE AdEventDedup (
    EventId BIGINT IDENTITY(1,1) PRIMARY KEY,
    CreativeId INT NOT NULL,
    UserId INT NOT NULL,
    EventType NVARCHAR(10) NOT NULL,
    EventDate DATE NOT NULL,
    CreatedAt DATETIME2(3) NOT NULL CONSTRAINT DF_AdEventDedup_CreatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_AdEventDedup_EventType CHECK (EventType IN ('view', 'click')),
    CONSTRAINT FK_AdEventDedup_Creative FOREIGN KEY (CreativeId)
      REFERENCES AdCreatives(CreativeId) ON DELETE CASCADE,
    CONSTRAINT FK_AdEventDedup_User FOREIGN KEY (UserId)
      REFERENCES Users(UserId),
    CONSTRAINT UQ_AdEventDedup_Event UNIQUE (CreativeId, UserId, EventType, EventDate)
  );
END;
GO

IF OBJECT_ID('VideoViewDedup', 'U') IS NULL
BEGIN
  CREATE TABLE VideoViewDedup (
    VideoId INT NOT NULL,
    UserId INT NOT NULL,
    ViewDate DATE NOT NULL,
    CreatedAt DATETIME2(3) NOT NULL CONSTRAINT DF_VideoViewDedup_CreatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_VideoViewDedup PRIMARY KEY (VideoId, UserId, ViewDate),
    CONSTRAINT FK_VideoViewDedup_Video FOREIGN KEY (VideoId) REFERENCES Videos(VideoId),
    CONSTRAINT FK_VideoViewDedup_User FOREIGN KEY (UserId) REFERENCES Users(UserId)
  );
END;
GO
